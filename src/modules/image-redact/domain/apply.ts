import { boxBlur } from "@/modules/tools/domain/box-blur";
import { scaleRect } from "./geometry";
import type { PixelGrid, Rect, Region } from "../types";

const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

function boxColor(value: string): [number, number, number] {
    const match = HEX_COLOR.exec(value.trim());

    return match === null
        ? [17, 17, 17]
        : [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
}

/** The part of a rectangle that is actually on the picture, or `null` when none of it is. */
function clip(rect: Rect, width: number, height: number): Rect | null {
    const x = Math.max(0, rect.x);
    const y = Math.max(0, rect.y);
    const right = Math.min(width, rect.x + rect.width);
    const bottom = Math.min(height, rect.y + rect.height);

    return right <= x || bottom <= y ? null : { x, y, width: right - x, height: bottom - y };
}

function copyOut(source: PixelGrid, rect: Rect): Uint8ClampedArray {
    const rowBytes = rect.width * 4;
    const out = new Uint8ClampedArray(rect.height * rowBytes);

    for (let row = 0; row < rect.height; row += 1) {
        const from = ((rect.y + row) * source.width + rect.x) * 4;

        out.set(source.data.subarray(from, from + rowBytes), row * rowBytes);
    }

    return out;
}

function copyBack(target: Uint8ClampedArray, width: number, rect: Rect, piece: Uint8ClampedArray) {
    const rowBytes = rect.width * 4;

    for (let row = 0; row < rect.height; row += 1) {
        target.set(
            piece.subarray(row * rowBytes, (row + 1) * rowBytes),
            ((rect.y + row) * width + rect.x) * 4,
        );
    }
}

/**
 * Blurs a patch using only the patch's own pixels.
 *
 * The region is cut out, blurred as a picture of its own, and put back — so the
 * edge clamps inside the region and nothing outside it is ever read. That is
 * the safer way round for a tool whose job is hiding things: a blur that pulled
 * in its surroundings would put a halo of neighbouring colour on the patch, and
 * the patch would depend on what was around it rather than only on what it hides.
 */
function blurPatch(patch: Uint8ClampedArray, rect: Rect, radius: number): Uint8ClampedArray {
    return boxBlur(patch, rect.width, rect.height, radius);
}

/**
 * Replaces each block of a patch with its average colour. Blocks start at the
 * patch's top left, so the grid is anchored to the area rather than to the
 * picture and moving the area does not shimmer its blocks.
 */
function pixelatePatch(patch: Uint8ClampedArray, rect: Rect, block: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(patch);
    const size = Math.max(1, Math.round(block));

    for (let top = 0; top < rect.height; top += size) {
        for (let left = 0; left < rect.width; left += size) {
            const bottom = Math.min(rect.height, top + size);
            const right = Math.min(rect.width, left + size);
            const sums = [0, 0, 0];

            for (let y = top; y < bottom; y += 1) {
                for (let x = left; x < right; x += 1) {
                    const index = (y * rect.width + x) * 4;

                    sums[0] += patch[index];
                    sums[1] += patch[index + 1];
                    sums[2] += patch[index + 2];
                }
            }

            const count = (bottom - top) * (right - left);

            for (let y = top; y < bottom; y += 1) {
                for (let x = left; x < right; x += 1) {
                    const index = (y * rect.width + x) * 4;

                    out[index] = sums[0] / count;
                    out[index + 1] = sums[1] / count;
                    out[index + 2] = sums[2] / count;
                }
            }
        }
    }

    return out;
}

/**
 * Applies every area to a picture, in order, and returns **new** pixels; the
 * source is never written to.
 *
 * Pixels outside every area come back byte for byte as they went in. A black
 * box is fully opaque whatever was under it — it is the one kind that hides
 * rather than obscures, because a blur or a mosaic with a small enough setting
 * can be partly undone and a filled rectangle cannot.
 *
 * `scale` is how much smaller the pixels are than the picture the areas were
 * drawn on (1 for the full-size export, under 1 for the on-screen copy), so the
 * preview shows an area in the same place with a proportionate strength.
 */
export function applyRegions(
    source: PixelGrid,
    regions: readonly Region[],
    scale = 1,
): Uint8ClampedArray<ArrayBuffer> {
    const output = new Uint8ClampedArray(source.data);
    // Named, never spread: the page passes a real `ImageData`, whose `width`
    // and `height` are prototype getters that `{ ...source }` silently drops —
    // every patch was then read at NaN offsets and came back transparent.
    const working: PixelGrid = { width: source.width, height: source.height, data: output };

    for (const region of regions) {
        const rect = clip(
            scale === 1
                ? region
                : scaleRect(
                      region,
                      { width: source.width / scale, height: source.height / scale },
                      source,
                  ),
            source.width,
            source.height,
        );

        if (rect === null) {
            continue;
        }

        if (region.kind === "box") {
            const [r, g, b] = boxColor(region.color);

            // Written channel by channel: an array per pixel made a large box
            // the slowest kind to draw, on a path that runs on every drag.
            for (let y = rect.y; y < rect.y + rect.height; y += 1) {
                let index = (y * source.width + rect.x) * 4;

                for (let x = 0; x < rect.width; x += 1) {
                    output[index] = r;
                    output[index + 1] = g;
                    output[index + 2] = b;
                    output[index + 3] = 255;
                    index += 4;
                }
            }

            continue;
        }

        const strength = Math.max(1, Math.round(region.strength * scale));
        const patch = copyOut(working, rect);
        const done =
            region.kind === "blur"
                ? blurPatch(patch, rect, strength)
                : pixelatePatch(patch, rect, strength);

        copyBack(output, source.width, rect, done);
    }

    return output;
}
