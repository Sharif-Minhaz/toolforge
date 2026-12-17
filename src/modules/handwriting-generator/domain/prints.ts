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
