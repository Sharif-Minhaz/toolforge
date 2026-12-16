import { DECODABLE_IMAGE_TYPES, type DecodableImageType } from "../types";

/**
 * Limits for a tool that edits one picture at a time, and the names of what can
 * go wrong on the way in. The filter and redaction tools predate this file and
 * keep their own copies; a new tool starts here.
 */

/** Per file. Everything is decoded in the tab, so the ceiling is memory. */
export const MAX_PICTURE_BYTES = 25 * 1024 * 1024;

/** Checked after decoding: a small PNG can hold a hundred megapixels. */
export const MAX_PICTURE_PIXELS = 40_000_000;

/** The on-screen copy's longest edge. A download always works on the full-size picture. */
export const PICTURE_PREVIEW_EDGE = 1200;

export const PICTURE_LIMITS = {
    allowedTypes: DECODABLE_IMAGE_TYPES,
    maxBytes: MAX_PICTURE_BYTES,
} as const satisfies { allowedTypes: readonly DecodableImageType[]; maxBytes: number };

export const PICTURE_ACCEPT_ATTRIBUTE = DECODABLE_IMAGE_TYPES.join(",");

export type PictureFailureReason =
    "empty_file" | "unsupported_type" | "too_large" | "too_many_pixels" | "undecodable";
