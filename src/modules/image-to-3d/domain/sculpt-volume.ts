import { VOLUME_REACH, type HeightGrid } from "./height-grid";

/**
 * Reading what the sculptor answers with: where the object is, at two finenesses, and its
 * colours. `spaces/image-to-3d/README.md` is the other half of this and says what each
 * byte means; a change to one is a change to both.
 */

export const FINE_SIDE = 193;
export const MEDIUM_SIDE = 129;

/** One for every corner of each grid, and three more for every colour. */
export const VOLUME_BYTES = FINE_SIDE ** 3 + MEDIUM_SIDE ** 3 * 4;

/** The byte that means the surface itself, and how much further one more byte is. */
const SURFACE_BYTE = 128;
const HEIGHT_PER_BYTE = 10 / 127;

/** A corner this far in or out is only that: far. */
const FURTHEST = 126.5 * HEIGHT_PER_BYTE;

/** Grey, for where there is no colour. */
const UNSAID = 128;

export type SculptVolume = {
    readonly fine: HeightGrid;
    readonly medium: HeightGrid;
    /** Straight RGB at the corners of the medium grid. */
    readonly colors: Uint8Array;
};

/** `null` for anything that is not as long as a volume is. */
export function readVolume(bytes: Uint8Array): SculptVolume | null {
    if (bytes.length !== VOLUME_BYTES) {
        return null;
    }

    const [fineEnd, mediumEnd] = [FINE_SIDE ** 3, FINE_SIDE ** 3 + MEDIUM_SIDE ** 3];
    const gridOf = (side: number, from: number, to: number): HeightGrid => ({
        side,
        heights: Float32Array.from(
            bytes.subarray(from, to),
            (byte) => (byte - SURFACE_BYTE) * HEIGHT_PER_BYTE,
        ),
    });

    return {
        fine: gridOf(FINE_SIDE, 0, fineEnd),
        medium: gridOf(MEDIUM_SIDE, fineEnd, mediumEnd),
        colors: bytes.subarray(mediumEnd),
    };
}

/** Corners this many cells away still have a say in a colour, and how fast it fades. */
const BLEND_REACH = 2;
const BLEND_FADE = 1.1;

/** What a corner outside the object counts for, beside one inside. */
const OUTSIDE_SHARE = 0.1;

/**
 * The colour at each of some points on the surface, in the model's own axes.
 *
 * TripoSR's colours change with depth, and fast. Blended from the eight corners round a
 * point, they changed with where the surface passed between two layers of corners, and a
 * curved back came out in rings like a map's. Blended from a few layers they do not. Mostly
 * the ones inside: past the surface the colours pale, and a red teapot went pink.
 */
export function colorsAt({ medium, colors }: SculptVolume, points: Float32Array): Uint8Array {
    const last = MEDIUM_SIDE - 1;
    const found = new Uint8Array(points.length);

    for (let point = 0; point < points.length; point += 3) {
        const along = [0, 1, 2].map((axis) =>
            Math.min(last, Math.max(0, ((points[point + axis] / VOLUME_REACH + 1) / 2) * last)),
        );
        const [from, to] = [
            along.map((place) => Math.max(0, Math.ceil(place - BLEND_REACH))),
            along.map((place) => Math.min(last, Math.floor(place + BLEND_REACH))),
        ];
        const sum = [0, 0, 0];
        let total = 0;

        for (let z = from[2]; z <= to[2]; z += 1) {
            for (let y = from[1]; y <= to[1]; y += 1) {
                for (let x = from[0]; x <= to[0]; x += 1) {
                    const corner = (z * MEDIUM_SIDE + y) * MEDIUM_SIDE + x;

                    const height = medium.heights[corner];

                    // Too far from the surface for the sculptor to have said its colour.
                    if (Math.abs(height) >= FURTHEST) {
                        continue;
                    }

                    const away = (x - along[0]) ** 2 + (y - along[1]) ** 2 + (z - along[2]) ** 2;
                    const weight =
                        Math.exp(-away / (2 * BLEND_FADE ** 2)) * (height > 0 ? 1 : OUTSIDE_SHARE);

                    total += weight;

                    for (let channel = 0; channel < 3; channel += 1) {
                        sum[channel] += weight * colors[corner * 3 + channel];
                    }
                }
            }
        }

        sum.forEach((value, channel) => {
            found[point + channel] = total === 0 ? UNSAID : Math.round(value / total);
        });
    }

    return found;
}
