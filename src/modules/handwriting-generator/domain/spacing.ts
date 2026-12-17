import type { GlyphSample } from "../types";
import { BANGLA_BODY, SAMPLE_X_HEIGHT } from "./constants";

/** Heights a letter's two sides are read at, from the foot of a "g" to the top of a "b". */
const BANDS = 10;
const LOWEST = -0.7;
const HIGHEST = 1.8;

/** The most one letter may tuck under another, in x-heights. */
const MAX_TUCK = 0.45;

const INK = 70;

type Sides = {
    /** Per band, empty space before the ink and after it. `null` where there is none. */
    readonly before: readonly (number | null)[];
    readonly after: readonly (number | null)[];
};

const known = new WeakMap<GlyphSample, Sides>();

function sidesOf(sample: GlyphSample): Sides {
    const cached = known.get(sample);

    if (cached !== undefined) {
        return cached;
    }

    const before = Array<number | null>(BANDS).fill(null);
    const after = Array<number | null>(BANDS).fill(null);
    const step = (HIGHEST - LOWEST) / BANDS;

    for (let y = 0; y < sample.height; y += 1) {
        const height = (sample.ascent - y) / SAMPLE_X_HEIGHT;
        const band = Math.floor((height - LOWEST) / step);

        if (band < 0 || band >= BANDS) {
            continue;
        }

        for (let x = 0; x < sample.width; x += 1) {
            if (sample.data[y * sample.width + x] >= INK) {
                const right = sample.width - 1 - x;

                before[band] = Math.min(before[band] ?? x, x);
                after[band] = Math.min(after[band] ?? right, right);
            }
        }
    }

    const sides = { before, after };

    known.set(sample, sides);

    return sides;
}

/**
 * How far the second letter can slide under the first before their ink would be
 * closer than their boxes are, in x-heights.
 *
 * Boxes alone leave a hole in "ry": the tail of the y reaches back under the r,
 * so the two look a space apart. A hand closes that gap without thinking.
 */
export function tuck(first: GlyphSample, second: GlyphSample): number {
    const { after } = sidesOf(first);
    const { before } = sidesOf(second);
    let room = Infinity;

    for (let band = 0; band < BANDS; band += 1) {
        // A band either side too: a pen does not slip one letter between two strokes.
        for (const beside of [band - 1, band, band + 1]) {
            const left = after[band];
            const right = before[beside];

            if (left !== null && right !== null && right !== undefined) {
                room = Math.min(room, left + right);
            }
        }
    }

    return room === Infinity ? 0 : Math.min(MAX_TUCK, room / SAMPLE_X_HEIGHT);
}

/** The strip a Bangla letter's body fills: clear of the headline, down to the line. */
const BODY_TOP = BANGLA_BODY * 0.82;
const BODY_BOTTOM = -0.05;

type Body = { readonly before: number; readonly after: number };

const bodies = new WeakMap<GlyphSample, Body>();

/** Empty space beside the ink between the headline and the line. */
function bodyOf(sample: GlyphSample): Body {
    const cached = bodies.get(sample);

    if (cached !== undefined) {
        return cached;
    }

    let left = sample.width;
    let right = -1;

    for (let y = 0; y < sample.height; y += 1) {
        const height = (sample.ascent - y) / SAMPLE_X_HEIGHT;

        if (height > BODY_TOP || height < BODY_BOTTOM) {
            continue;
        }

        for (let x = 0; x < sample.width; x += 1) {
            if (sample.data[y * sample.width + x] >= INK) {
                left = Math.min(left, x);
                right = Math.max(right, x);
            }
        }
    }

    const body =
        right === -1 ? { before: 0, after: 0 } : { before: left, after: sample.width - 1 - right };

    bodies.set(sample, body);

    return body;
}

/**
 * How far a Bangla letter slides under the one before it, in x-heights.
 *
 * The arch of a ি reaches over the whole next letter and that of a ী back over
 * the last one, so it is the bodies that stand side by side, not the boxes.
 */
export function tuckUnderHeadline(first: GlyphSample, second: GlyphSample): number {
    return (bodyOf(first).after + bodyOf(second).before) / SAMPLE_X_HEIGHT;
}
