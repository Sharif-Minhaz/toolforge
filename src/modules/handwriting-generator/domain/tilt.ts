import { INK_LEVEL } from "./constants";

/** A photo tilted further than this was taken sideways, which no shear puts right. */
const MAX_TILT = 8;

const SAMPLE_POINTS = 60_000;

/** How sharply the ink falls into rows when the page is levelled by `slope`. */
function rowContrast(points: Int32Array, count: number, height: number, slope: number): number {
    const rows = new Float32Array(Math.ceil(height * 1.6));
    const shift = Math.floor(height * 0.3);

    for (let index = 0; index < count; index += 1) {
        const row = Math.round(points[index * 2 + 1] - points[index * 2] * slope) + shift;

        if (row >= 0 && row < rows.length) {
            rows[row] += 1;
        }
    }

    let score = 0;

    for (let row = 2; row < rows.length; row += 1) {
        score += (rows[row] - rows[row - 2]) ** 2;
    }

    return score;
}

/** The slope of the lines of writing, as rise over run. */
export function findTilt(ink: Uint8ClampedArray, width: number, height: number): number {
    let total = 0;

    for (const value of ink) {
        total += value >= INK_LEVEL ? 1 : 0;
    }

    const step = Math.max(1, Math.floor(total / SAMPLE_POINTS));
    const points = new Int32Array(Math.ceil(total / step) * 2);
    let seen = 0;
    let count = 0;

    for (let index = 0; index < ink.length; index += 1) {
        if (ink[index] < INK_LEVEL) {
            continue;
        }

        if (seen % step === 0) {
            // Measured from the middle, so levelling moves both ends equally.
            points[count * 2] = (index % width) - Math.floor(width / 2);
            points[count * 2 + 1] = Math.floor(index / width);
            count += 1;
        }

        seen += 1;
    }

    const best = (centre: number, reach: number, by: number): number => {
        let found = centre;
        let top = -1;

        for (let degrees = centre - reach; degrees <= centre + reach + 1e-6; degrees += by) {
            const score = rowContrast(points, count, height, Math.tan((degrees * Math.PI) / 180));

            if (score > top) {
                top = score;
                found = degrees;
            }
        }

        return found;
    };

    const degrees = best(best(0, MAX_TILT, 0.5), 0.5, 0.1);

    return Math.abs(degrees) < 0.15 ? 0 : Math.tan((degrees * Math.PI) / 180);
}

/** Slides each column up or down until the lines of writing are level. */
export function straighten(
    ink: Uint8ClampedArray,
    width: number,
    height: number,
    slope: number,
): Uint8ClampedArray {
    if (slope === 0) {
        return ink;
    }

    const out = new Uint8ClampedArray(ink.length);

    for (let x = 0; x < width; x += 1) {
        const shift = (x - Math.floor(width / 2)) * slope;
        const whole = Math.floor(shift);
        const part = shift - whole;

        for (let y = 0; y < height; y += 1) {
            const from = y + whole;

            if (from < 0 || from + 1 >= height) {
                continue;
            }

            out[y * width + x] =
                ink[from * width + x] * (1 - part) + ink[(from + 1) * width + x] * part;
        }
    }

    return out;
}
