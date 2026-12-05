import { DECODABLE_IMAGE_TYPES, type DecodableImageType } from "@/modules/tools/types";
import { DEFAULT_HIGHLIGHT_COLOR, DEFAULT_SHADOW_COLOR, DEFAULT_TINT_COLOR } from "./colors";
import type { FilterOptions } from "../types";

/** The widest range any look uses. Each look narrows it: see `looks.ts`. */
export const MIN_STRENGTH = -100;
export const MAX_STRENGTH = 100;
export const DEFAULT_STRENGTH = 100;

export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;
export const DEFAULT_QUALITY = 92;

/** Per file. Everything is decoded in this tab, so the ceiling is memory. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/**
 * Checked after decoding, not from the file size: a small PNG can hold a hundred
 * megapixels and four bytes per pixel is what has to fit. Lower than the
 * compressor's 40 because a filter holds the source, the result and the
 * preview at once.
 */
export const MAX_PIXELS = 30_000_000;

/** The preview is filtered at this long edge, never at full size. */
export const PREVIEW_EDGE = 960;

/** The thumbnails in the look grid are filtered at this long edge. */
export const THUMBNAIL_EDGE = 160;

export const IMAGE_FILE_LIMITS = {
    allowedTypes: DECODABLE_IMAGE_TYPES,
    maxBytes: MAX_IMAGE_BYTES,
} as const satisfies { allowedTypes: readonly DecodableImageType[]; maxBytes: number };

export const IMAGE_ACCEPT_ATTRIBUTE = DECODABLE_IMAGE_TYPES.join(",");

/** Luma at or above this is white under Black & white threshold. */
export const THRESHOLD_CUTOFF = 128;

/** Levels per channel under Posterize. */
export const POSTERIZE_LEVELS = 4;

/**
 * Fixed rather than random: the same picture under the same look must give the
 * same bytes, so the preview, the export and a test all agree.
 */
export const GRAIN_SEED = 0x9e3779b9;

export const DEFAULT_OPTIONS: FilterOptions = {
    filter: "none",
    strength: DEFAULT_STRENGTH,
    shadowColor: DEFAULT_SHADOW_COLOR,
    highlightColor: DEFAULT_HIGHLIGHT_COLOR,
    tintColor: DEFAULT_TINT_COLOR,
    format: "png",
    quality: DEFAULT_QUALITY,
};
