import type { CleanPage, Letter } from "../types";
import { INK_LEVEL } from "./constants";

/** A letter by the pixels it is made of, before it has a place in a page's labels. */
export type InkLetter = Omit<Letter, "rect" | "patches"> & { readonly pixels: readonly number[] };

export type LettersFound = { readonly page: CleanPage; readonly letters: readonly Letter[] };

/**
 * Labels a page's ink by letter instead of by patch. Letters reach over and under
 * each other, so a rectangle cannot say whose a pixel is; a label can.
 */
export function relabelPage(page: CleanPage, found: readonly InkLetter[]): LettersFound {
    const { width, height, data } = page;
    const labels = new Int32Array(data.length);
    const letters: Letter[] = [];
    const areas: number[] = [];

    for (const { pixels, ...letter } of found) {
        if (pixels.length === 0) {
            continue;
        }

        const id = letters.length + 1;
        let x0 = width;
        let x1 = 0;
        let y0 = height;
        let y1 = 0;
        let area = 0;

        for (const at of pixels) {
            const x = at % width;
            const y = (at - x) / width;

            labels[at] = id;
            area += data[at] >= INK_LEVEL ? 1 : 0;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
        }

        areas.push(area);
        letters.push({
            ...letter,
            rect: { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 },
            patches: [id],
        });
    }

    return {
        letters,
        page: {
            ...page,
            labels,
            patches: letters.map(({ rect }, index) => ({
                id: index + 1,
                rect,
                area: areas[index],
            })),
        },
    };
}
