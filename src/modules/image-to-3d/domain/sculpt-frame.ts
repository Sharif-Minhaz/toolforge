import type { PhotoPixels } from "../types";

/**
 * The photo the way TripoSR was trained on photos: the object alone, on mid grey, across
 * 0.85 of a square. On white it takes the backdrop for a wall behind the object, and at
 * another size it gets the proportions wrong.
 */

/** The side of the square the model is given, in pixels. */
export const FRAME_PIXELS = 512;

const SUBJECT_SHARE = 0.85;
const GREY = 128;

/** Looked at this many times along each side of a pixel, so that a smaller copy is smooth. */
const SAMPLES = 2;

/** The square in the photo's own pixels. It hangs over the photo's edge when it has to. */
export type SculptFrame = {
    readonly left: number;
    readonly top: number;
    readonly side: number;
};

type Size = Pick<PhotoPixels, "width" | "height">;

/** `null` for an object with nothing in it. */
export function frameObject(object: Uint8Array, { width, height }: Size): SculptFrame | null {
    let [left, top, right, bottom] = [width, height, 0, 0];

    object.forEach((bit, pixel) => {
        if (bit === 1) {
            const [x, y] = [pixel % width, Math.floor(pixel / width)];

            left = Math.min(left, x);
            right = Math.max(right, x + 1);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y + 1);
        }
    });

    if (right <= left) {
        return null;
    }

    const side = Math.max(right - left, bottom - top) / SUBJECT_SHARE;

    return { left: (left + right - side) / 2, top: (top + bottom - side) / 2, side };
}

/** That square of the photo, with grey wherever the object is not. */
export function framePhoto(
    { width, height, data }: PhotoPixels,
    object: Uint8Array,
    frame: SculptFrame,
): PhotoPixels {
    const area = FRAME_PIXELS * FRAME_PIXELS;
    const framed = new Uint8ClampedArray(area * 4);
    const scale = frame.side / FRAME_PIXELS;
    const share = 1 / (SAMPLES * SAMPLES);

    for (let place = 0; place < area; place += 1) {
        const [column, row] = [place % FRAME_PIXELS, Math.floor(place / FRAME_PIXELS)];
        const sum = [0, 0, 0];

        for (let sample = 0; sample < SAMPLES * SAMPLES; sample += 1) {
            const x = frame.left + (column + ((sample % SAMPLES) + 0.5) / SAMPLES) * scale - 0.5;
            const y =
                frame.top + (row + (Math.floor(sample / SAMPLES) + 0.5) / SAMPLES) * scale - 0.5;
            const [x0, y0] = [Math.floor(x), Math.floor(y)];

            for (let corner = 0; corner < 4; corner += 1) {
                const [i, j] = [x0 + (corner & 1), y0 + (corner >> 1)];
                const weight = (1 - Math.abs(x - i)) * (1 - Math.abs(y - j)) * share;
                const pixel = j * width + i;
                const isObject = i >= 0 && j >= 0 && i < width && j < height && object[pixel] === 1;

                for (let channel = 0; channel < 3; channel += 1) {
                    sum[channel] += weight * (isObject ? data[pixel * 4 + channel] : GREY);
                }
            }
        }

        framed.set([...sum, 255], place * 4);
    }

    return { width: FRAME_PIXELS, height: FRAME_PIXELS, data: framed };
}

/** Which of `side` by `side` squares of the frame are mostly the object. */
export function seenInFrame(
    object: Uint8Array,
    { width, height }: Size,
    frame: SculptFrame,
    side: number,
): Uint8Array {
    return Uint8Array.from({ length: side * side }, (_, place) => {
        const x = Math.floor(frame.left + (((place % side) + 0.5) / side) * frame.side);
        const y = Math.floor(frame.top + ((Math.floor(place / side) + 0.5) / side) * frame.side);

        return x >= 0 && y >= 0 && x < width && y < height ? object[y * width + x] : 0;
    });
}
