import { isBangla, splitUnits } from "./units";

/*
 * A Bangla letter and its vowel sign are two strokes of the pen, so they are two
 * pieces here: ল and ি, never লি. One photo then covers far more of the language,
 * because a ল and a ি seen in different words can be written together.
 *
 * Signs that hang under a letter or fuse with it (ু, ্র, ্য, a conjunct) stay
 * with it: there is no place to cut them that a pen would recognise. So does আ,
 * which many hands write with one upright where অ and া would make two.
 */

/** What stands on either side of a letter, in the order it is seen on paper. */
const SIDES: Readonly<Record<string, readonly [string, string]>> = {
    "া": ["", "া"],
    "ি": ["ি", ""],
    "ী": ["", "ী"],
    "ে": ["ে", ""],
    "ৈ": ["ৈ", ""],
    "ো": ["ে", "া"],
    "ৌ": ["ে", "ৗ"],
    "ং": ["", "ং"],
    "ঃ": ["", "ঃ"],
};

const SIGN = /^[ািীেৈৗংঃ]$/u;

export function isSign(part: string): boolean {
    return SIGN.test(part);
}

/** Cuts one Bangla letter with its marks into its pieces, left to right as written. */
export function partsOf(unit: string): string[] {
    if (!isBangla(unit)) {
        return [unit];
    }

    if (isSign(unit)) {
        return [unit];
    }

    let before = "";
    let core = "";
    const after: string[] = [];

    for (const mark of unit) {
        const sides = core === "" ? undefined : SIDES[mark];

        if (sides === undefined) {
            core += mark;
            continue;
        }

        before ||= sides[0];

        if (sides[1] !== "") {
            after.push(sides[1]);
        }
    }

    return [...(before === "" ? [] : [before]), core, ...after];
}

/**
 * The pieces to write a letter with. In parts as long as the photo has the signs,
 * because a font can lend a bare ক but not a bare ি; otherwise whole.
 */
export function spellWith(unit: string, owned: (part: string) => boolean): readonly string[] {
    if (owned(unit)) {
        return [unit];
    }

    const parts = partsOf(unit);

    return parts.some(isSign) && parts.every((part) => !isSign(part) || owned(part))
        ? parts
        : [unit];
}

/** The letter two neighbouring pieces spell, in the order it is typed: ি + ল is লি. */
export function spellTogether(left: string, right: string): string {
    if (left === "" || right === "") {
        return left + right;
    }

    if (isSign(left) !== isSign(right)) {
        return (isSign(left) ? right + left : left + right).normalize("NFC");
    }

    return left;
}

export type PartShape = {
    /** Width of its ink between the headline and the line it sits on, in letter heights. */
    readonly width: number;
    /** A single upright from the headline down. */
    readonly upright: boolean;
    /** Has a stroke over the headline. */
    readonly above: boolean;
    /** Reaches under the line. */
    readonly below: boolean;
    /** The hook of a ে, whose end curls under the letter after it. */
    readonly hook: boolean;
    /** Has a dot of its own underneath. */
    readonly dotted: boolean;
};

/** Widths averaged over three handwriting typefaces. */
const WIDTHS =
    "অ.80 আ1.08 ই.60 ঈ.79 উ.75 ঊ.86 ঋ.97 এ.72 ঐ.84 ও.79 ঔ.91 ক.88 খ.76 গ.71 ঘ.70 ঙ.71 চ.62 ছ.65 জ.94 ঝ.93 ঞ1.1 " +
    "ট.63 ঠ.63 ড.75 ঢ.63 ণ.65 ত.78 থ.73 দ.64 ধ.66 ন.66 প.81 ফ.88 ব.66 ভ.81 ম.71 য.67 র.66 ল.85 শ.76 ষ.68 " +
    "স.75 হ.60 ৎ.53 ০.60 ১.50 ২.56 ৩.70 ৪.59 ৫.67 ৬.73 ৭.58 ৮.67 ৯.64 " +
    "া.16 ি.16 ী.16 ৗ.16 ে.45 ৈ.45 ং.40 ঃ.18 ।.10";

const WIDTH_OF: ReadonlyMap<string, number> = new Map(
    WIDTHS.split(" ").map((entry): [string, number] => {
        const [letter] = entry;

        return [letter, Number(entry.slice(letter.length))];
    }),
);

const LATIN_WIDTH = 0.55;
const MARK_WIDTH = 0.1;

export function partShape(part: string): PartShape {
    if (!isBangla(part)) {
        const mark = /^\p{P}$/u.test(part);

        return {
            width: mark ? MARK_WIDTH : LATIN_WIDTH,
            upright: false,
            above: false,
            below: false,
            hook: false,
            dotted: false,
        };
    }

    const joined = [...part.matchAll(/্(.)/gu)].map((match) => match[1]);
    // ্র is a stroke underneath and ্য one beside; any other letter makes it wider.
    const extra = joined.reduce((sum, letter) => sum + (letter === "র" ? 0 : 0.3), 0);

    return {
        width: (WIDTH_OF.get([...part][0]) ?? 0.7) + extra,
        upright: /^[ািীৗ]/u.test(part),
        above: /^[িীৈৗইঈউঊঐঔটঠ]|ঁ|^র্|ট/u.test(part),
        below: /[ুূৃ]|্র/u.test(part),
        hook: /^[েৈ]/u.test(part),
        dotted: /র|\u09BC/u.test(part.normalize("NFD")),
    };
}

/** One word of the transcript. Punctuation is a word of its own: hands leave it standing apart. */
export type TargetWord = {
    readonly parts: readonly string[];
    readonly lineStart: boolean;
    readonly mark: boolean;
};

export function readWords(text: string): TargetWord[] {
    return text.split("\n").flatMap((line) =>
        (line.match(/[^\s\p{P}]+|\p{P}+/gu) ?? []).map((word, index) => ({
            parts: splitUnits(word).flatMap(partsOf),
            lineStart: index === 0,
            mark: /^\p{P}/u.test(word),
        })),
    );
}
