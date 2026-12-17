import type { InkPatch } from "../types";
import { INK_LEVEL } from "./constants";

/** A patch this big is the edge of the paper, a hand or a drawing, not a word. */
const MAX_WIDTH_SHARE = 0.9;
const MAX_HEIGHT_SHARE = 0.3;

/** Of the width. A photo cropped to one line is mostly letter from top to bottom. */
const MIN_PAGE_HEIGHT = 0.15;

/**
 * Labels every connected patch of ink. Diagonal neighbours touch, because a
 * thin stroke drawn at an angle is joined only by its corners. Specks smaller
 * than the dot a pen leaves are dropped, and so is anything page-sized.
 */
export function findPatches(
    ink: Uint8ClampedArray,
    width: number,
    height: number,
    stroke: number,
): { labels: Int32Array; patches: InkPatch[] } {
    const labels = new Int32Array(width * height);
    const patches: InkPatch[] = [];
    const stack = new Int32Array(width * height);
    const minArea = Math.max(3, stroke * stroke * 0.5);
    let next = 1;

    for (let start = 0; start < ink.length; start += 1) {
        if (ink[start] < INK_LEVEL || labels[start] !== 0) {
            continue;
        }

        let size = 1;
        let left = width;
        let right = 0;
        let top = height;
        let bottom = 0;
        let area = 0;

        stack[0] = start;
        labels[start] = next;

        while (size > 0) {
            size -= 1;

            const index = stack[size];
            const x = index % width;
            const y = (index - x) / width;

            area += 1;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);

            for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
                for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
                    const beside = ny * width + nx;

                    if (ink[beside] >= INK_LEVEL && labels[beside] === 0) {
                        labels[beside] = next;
                        stack[size] = beside;
                        size += 1;
                    }
                }
            }
        }

        const rect = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
        const pageSized =
            rect.width > width * MAX_WIDTH_SHARE ||
            rect.height > Math.max(height * MAX_HEIGHT_SHARE, width * MIN_PAGE_HEIGHT);

        if (area >= minArea && !pageSized) {
            patches.push({ id: next, rect, area });
        }

        next += 1;
    }

    return { labels, patches };
}
