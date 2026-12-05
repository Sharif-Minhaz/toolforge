import { DECODABLE_IMAGE_TYPES, type DecodableImageType } from "@/modules/tools/types";
import type { RedactKind, RedactOptions } from "../types";

/** An area smaller than this is a stray click, not a redaction. */
export const MIN_REGION_SIZE = 4;

/** How many areas one picture holds. Each is cheap; the cap keeps the list readable. */
export const MAX_REGIONS = 50;

export const MIN_BLUR = 2;
export const MAX_BLUR = 80;
export const MIN_BLOCK = 2;
export const MAX_BLOCK = 96;

/** How many steps of undo are kept. */
export const MAX_HISTORY = 100;

export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;
export const DEFAULT_QUALITY = 92;

/** Per file. Everything is decoded in this tab, so the ceiling is memory. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/** Checked after decoding: a small PNG can hold a hundred megapixels. */
export const MAX_PIXELS = 40_000_000;

/** The picture is drawn on screen at this long edge; export always works on the full-size pixels. */
export const PREVIEW_EDGE = 1200;

export const IMAGE_FILE_LIMITS = {
    allowedTypes: DECODABLE_IMAGE_TYPES,
    maxBytes: MAX_IMAGE_BYTES,
} as const satisfies { allowedTypes: readonly DecodableImageType[]; maxBytes: number };

export const IMAGE_ACCEPT_ATTRIBUTE = DECODABLE_IMAGE_TYPES.join(",");

/**
 * A raw hex literal, deliberately: a black box is the reader's output pixels,
 * not a surface the theme paints.
 */
export const DEFAULT_BOX_COLOR = "#111111";

/** Where each kind's slider starts, and the range it moves in. */
export const KIND_STRENGTH: Record<
    RedactKind,
    { readonly min: number; readonly max: number; readonly default: number }
> = {
    blur: { min: MIN_BLUR, max: MAX_BLUR, default: 24 },
    pixelate: { min: MIN_BLOCK, max: MAX_BLOCK, default: 16 },
    // A box has no strength; the entry exists so the table is total.
    box: { min: 0, max: 0, default: 0 },
};

export const DEFAULT_OPTIONS: RedactOptions = {
    format: "png",
    quality: DEFAULT_QUALITY,
};
