import {
    createSeededRandom,
    randomInt,
    randomPick,
    type SeededRandom,
} from "@/modules/tools/domain/seeded-random";
import type { CleanPage, Letter, WritingLanguage } from "../types";
import { partsOf } from "../domain/bangla-parts";
import { matchLetters } from "../domain/match-letters";
import { photoYield } from "../domain/photo-yield";
import { splitUnits } from "../domain/units";

/*
 * The measurements every phase of `docs/plans/handwriting-generator-v2.md` is
 * judged by. Pure, so `bun test` asserts on the synthetic photos and
 * `scripts/handwriting-eval.ts` prints the same numbers for real ones.
 */

/** How a reader gets the words of a photo wrong, by kind. */
export const DAMAGE_MODELS = [
    /** One letter at a time: replaced, dropped or doubled. */
    "letters",
    /** A whole word read as another word of the page, which is what the AI does. */
    "word_swap",
    "word_drop",
    "line_drop",
    "lines_merged",
] as const;

export type DamageModel = (typeof DAMAGE_MODELS)[number];

const words = (line: string) => line.split(/\s+/u).filter((word) => word !== "");

/** `text` with about `rate` of it read wrong in the way `model` says. Same seed, same damage. */
export function damage(text: string, model: DamageModel, rate: number, seed: string): string {
    const random = createSeededRandom(`${model}-${rate}-${seed}`);
    const lines = text.split("\n");

    switch (model) {
        case "letters":
            return lines.map((line) => damageLetters(line, rate, random)).join("\n");
        case "word_swap": {
            const pool = lines.flatMap(words);

            return lines
                .map((line) =>
                    words(line)
                        .map((word) => (random() < rate ? swapWord(word, pool, random) : word))
                        .join(" "),
                )
                .join("\n");
        }
        case "word_drop":
            return lines
                .map((line) =>
                    words(line)
                        .filter(() => random() >= rate)
                        .join(" "),
                )
                .join("\n");
        case "line_drop":
            return lines.filter(() => random() >= rate).join("\n");
        case "lines_merged":
            return lines.reduce(
                (joined, line, index) =>
                    index === 0 ? line : `${joined}${random() < rate ? " " : "\n"}${line}`,
                "",
            );
    }
}

function damageLetters(line: string, rate: number, random: SeededRandom): string {
    const pool = splitUnits(line.replace(/\s+/gu, ""));

    // Word by word, because units carry no spaces.
    return words(line)
        .map((word) => {
            const out: string[] = [];

            for (const unit of splitUnits(word)) {
                if (random() >= rate) {
                    out.push(unit);
                    continue;
                }

                const kind = randomInt(random, 0, 2);

                if (kind === 0) {
                    out.push(randomPick(random, pool) ?? unit);
                } else if (kind === 2) {
                    out.push(unit, unit);
                }
            }

            return out.join("");
        })
        .filter((word) => word !== "")
        .join(" ");
}

/** Another word of the page of about the same length, as a misreading usually is. */
function swapWord(word: string, pool: readonly string[], random: SeededRandom): string {
    const length = splitUnits(word).length;
    const alike = pool.filter(
        (other) => other !== word && Math.abs(splitUnits(other).length - length) <= 1,
    );

    return randomPick(random, alike) ?? word;
}

/** The pieces a page written with this text is made of: letters, or Bangla's written parts. */
export function expectedPieces(text: string, language: WritingLanguage): number {
    const units = splitUnits(text.replace(/\s+/gu, ""));

    return language === "ben" ? units.flatMap((unit) => partsOf(unit)).length : units.length;
}

type Placed = {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly label: string;
};

const placed = (letters: readonly Letter[]): Placed[] =>
    letters
        .filter(({ use }) => use)
        .map(({ rect, label }) => ({
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2,
            width: rect.width,
            label,
        }));

/** The kept letters of one reading against those of another of the same page. */
export type Comparison = {
    readonly kept: number;
    /** In the same place, under the same name. */
    readonly same: number;
    /** In the same place, under another name: a letter the page will write wrong. */
    readonly renamed: number;
    /** Nowhere near a letter of the other reading: cut another way. */
    readonly recut: number;
};

export function compareReadings(now: readonly Letter[], truth: readonly Letter[]): Comparison {
    const reference = placed(truth);
    let same = 0;
    let renamed = 0;
    let recut = 0;

    for (const letter of placed(now)) {
        let nearest: Placed | null = null;
        let distance = Infinity;

        for (const other of reference) {
            const away = Math.hypot(other.x - letter.x, other.y - letter.y);

            if (away < distance) {
                distance = away;
                nearest = other;
            }
        }

        if (nearest === null || distance > Math.max(8, nearest.width * 0.4)) {
            recut += 1;
        } else if (nearest.label === letter.label) {
            same += 1;
        } else {
            renamed += 1;
        }
    }

    return { kept: same + renamed + recut, same, renamed, recut };
}

export type DamageRow = {
    readonly model: DamageModel;
    readonly rate: number;
    readonly kept: number;
    /** M1: kept letters under a wrong name, as a share of kept. */
    readonly wrongShare: number;
};

export type Evaluation = {
    /** Pieces the text says the page holds. */
    readonly expected: number;
    /** M2: letters kept with the correct text. */
    readonly kept: number;
    /** M8 for one page: kept ÷ expected. */
    readonly coverage: number;
    readonly poor: boolean;
    /** M7, in milliseconds, for the read with the correct text. */
    readonly ms: number;
    readonly damage: readonly DamageRow[];
};

export type EvaluateOptions = {
    readonly language: WritingLanguage;
    readonly models?: readonly DamageModel[];
    readonly rates?: readonly number[];
    /** Damage draws per model and rate, averaged. */
    readonly seeds?: number;
    readonly now?: () => number;
};

/** Every measurement of one photo whose correct text is known. */
export function evaluate(page: CleanPage, text: string, options: EvaluateOptions): Evaluation {
    const { language, models = DAMAGE_MODELS, rates = [0.1, 0.2], seeds = 3 } = options;
    const now = options.now ?? (() => performance.now());
    const started = now();
    const truth = matchLetters(page, text).letters;
    const ms = now() - started;
    const kept = truth.filter(({ use }) => use).length;
    const expected = expectedPieces(text, language);
    const rows: DamageRow[] = [];

    for (const model of models) {
        for (const rate of rates) {
            let keptSum = 0;
            let renamedSum = 0;

            for (let seed = 0; seed < seeds; seed += 1) {
                const read = matchLetters(page, damage(text, model, rate, String(seed))).letters;
                const { kept: keptHere, renamed } = compareReadings(read, truth);

                keptSum += keptHere;
                renamedSum += renamed;
            }

            rows.push({
                model,
                rate,
                kept: keptSum / seeds,
                wrongShare: keptSum === 0 ? 0 : renamedSum / keptSum,
            });
        }
    }

    return {
        expected,
        kept,
        coverage: expected === 0 ? 0 : kept / expected,
        poor: photoYield(truth).poor,
        ms,
        damage: rows,
    };
}
