import type { PixelSize } from "@/modules/tools/types";
import {
    MAX_COLUMNS,
    MAX_GAP,
    MAX_OUTPUT_EDGE,
    MAX_OUTPUT_PIXELS,
    MAX_CELL,
    MAX_SPACING,
    MIN_CELL,
    MIN_COLUMNS,
    MIN_GAP,
    MIN_SPACING,
} from "./constants";
import type { Alignment, CombineOptions, PlanResult, Placement, Rect } from "../types";

export function clampTo(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, Math.round(value)));
}

/** Whether a canvas this size is one the tool will build. */
export function isOutputAllowed(size: PixelSize): boolean {
    return (
        size.width >= 1 &&
        size.height >= 1 &&
        size.width <= MAX_OUTPUT_EDGE &&
        size.height <= MAX_OUTPUT_EDGE &&
        size.width * size.height <= MAX_OUTPUT_PIXELS
    );
}

/** Where a picture sits across the other axis: flush to the start, centred, or flush to the end. */
function offsetFor(align: Alignment, room: number): number {
    switch (align) {
        case "start":
            return 0;
        case "center":
            return Math.round(room / 2);
        case "end":
            return room;
    }
}

/**
 * One row (or one column) of pictures.
 *
 * Written once for both directions: `along` is the axis the pictures follow and
 * `across` the other, so side by side and stacked are the same arithmetic with
 * the axes swapped. When `matchSize` is on every picture is scaled to the
 * largest `across` extent, which upscales the smaller ones — the alternative is
 * to match to the smallest and throw detail away, and turning the switch off is
 * how a reader keeps every pixel exactly as it was.
 */
function planLinear(
    sizes: readonly PixelSize[],
    options: Pick<CombineOptions, "mode" | "matchSize" | "align" | "gap">,
): PlanResult {
    const horizontal = options.mode === "side-by-side";
    const gap = clampTo(options.gap, MIN_GAP, MAX_GAP);
    const across = (size: PixelSize) => (horizontal ? size.height : size.width);
    const along = (size: PixelSize) => (horizontal ? size.width : size.height);
    const target = Math.max(...sizes.map(across));

    const scaled = sizes.map((size) => {
        if (!options.matchSize || across(size) === target) {
            return { along: along(size), across: across(size) };
        }

        return {
            along: Math.max(1, Math.round((along(size) * target) / across(size))),
            across: target,
        };
    });

    const crossLength = Math.max(...scaled.map((item) => item.across));
    const alongLength =
        scaled.reduce((total, item) => total + item.along, 0) + gap * (sizes.length - 1);
    let cursor = 0;

    const placements: Placement[] = scaled.map((item, index) => {
        const offset = offsetFor(options.align, crossLength - item.across);
        const placement: Placement = horizontal
            ? { index, x: cursor, y: offset, width: item.along, height: item.across }
            : { index, x: offset, y: cursor, width: item.across, height: item.along };

        cursor += item.along + gap;

        return placement;
    });

    const canvas = horizontal
        ? { width: alongLength, height: crossLength }
        : { width: crossLength, height: alongLength };

    return isOutputAllowed(canvas)
        ? {
              ok: true,
              plan: {
                  canvas,
                  placements,
                  captions: [],
                  captionFontSize: 0,
                  title: null,
                  titleFontSize: 0,
              },
          }
        : { ok: false, reason: "output_too_large" };
}

/** Caption text scales with the cell, within a range that stays legible. */
export function captionFontSize(cellSize: number): number {
    return Math.min(26, Math.max(11, Math.round(cellSize * 0.055)));
}

/**
 * A grid of square cells, each holding one picture scaled to fit inside it and
 * centred, with an optional name underneath and an optional title above.
 *
 * Pictures are scaled to fit, up or down: a contact sheet is an overview, and a
 * row of tiny native-size icons beside full cells reads as a layout mistake.
 */
function planSheet(
    sizes: readonly PixelSize[],
    options: Pick<CombineOptions, "columns" | "cellSize" | "spacing" | "showNames" | "title">,
): PlanResult {
    const columns = Math.min(clampTo(options.columns, MIN_COLUMNS, MAX_COLUMNS), sizes.length);
    const cell = clampTo(options.cellSize, MIN_CELL, MAX_CELL);
    const spacing = clampTo(options.spacing, MIN_SPACING, MAX_SPACING);
    const rows = Math.ceil(sizes.length / columns);
    const font = captionFontSize(cell);
    const captionBand = options.showNames ? Math.round(font * 2) : 0;
    const hasTitle = options.title.trim().length > 0;
    const titleFont = Math.round(font * 1.7);
    const titleBand = hasTitle ? Math.round(titleFont * 2.2) : 0;

    const width = spacing + columns * (cell + spacing);
    const height = titleBand + spacing + rows * (cell + captionBand + spacing);

    const placements: Placement[] = [];
    const captions: Rect[] = [];

    for (const [index, size] of sizes.entries()) {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = spacing + column * (cell + spacing);
        const y = titleBand + spacing + row * (cell + captionBand + spacing);
        const scale = Math.min(cell / size.width, cell / size.height);
        const fitted = {
            width: Math.max(1, Math.round(size.width * scale)),
            height: Math.max(1, Math.round(size.height * scale)),
        };

        placements.push({
            index,
            x: x + Math.round((cell - fitted.width) / 2),
            y: y + Math.round((cell - fitted.height) / 2),
            ...fitted,
        });
        captions.push({ x, y: y + cell, width: cell, height: captionBand });
    }

    const canvas = { width, height };

    if (!isOutputAllowed(canvas)) {
        return { ok: false, reason: "output_too_large" };
    }

    return {
        ok: true,
        plan: {
            canvas,
            placements,
            captions: options.showNames
                ? captions.map((caption, index) => ({ ...caption, index }))
                : [],
            captionFontSize: font,
            title: hasTitle ? { x: 0, y: 0, width, height: titleBand } : null,
            titleFontSize: titleFont,
        },
    };
}

/**
 * Where everything goes on the finished image, from the pictures' sizes alone.
 *
 * Pure arithmetic with no pixels in it, which is the point: the preview is
 * drawn from this same plan with plain layout, and so is the export, so the
 * two cannot disagree — and `bun test` can assert exact coordinates.
 */
export function planCombine(sizes: readonly PixelSize[], options: CombineOptions): PlanResult {
    if (sizes.length === 0) {
        return { ok: false, reason: "no_images" };
    }

    return options.mode === "contact-sheet"
        ? planSheet(sizes, options)
        : planLinear(sizes, options);
}
