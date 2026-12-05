import { DECODABLE_IMAGE_TYPES, type DecodableImageType } from "@/modules/tools/types";
import type { SplitOptions } from "../types";

export const MIN_AXIS = 1;
/** Rows and columns each stop here: ten by ten is a hundred files, which is already a lot of ZIP. */
export const MAX_AXIS = 10;

export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;
export const DEFAULT_QUALITY = 92;

/** Per file. Everything is decoded in this tab, so the ceiling is memory. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/** Checked after decoding: a small PNG can hold a hundred megapixels. */
export const MAX_PIXELS = 40_000_000;

/** The preview is drawn at this long edge; the cut always reads the full-size pixels. */
export const PREVIEW_EDGE = 960;

export const IMAGE_FILE_LIMITS = {
    allowedTypes: DECODABLE_IMAGE_TYPES,
    maxBytes: MAX_IMAGE_BYTES,
} as const satisfies { allowedTypes: readonly DecodableImageType[]; maxBytes: number };

export const IMAGE_ACCEPT_ATTRIBUTE = DECODABLE_IMAGE_TYPES.join(",");

/** The grids people ask for by name: a three-panel carousel, a 2 × 2, the 3 × 3 profile grid. */
export const GRID_PRESETS = [
    { columns: 3, rows: 1 },
    { columns: 2, rows: 2 },
    { columns: 3, rows: 3 },
    { columns: 1, rows: 2 },
    { columns: 4, rows: 4 },
] as const;

export const DEFAULT_OPTIONS: SplitOptions = {
    columns: 3,
    rows: 1,
    format: "png",
    quality: DEFAULT_QUALITY,
};
