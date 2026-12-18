/*
 * What a letter looks like, small enough to compare thousands of them: how much
 * ink falls in each cell of a coarse grid laid over it. Coarse, so a wobble of the
 * pen changes little. Both readers learn a hand by averaging these.
 */

const PRINT_COLUMNS = 5;

/** Per band of height, the ink in all columns before each one. */
export type Bands = readonly Float32Array[];

/** Sums the ink of a word into bands. `bandOf` says which one a pixel is in; outside is left out. */
export function bandsOf(
    count: number,
    width: number,
    pixels: Iterable<number>,
    columnOf: (pixel: number) => number,
    bandOf: (pixel: number) => number,
): Bands {
    const bands = Array.from({ length: count }, () => new Float32Array(width + 1));

    for (const pixel of pixels) {
        const column = columnOf(pixel);
        const band = bandOf(pixel);

        if (column >= 0 && column < width && band >= 0 && band < count) {
            bands[band][column + 1] += 1;
        }
    }

    for (const band of bands) {
        for (let column = 0; column < width; column += 1) {
            band[column + 1] += band[column];
        }
    }

    return bands;
}

export function printOf(bands: Bands, from: number, to: number): Float32Array {
    const width = bands[0].length - 1;
    const print = new Float32Array(bands.length * PRINT_COLUMNS);
    const size = (to - from) / PRINT_COLUMNS;
    let length = 0;

    // Between two columns the sum is shared out, so a narrow letter is not jagged.
    const sumTo = (band: Float32Array, x: number): number => {
        const whole = Math.min(width, Math.floor(x));
        const rest = x - whole;

        return (
            band[whole] +
            (rest === 0 || whole >= width ? 0 : (band[whole + 1] - band[whole]) * rest)
        );
    };

    for (let band = 0; band < bands.length; band += 1) {
        let before = sumTo(bands[band], from);

        for (let column = 0; column < PRINT_COLUMNS; column += 1) {
            const passed = sumTo(bands[band], from + (column + 1) * size);
            const ink = (passed - before) / size;

            print[band * PRINT_COLUMNS + column] = ink;
            length += ink * ink;
            before = passed;
        }
    }

    const scale = 1 / (Math.sqrt(length) || 1);

    for (let index = 0; index < print.length; index += 1) {
        print[index] *= scale;
    }

    return print;
}

export function likeness(a: Float32Array, b: Float32Array): number {
    let sum = 0;

    for (let index = 0; index < a.length; index += 1) {
        sum += a[index] * b[index];
    }

    return sum;
}

/** The average of several looks, without the third that agree with it least. */
export function averagePrint(prints: readonly Float32Array[]): Float32Array {
    const average = (some: readonly Float32Array[]): Float32Array => {
        const sum = new Float32Array(prints[0].length);

        for (const print of some) {
            for (let index = 0; index < sum.length; index += 1) {
                sum[index] += print[index];
            }
        }

        const length = Math.hypot(...sum) || 1;

        return sum.map((value) => value / length);
    };
    const rough = average(prints);

    return average(
        prints
            .toSorted((a, b) => likeness(rough, b) - likeness(rough, a))
            .slice(0, Math.ceil((prints.length * 2) / 3)),
    );
}

/**
 * Copies of one letter by one hand agree more than this; a letter under another's
 * name does not. Where there are plenty, the doubtful ones are not needed.
 */
const SAME_LETTER = 0.7;
const SAME_LETTER_OF_MANY = 0.78;
const MANY = 8;

export function looksAlike(print: Float32Array, copies: number, usual?: Float32Array): boolean {
    const least = copies >= MANY ? SAME_LETTER_OF_MANY : SAME_LETTER;

    return usual === undefined || likeness(print, usual) >= least;
}

/** A letter needs this many copies in the photo before its own kind can judge them. */
export const CONSENSUS_COPIES = 3;

/** No copy this unlike its own kind is kept, however loose the hand. */
const KIND_FLOOR = 0.6;

/** A hand this steady still has copies this far below the usual one. */
const LEAST_SPREAD = 0.03;

/** How many spreads below the usual copy a copy may still be. */
const SPREADS = 3;

/** What the copies of one letter in one photo say about a copy that claims to be it. */
export type Verdict =
    /** It looks like the others of its kind. */
    | "agrees"
    /** It looks more like another letter of this photo than like its own. */
    | "other_kind"
    /** It looks like nothing of its kind. */
    | "outlier"
    /** Too few copies to judge by; the fixed checks decide. */
    | "too_few";

export type Consensus = (unit: string, print: Float32Array) => Verdict;

/**
 * Judges each copy of a letter against the other copies of that letter in the
 * same photo, rather than against fixed thresholds alone: a loose hand varies
 * more than a careful one, and a fixed bar throws away half of it. A copy is
 * kept if it is no further from its kind than the kind's own copies usually
 * are (never stricter than the fixed bar), and is not closer to some other
 * letter's kind than to its own.
 */
export function consensusOf(copies: ReadonlyMap<string, readonly Float32Array[]>): Consensus {
    const kinds = new Map<string, { usual: Float32Array; least: number }>();

    for (const [unit, prints] of copies) {
        if (prints.length < CONSENSUS_COPIES) {
            continue;
        }

        const usual = averagePrint(prints);
        const near = prints.map((print) => likeness(print, usual));
        const typical = middle(near) ?? 1;
        const spread = Math.max(
            LEAST_SPREAD,
            middle(near.map((value) => Math.abs(value - typical))) ?? 0,
        );

        // A steady hand's copies sit so close together that a small difference in
        // the cut would read as a stranger; the fixed bar is as strict as it gets.
        const fixed = prints.length >= MANY ? SAME_LETTER_OF_MANY : SAME_LETTER;

        kinds.set(unit, {
            usual,
            least: Math.max(KIND_FLOOR, Math.min(fixed, typical - spread * SPREADS)),
        });
    }

    return (unit, print) => {
        const own = kinds.get(unit);

        if (own === undefined) {
            return "too_few";
        }

        const near = likeness(print, own.usual);

        if (near < own.least) {
            return "outlier";
        }

        for (const [other, { usual }] of kinds) {
            if (other !== unit && likeness(print, usual) > near) {
                return "other_kind";
            }
        }

        return "agrees";
    };
}

/** Wrong letters in this share of a word mean its names slid along: none of them is safe. */
const SLID = 0.4;

export function trusted(sound: readonly boolean[]): readonly boolean[] {
    const wrong = sound.filter((good) => !good).length;

    return wrong > 1 && wrong >= sound.length * SLID ? sound.map(() => false) : sound;
}

/** Splits a list of pixels into connected pieces. */
export function connected(pixels: readonly number[], width: number): number[][] {
    const left = new Set(pixels);
    const pieces: number[][] = [];

    for (const start of pixels) {
        if (!left.delete(start)) {
            continue;
        }

        const piece = [start];

        for (let at = 0; at < piece.length; at += 1) {
            for (const row of [-width, 0, width]) {
                for (const side of [-1, 0, 1]) {
                    if (left.delete(piece[at] + row + side)) {
                        piece.push(piece[at] + row + side);
                    }
                }
            }
        }

        pieces.push(piece);
    }

    return pieces;
}

export function middle(values: readonly number[]): number | null {
    return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? null;
}
