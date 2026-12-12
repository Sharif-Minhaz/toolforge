/**
 * Where each picture goes when several are joined into one.
 *
 * Pure, so the arithmetic is tested without a canvas. A minimal version of the
 * site's combiner: a row, a column or a grid, one gap, one background. Nothing
 * is ever scaled *up* beyond the smallest picture, so joining does not invent
 * pixels.
 */

export const COMBINE_DIRECTIONS = ["horizontal", "vertical", "grid"] as const;

export type CombineDirection = (typeof COMBINE_DIRECTIONS)[number];

export const MAX_COMBINE_IMAGES = 24;

export const MAX_COMBINE_PIXELS = 64_000_000;

export type Size = { readonly width: number; readonly height: number };

export type CombineOptions = {
    readonly direction: CombineDirection;
    /** Columns for a grid; ignored otherwise. */
    readonly columns: number;
    readonly gap: number;
};

export type Placement = {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
};

export type CombinePlan =
    | {
          readonly ok: true;
          readonly width: number;
          readonly height: number;
          readonly placements: readonly Placement[];
      }
    | {
          readonly ok: false;
          readonly refusal: "no_images" | "too_many_images" | "too_many_pixels" | "bad_size";
      };

function fitInside(size: Size, box: Size): Size {
    const scale = Math.min(box.width / size.width, box.height / size.height);

    return {
        width: Math.max(1, Math.round(size.width * scale)),
        height: Math.max(1, Math.round(size.height * scale)),
    };
}

export function planCombine(sizes: readonly Size[], options: CombineOptions): CombinePlan {
    if (sizes.length === 0) {
        return { ok: false, refusal: "no_images" };
    }

    if (sizes.length > MAX_COMBINE_IMAGES) {
        return { ok: false, refusal: "too_many_images" };
    }

    if (
        sizes.some((size) => !(size.width > 0 && size.height > 0)) ||
        !Number.isInteger(options.gap) ||
        options.gap < 0 ||
        options.gap > 1000
    ) {
        return { ok: false, refusal: "bad_size" };
    }

    const { gap } = options;
    const smallestWidth = Math.min(...sizes.map((size) => size.width));
    const smallestHeight = Math.min(...sizes.map((size) => size.height));
    const placements: Placement[] = [];
    let width = 0;
    let height = 0;

    if (options.direction === "horizontal") {
        let x = 0;

        for (const size of sizes) {
            const fitted = fitInside(size, { width: size.width, height: smallestHeight });

            placements.push({ x, y: 0, ...fitted });
            x += fitted.width + gap;
        }

        width = x - gap;
        height = smallestHeight;
    } else if (options.direction === "vertical") {
        let y = 0;

        for (const size of sizes) {
            const fitted = fitInside(size, { width: smallestWidth, height: size.height });

            placements.push({ x: 0, y, ...fitted });
            y += fitted.height + gap;
        }

        width = smallestWidth;
        height = y - gap;
    } else {
        const columns = Math.min(sizes.length, Math.max(1, Math.round(options.columns)));
        const rows = Math.ceil(sizes.length / columns);

        // Every cell is the smallest picture's size, each picture fitted inside and centred.
        for (const [index, size] of sizes.entries()) {
            const fitted = fitInside(size, { width: smallestWidth, height: smallestHeight });
            const column = index % columns;
            const row = Math.floor(index / columns);

            placements.push({
                x: column * (smallestWidth + gap) + Math.floor((smallestWidth - fitted.width) / 2),
                y: row * (smallestHeight + gap) + Math.floor((smallestHeight - fitted.height) / 2),
                ...fitted,
            });
        }

        width = columns * smallestWidth + (columns - 1) * gap;
        height = rows * smallestHeight + (rows - 1) * gap;
    }

    if (width * height > MAX_COMBINE_PIXELS) {
        return { ok: false, refusal: "too_many_pixels" };
    }

    return { ok: true, width, height, placements };
}
