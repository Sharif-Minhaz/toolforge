import { DECODABLE_IMAGE_TYPES, type DecodableImageType } from "@/modules/tools/types";
import type { CombineOptions } from "../types";

export const MAX_FILES = 24;

/** Per file. Each is decoded alone, at the moment it is drawn, so this is a single picture's memory. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/** Per picture, checked after decoding. */
export const MAX_PIXELS = 40_000_000;

/**
 * The finished image: a canvas this large is where browsers start refusing, and
 * the sheet holds the pixels twice while it is encoded.
 */
export const MAX_OUTPUT_EDGE = 16_384;
export const MAX_OUTPUT_PIXELS = 100_000_000;

export const MIN_GAP = 0;
export const MAX_GAP = 200;

export const MIN_CELL = 120;
export const MAX_CELL = 800;
export const MIN_SPACING = 0;
export const MAX_SPACING = 120;

export const MIN_COLUMNS = 1;
export const MAX_COLUMNS = 8;

export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;
export const DEFAULT_QUALITY = 92;

/** A title is a short label, not a document. */
export const MAX_TITLE_LENGTH = 80;

export const IMAGE_FILE_LIMITS = {
    allowedTypes: DECODABLE_IMAGE_TYPES,
    maxBytes: MAX_IMAGE_BYTES,
} as const satisfies { allowedTypes: readonly DecodableImageType[]; maxBytes: number };

export const IMAGE_ACCEPT_ATTRIBUTE = DECODABLE_IMAGE_TYPES.join(",");

/**
 * Raw hex literals, deliberately: these are the reader's output pixels, not
 * surfaces the theme paints. A warm off-white behind a contact sheet is the
 * classic, and white is what a transparent picture lands on when JPEG has no
 * alpha to keep it.
 */
export const DEFAULT_BACKGROUND = "#ffffff";
export const DEFAULT_SHEET_BACKGROUND = "#f4f0e8";
export const FLATTEN_MATTE = { r: 255, g: 255, b: 255 } as const;

export const DEFAULT_OPTIONS: CombineOptions = {
    mode: "side-by-side",
    matchSize: true,
    align: "center",
    gap: 9,
    cellSize: 360,
    spacing: 24,
    columns: 4,
    showNames: true,
    title: "",
    transparent: false,
    background: DEFAULT_BACKGROUND,
    format: "png",
    quality: DEFAULT_QUALITY,
};
