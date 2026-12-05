import type { RasterFormat } from "@/modules/tools/types";

/**
 * Every look the tool can apply, as a literal union so `filters.<id>` message
 * keys stay statically checkable. `none` is the original — a real entry rather
 * than an absence, so the grid always has a "no change" tile to compare against.
 *
 * Grouped the way the grid reads: single tonal operations, then the ones that
 * look at neighbouring pixels, then the adjustments that go both ways, then the
 * film-style recipes that chain several of them.
 */
export const FILTER_IDS = [
    "none",
    "grayscale",
    "sepia",
    "invert",
    "duotone",
    "colorize",
    "threshold",
    "posterize",
    "solarize",
    "emboss",
    "edges",
    "sketch",
    "halftone",
    "pixelate",
    "blur",
    "sharpen",
    "vignette",
    "grain",
    "gamma",
    "brightness",
    "contrast",
    "hue",
    "temperature",
    "vintage",
    "noir",
    "fade",
    "cinematic",
] as const;

export type FilterId = (typeof FILTER_IDS)[number];

/** The formats this tool writes. AVIF is left out: it is slow and this is a one-picture tool. */
export const FILTER_OUTPUT_FORMATS = [
    "png",
    "jpeg",
    "webp",
] as const satisfies readonly RasterFormat[];

export type FilterOutputFormat = (typeof FILTER_OUTPUT_FORMATS)[number];

export type FilterOptions = {
    readonly filter: FilterId;
    /**
     * How strong the look is. For most it is 0–100, a blend from the original
     * towards the finished look; for the adjustments that go both ways it is
     * −100 to 100 with 0 at no change. See `domain/looks.ts`.
     */
    readonly strength: number;
    /** `#rrggbb`, used by Duotone. */
    readonly shadowColor: string;
    /** `#rrggbb`, used by Duotone. */
    readonly highlightColor: string;
    /** `#rrggbb`, used by Colorize. */
    readonly tintColor: string;
    readonly format: FilterOutputFormat;
    /** 10–100. Ignored by PNG. */
    readonly quality: number;
};

/** One colour as red, green and blue bytes. */
export type Rgb = readonly [number, number, number];

/** The colours a look can ask for, already parsed. */
export type FilterColors = {
    readonly shadow: Rgb;
    readonly highlight: Rgb;
    readonly tint: Rgb;
};

/** The part of `ImageData` the filters read; a plain shape so tests need no canvas. */
export type FilterSource = {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
};

export type FilterFailureReason =
    | "empty_file"
    | "unsupported_type"
    | "too_large"
    | "too_many_pixels"
    | "undecodable"
    | "encode_failed";
