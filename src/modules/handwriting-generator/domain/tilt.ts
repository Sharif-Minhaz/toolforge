import { INK_LEVEL } from "./constants";

/**
 * Up to this many degrees a page is levelled by sliding its columns, which
 * keeps every letter's own pixels. Past it the slide would lean the letters, so
 * the page is turned instead.
 */
const SHEAR_LIMIT = 8;

/** A page held at more than this to the camera is on its side, not tilted. */
const MAX_TILT = 45;

/**
 * How much sharper the rows must be at a large tilt than at the best small one
 * before the large one is believed. Tables, ruled margins and a drawing all
 * make diagonal structure that a level page does not need turning for.
 */
const WIDE_TILT_MARGIN = 1.25;

/**
 * Rows this much sharper with the page turned a quarter say the photo is on its
 * side. Below it nothing is said: a page of a few short lines can come out
 * either way.
 */
export const SIDEWAYS_RATIO = 1.6;

const SAMPLE_POINTS = 60_000;

type Points = { readonly xy: Int32Array; readonly count: number };

/**
 * How sharply the ink falls into rows when the page is levelled by `slope`.
 * `span` is the page's other side: at a slope of one, a row moves by half of it.
 */
function rowContrast({ xy, count }: Points, height: number, span: number, slope: number): number {
    const shift = Math.ceil((span / 2) * Math.abs(slope)) + 2;
    const rows = new Float32Array(height + shift * 2);

    for (let index = 0; index < count; index += 1) {
        const row = Math.round(xy[index * 2 + 1] - xy[index * 2] * slope) + shift;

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

/**
 * A sample of the ink, measured from the middle so levelling moves both ends
 * equally. `across` takes the page a quarter turned: columns become rows.
 */
function sampleInk(ink: Uint8ClampedArray, width: number, across: boolean): Points {
    let total = 0;

    for (const value of ink) {
        total += value >= INK_LEVEL ? 1 : 0;
    }

    const height = Math.floor(ink.length / width);
    const step = Math.max(1, Math.floor(total / SAMPLE_POINTS));
    const xy = new Int32Array(Math.ceil(total / step) * 2);
    let seen = 0;
    let count = 0;

    for (let index = 0; index < ink.length; index += 1) {
        if (ink[index] < INK_LEVEL) {
            continue;
        }

        if (seen % step === 0) {
            const x = index % width;
            const y = Math.floor(index / width);

            xy[count * 2] = across ? y - Math.floor(height / 2) : x - Math.floor(width / 2);
            xy[count * 2 + 1] = across ? x : y;
            count += 1;
        }

        seen += 1;
    }

    return { xy, count };
}

/** The angle within `reach` of `centre` whose rows are sharpest, and how sharp. */
function sharpest(
    points: Points,
    [span, height]: readonly [number, number],
    centre: number,
    reach: number,
    by: number,
) {
    let degrees = centre;
    let score = -1;

    for (let tried = centre - reach; tried <= centre + reach + 1e-6; tried += by) {
        const here = rowContrast(points, height, span, Math.tan((tried * Math.PI) / 180));

        if (here > score) {
            score = here;
            degrees = tried;
        }
    }

    return { degrees, score };
}

/** The tilt of the lines of writing, in degrees; positive where they fall to the right. */
export function findTiltDegrees(ink: Uint8ClampedArray, width: number, height: number): number {
    const points = sampleInk(ink, width, false);
    const size = [width, height] as const;
    const near = sharpest(points, size, 0, SHEAR_LIMIT, 0.5);
    const wide = sharpest(points, size, 0, MAX_TILT, 1);
    const coarse = wide.score > near.score * WIDE_TILT_MARGIN ? wide.degrees : near.degrees;
    const { degrees } = sharpest(points, size, coarse, 1, 0.1);

    return Math.abs(degrees) < 0.15 ? 0 : degrees;
}

/** The slope of the lines of writing, as rise over run. */
export function findTilt(ink: Uint8ClampedArray, width: number, height: number): number {
    return Math.tan((findTiltDegrees(ink, width, height) * Math.PI) / 180);
}

/**
 * How unevenly the ink is spread over the page's height, with anything finer
 * than `smooth` rows averaged away: lines of writing with gaps between them are
 * very uneven, letters side by side are not, once the strokes are blurred.
 */
function unevenness(profile: Float32Array, smooth: number): number {
    let first = 0;
    let last = profile.length - 1;

    while (first < last && profile[first] === 0) {
        first += 1;
    }

    while (last > first && profile[last] === 0) {
        last -= 1;
    }

    const half = Math.max(1, Math.round(smooth / 2));
    const values: number[] = [];
    let window = 0;

    for (let at = first - half; at <= last + half; at += 1) {
        window += at + half <= last && at + half >= first ? profile[at + half] : 0;
        window -= at - half - 1 >= first && at - half - 1 <= last ? profile[at - half - 1] : 0;

        if (at >= first && at <= last) {
            values.push(window);
        }
    }

    const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
    const spread =
        values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length);

    return mean <= 0 ? 0 : Math.sqrt(spread) / mean;
}

/**
 * How much more the page falls into rows turned a quarter than as it is. Over
 * `SIDEWAYS_RATIO` the photo is probably on its side.
 *
 * Not the measure the tilt is found with: that one rewards sharp edges, and the
 * upright strokes of letters standing side by side are sharper than any row.
 * Blurred by a few letters' width, the strokes are gone and only the gaps
 * between lines are left.
 */
export function sidewaysRatio(
    ink: Uint8ClampedArray,
    width: number,
    height: number,
    pen: number,
): number {
    const rows = new Float32Array(height);
    const columns = new Float32Array(width);

    for (let index = 0; index < ink.length; index += 1) {
        if (ink[index] >= INK_LEVEL) {
            rows[Math.floor(index / width)] += 1;
            columns[index % width] += 1;
        }
    }

    const smooth = pen * 8;
    const upright = unevenness(rows, smooth);

    return upright <= 0 ? 0 : unevenness(columns, smooth) / upright;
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

/** Turns the page about its middle by `degrees`, keeping its size; the corners fall off. */
function turnBy(
    ink: Uint8ClampedArray,
    width: number,
    height: number,
    degrees: number,
): Uint8ClampedArray {
    const out = new Uint8ClampedArray(ink.length);
    const angle = (degrees * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const cx = width / 2;
    const cy = height / 2;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            // Where this pixel of the level page was in the tilted one.
            const dx = x - cx;
            const dy = y - cy;
            const sx = cx + dx * cos - dy * sin;
            const sy = cy + dx * sin + dy * cos;
            const x0 = Math.floor(sx);
            const y0 = Math.floor(sy);

            if (x0 < 0 || y0 < 0 || x0 + 1 >= width || y0 + 1 >= height) {
                continue;
            }

            const fx = sx - x0;
            const fy = sy - y0;
            const at = y0 * width + x0;

            out[y * width + x] =
                (ink[at] * (1 - fx) + ink[at + 1] * fx) * (1 - fy) +
                (ink[at + width] * (1 - fx) + ink[at + width + 1] * fx) * fy;
        }
    }

    return out;
}

/** Makes the lines of writing level: by sliding columns when the tilt is small, by turning when not. */
export function levelPage(
    ink: Uint8ClampedArray,
    width: number,
    height: number,
): Uint8ClampedArray {
    const degrees = findTiltDegrees(ink, width, height);

    return Math.abs(degrees) <= SHEAR_LIMIT
        ? straighten(ink, width, height, Math.tan((degrees * Math.PI) / 180))
        : turnBy(ink, width, height, degrees);
}
