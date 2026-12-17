import type { SeededRandom } from "@/modules/tools/domain/seeded-random";
import type { GlyphSample, Stamp, Stroke } from "../types";
import { BANGLA_BODY, SAMPLE_X_HEIGHT } from "./constants";
import { drift, drawLine, wander } from "./sketch";
import { tuck, tuckUnderHeadline } from "./spacing";
import { hasHeadline, isBangla, plainUnit, splitUnits } from "./units";

/** Every version of a letter that can be written. Empty when nobody can write it. */
export type GlyphSource = (unit: string) => readonly GlyphSample[];

/** The pieces a letter is written as: a কি may be one, or a ি and a ক. */
export type Speller = (unit: string) => readonly string[];

type PlacedUnit = {
    readonly unit: string;
    readonly sample: GlyphSample;
    /** From the left edge of the word, in page units. */
    readonly x: number;
    readonly width: number;
    readonly stretch: number;
};

/** A word with its letters already chosen, so it is as wide when written as when measured. */
export type Word = {
    readonly units: readonly PlacedUnit[];
    readonly width: number;
    /** The space left before the next word. */
    readonly gap: number;
    readonly size: number;
};

/** A line's length, with the spaces between its words and none after the last. */
export function lineWidth(words: readonly Word[]): number {
    return words.reduce(
        (sum, word, index) => sum + word.width + (index < words.length - 1 ? word.gap : 0),
        0,
    );
}

export type Writer = {
    readonly word: (text: string, size: number) => Word;
    /** Puts words on a line. The line drifts a little, the way unguided writing does. */
    readonly line: (words: readonly Word[], x: number, baseline: number) => void;
    /** Pen width for a line drawn beside writing of this size. */
    readonly pen: (size: number) => number;
};

type WriterOptions = {
    readonly random: SeededRandom;
    readonly glyphs: GlyphSource;
    readonly spell: Speller;
    /** 0–1. */
    readonly variation: number;
    /** Stroke width of the samples, at their stored size. */
    readonly stroke: number;
    readonly stamps: Stamp[];
    readonly strokes: Stroke[];
    readonly missing: Set<string>;
};

/**
 * Chooses a version of a letter, never the one used last when there is another.
 * Two identical letters side by side is what gives a handwriting font away.
 */
function createPicker(random: SeededRandom, glyphs: GlyphSource) {
    const last = new Map<string, number>();

    return (unit: string): GlyphSample | null => {
        const versions = glyphs(unit);

        if (versions.length === 0) {
            return null;
        }

        const previous = last.get(unit);
        let index = Math.floor(
            random() *
                (previous === undefined ? versions.length : Math.max(1, versions.length - 1)),
        );

        if (previous !== undefined && versions.length > 1 && index >= previous) {
            index += 1;
        }

        last.set(unit, index);

        return versions[index];
    };
}

const DEGREE = Math.PI / 180;

/** Bangla letters hang from one line and nearly touch. In x-heights. */
const BANGLA_GAP = 0.2;

export function createWriter({
    random,
    glyphs,
    spell,
    variation,
    stroke,
    stamps,
    strokes,
    missing,
}: WriterOptions): Writer {
    const pick = createPicker(random, glyphs);
    const pen = (size: number) => (stroke / SAMPLE_X_HEIGHT) * size;

    function word(text: string, size: number): Word {
        const units: PlacedUnit[] = [];
        let x = 0;
        let previous: PlacedUnit | undefined;

        for (const unit of splitUnits(text).map(plainUnit).flatMap(spell)) {
            const sample = pick(unit);

            if (sample === null) {
                missing.add(unit);
                continue;
            }

            const bangla = isBangla(unit);

            if (previous !== undefined) {
                const gap =
                    bangla && isBangla(previous.unit)
                        ? BANGLA_GAP - tuckUnderHeadline(previous.sample, sample)
                        : 0.16 - tuck(previous.sample, sample);

                x += size * (gap + wander(random) * 0.06 * variation);
            }

            const stretch = 1 + wander(random) * 0.12 * variation;
            const width = (sample.width / SAMPLE_X_HEIGHT) * size * stretch;

            previous = { unit, sample, x, width, stretch };
            units.push(previous);
            x += width;
        }

        return { units, width: x, gap: size * (1 + wander(random) * 0.3 * variation), size };
    }

    /** The line Bangla letters hang from, drawn in one go over each run that has it. */
    function headlines(current: Word, left: number, at: (x: number) => number): void {
        let from: number | null = null;
        let to = 0;

        const draw = () => {
            if (from !== null) {
                const y = (x: number) => at(x) - BANGLA_BODY * current.size;

                strokes.push(
                    drawLine(
                        random,
                        { x: from, y: y(from) + wander(random) * current.size * 0.05 * variation },
                        { x: to, y: y(to) + wander(random) * current.size * 0.05 * variation },
                        { width: pen(current.size), wobble: current.size * 0.05 * variation },
                    ),
                );
            }

            from = null;
        };

        for (const { unit, x, width } of current.units) {
            if (hasHeadline(unit)) {
                from ??= left + x;
                to = left + x + width;
            } else {
                draw();
            }
        }

        draw();
    }

    function line(words: readonly Word[], x: number, baseline: number): void {
        const slope = wander(random) * 0.006 * variation;
        const wave = drift(random, 2.4 * variation);
        const start = x;
        const at = (here: number) => baseline - 1 + (here - start) * slope + wave(here - start);
        let left = x;

        for (const current of words) {
            const lean = wander(random) * 3 * variation * DEGREE;

            for (const { unit, sample, x: offset, stretch } of current.units) {
                const steady = isBangla(unit) ? 0.4 : 1;
                const loose = variation * steady;

                stamps.push({
                    sample,
                    x: left + offset,
                    baseline: at(left + offset) + wander(random) * current.size * 0.07 * loose,
                    size: current.size * (1 + wander(random) * 0.1 * loose),
                    stretch,
                    rotation: wander(random) * 5 * loose * DEGREE,
                    slant: lean + wander(random) * 6 * loose * DEGREE,
                    bend: wander(random) * current.size * 0.09 * loose,
                    bendPhase: random() * Math.PI,
                    weight: wander(random) * 0.35 * variation,
                });
            }

            headlines(current, left, at);
            left += current.width + current.gap;
        }
    }

    return { word, line, pen };
}
