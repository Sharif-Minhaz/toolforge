import type { GlyphSample, Point } from "../types";
import { SAMPLE_X_HEIGHT } from "../domain/constants";
import { inkPage } from "../domain/raster";

/**
 * A pen alphabet of a few letters, as strokes on a grid where an "x" is 1 tall
 * and the writing line is at 0. Enough to write a photo whose contents are known.
 */
const STROKES: Record<string, readonly (readonly Point[])[]> = {
    o: [ring(0.45, 0.5, 0.42)],
    n: [line([0.05, 1], [0.05, 0]), line([0.05, 0.75], [0.4, 1], [0.8, 0.8], [0.8, 0])],
    l: [line([0.1, 1.8], [0.1, 0])],
    i: [line([0.1, 1], [0.1, 0]), line([0.1, 1.4], [0.11, 1.4])],
    p: [line([0.05, 1], [0.05, -0.7]), ring(0.45, 0.5, 0.42)],
    b: [line([0.05, 1.8], [0.05, 0]), ring(0.45, 0.45, 0.42)],
    T: [line([0, 1.7], [1.2, 1.7]), line([0.6, 1.7], [0.6, 0])],
    // Bangla hangs from a line at 1.4, which runs on into the next piece of the word.
    ক: [headline(0.95), ring(0.45, 0.7, 0.4)],
    ল: [
        headline(0.95),
        line([0.05, 0.4], [0.3, 0.9], [0.5, 0.4], [0.9, 0.7]),
        line([0.9, 1.4], [0.9, 0]),
    ],
    "া": [headline(0.2), line([0.1, 1.4], [0.1, 0])],
    "ি": [
        headline(0.2),
        line([0.1, 2.0], [0.1, 0]),
        line([0.1, 2.0], [0.5, 2.25], [0.95, 2.05], [1.05, 1.75]),
    ],
    "ে": [headline(0.4), line([0.3, 1.4], [0.08, 1], [0.08, 0.3], [0.35, 0.05])],
};

const WIDTHS: Record<string, number> = {
    o: 0.9,
    n: 0.85,
    l: 0.2,
    i: 0.2,
    p: 0.9,
    b: 0.9,
    T: 1.2,
    ক: 0.95,
    ল: 0.95,
    "া": 0.2,
    "ি": 0.2,
    "ে": 0.4,
};

function headline(width: number): Point[] {
    return line([-0.05, 1.4], [width + 0.3, 1.4]);
}

function line(...points: readonly (readonly [number, number])[]): Point[] {
    return points.map(([x, y]) => ({ x, y }));
}

function ring(x: number, y: number, radius: number): Point[] {
    return Array.from({ length: 25 }, (_, step) => {
        const angle = (step / 24) * Math.PI * 2;

        return { x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius };
    });
}

export type PhotoOptions = {
    /** Pixels an "x" is tall. */
    readonly size?: number;
    /** Rise over run of the writing. */
    readonly slope?: number;
    readonly ruled?: boolean;
    /** Links the letters of a word along the line, as joined writing does. */
    readonly joined?: boolean;
    /** How dark the right-hand side falls, 0 to 1. */
    readonly shadow?: number;
    readonly ink?: readonly [number, number, number];
};

/** A photo of `text`, with the paper, the shadow and the tilt a real one has. */
export function takePhoto(
    text: string,
    {
        size = 34,
        slope = 0,
        ruled = false,
        joined = false,
        shadow = 0,
        ink = [30, 50, 130],
    }: PhotoOptions = {},
) {
    const rows = text.split("\n");
    const width = 1000;
    const height = Math.round(size * 4 * (rows.length + 1));
    const strokes: { points: Point[]; width: number; strength: number }[] = [];
    const place = (x: number, y: number): Point => ({ x, y: y + (x - width / 2) * slope });

    for (const [row, letters] of rows.entries()) {
        const baseline = size * 4 * (row + 0.75);
        let x = 60;

        for (const [index, letter] of [...letters].entries()) {
            for (const points of STROKES[letter] ?? []) {
                strokes.push({
                    points: points.map((point) =>
                        place(x + point.x * size, baseline - point.y * size),
                    ),
                    width: size * 0.16,
                    strength: 1,
                });
            }

            const step = ((WIDTHS[letter] ?? 0.7) + 0.3) * size;

            if (joined && letter !== " " && ![undefined, " "].includes(letters[index + 1])) {
                strokes.push({
                    points: [
                        place(x + step - 0.45 * size, baseline - 0.1 * size),
                        place(x + step + 0.1 * size, baseline - 0.1 * size),
                    ],
                    width: size * 0.12,
                    strength: 1,
                });
            }

            x += step;
        }

        if (ruled) {
            strokes.push({
                points: [place(0, baseline + 5), place(width, baseline + 5)],
                width: 2.5,
                strength: 0.6,
            });
        }
    }

    const grid = inkPage({ stamps: [], strokes }, { width, height }, 1);
    const data = new Uint8ClampedArray(width * height * 4);

    for (let index = 0; index < grid.data.length; index += 1) {
        const light = 1 - shadow * ((index % width) / width);
        const cover = grid.data[index] / 255;

        for (let channel = 0; channel < 3; channel += 1) {
            data[index * 4 + channel] = (240 * (1 - cover) + ink[channel] * cover) * light;
        }

        data[index * 4 + 3] = 255;
    }

    return { width, height, data };
}

/** A solid block standing for a letter. `mark` makes two versions tellable apart. */
export function blockSample(mark = 255, width = 20): GlyphSample {
    return {
        width,
        height: SAMPLE_X_HEIGHT,
        ascent: SAMPLE_X_HEIGHT,
        data: new Uint8ClampedArray(width * SAMPLE_X_HEIGHT).fill(mark),
    };
}
