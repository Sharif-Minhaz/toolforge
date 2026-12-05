import type { ExtractedColor } from "../types";

/**
 * The colour under a point on a picture shown at some other size.
 *
 * `fractionX` and `fractionY` are 0–1 across the displayed picture — the
 * pointer's offset divided by the frame's width and height — so the maths never
 * needs to know how large the picture is on screen, which is the part that
 * changes with the sidebar and the viewport. Returns `null` for a transparent
 * pixel, which has no colour worth copying.
 */
export function colorAt(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    fractionX: number,
    fractionY: number,
): Pick<ExtractedColor, "r" | "g" | "b"> | null {
    const x = Math.min(width - 1, Math.max(0, Math.floor(fractionX * width)));
    const y = Math.min(height - 1, Math.max(0, Math.floor(fractionY * height)));
    const index = (y * width + x) * 4;

    if (data[index + 3] === 0) {
        return null;
    }

    return { r: data[index], g: data[index + 1], b: data[index + 2] };
}
