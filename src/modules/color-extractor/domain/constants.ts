import { DECODABLE_IMAGE_TYPES, type DecodableImageType } from "@/modules/tools/types";
import type { ExtractorOptions } from "../types";

export const MIN_COUNT = 2;
export const MAX_COUNT = 16;
export const DEFAULT_COUNT = 8;

/** Per file. Everything is decoded in this tab, so the ceiling is memory. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/**
 * Checked after decoding: a small PNG can hold a hundred megapixels, and four
 * bytes per pixel is what has to fit.
 */
export const MAX_PIXELS = 40_000_000;

/**
 * The most pixels a histogram looks at. Every Nth row and column is read until
 * the picture is under this, which is plenty to tell a palette apart and keeps a
 * 40-megapixel photograph as quick as a thumbnail.
 */
export const MAX_SAMPLES = 160_000;

/** Below this alpha a pixel is background, not colour, and is left out. */
export const OPAQUE_ALPHA = 128;

/** Bits kept per channel when binning: 32 levels, 32,768 bins. */
export const BIN_BITS = 5;

export const IMAGE_FILE_LIMITS = {
    allowedTypes: DECODABLE_IMAGE_TYPES,
    maxBytes: MAX_IMAGE_BYTES,
} as const satisfies { allowedTypes: readonly DecodableImageType[]; maxBytes: number };

export const IMAGE_ACCEPT_ATTRIBUTE = DECODABLE_IMAGE_TYPES.join(",");

export const DEFAULT_OPTIONS: ExtractorOptions = {
    count: DEFAULT_COUNT,
    format: "hex",
};
