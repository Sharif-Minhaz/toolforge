import type { PixelSize } from "@/modules/tools/types";
import type { Rect } from "@/modules/tools/types/regions";
import { INK_THRESHOLD } from "./constants";

type Pixels = PixelSize & { readonly data: Uint8ClampedArray };

/** The smallest box holding all the ink, or `null` when nothing was drawn. */
export function inkBounds({ data, width, height }: Pixels): Rect | null {
    let left = width;
    let right = -1;
    let top = height;
    let bottom = -1;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (data[(y * width + x) * 4 + 3] >= INK_THRESHOLD) {
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = y;
            }
        }
    }

    return right === -1
        ? null
        : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The alpha channel on its own, which is all the tracer reads. */
export function alphaOf(data: Uint8ClampedArray): Uint8ClampedArray {
    const alpha = new Uint8ClampedArray(data.length / 4);

    for (let index = 0; index < alpha.length; index += 1) {
        alpha[index] = data[index * 4 + 3];
    }

    return alpha;
}
