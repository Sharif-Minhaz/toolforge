import type { RasterFormat } from "@/modules/tools/types";

/** The formats the tiles are written in. AVIF is left out: a hundred AVIF encodes would be a long wait. */
export const SPLIT_FORMATS = ["png", "jpeg", "webp"] as const satisfies readonly RasterFormat[];

export type SplitFormat = (typeof SPLIT_FORMATS)[number];

export type SplitOptions = {
    readonly columns: number;
    readonly rows: number;
    readonly format: SplitFormat;
    /** 10–100. Ignored by PNG. */
    readonly quality: number;
};

/** One cell of the grid, in the source picture's own pixels. */
export type Tile = {
    /** 1-based, row by row from the top left. */
    readonly index: number;
    readonly row: number;
    readonly column: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
};

/** The part of `ImageData` the cutter reads; a plain shape so tests need no canvas. */
export type PixelGrid = {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;
};

export type SplitFailureReason =
    | "empty_file"
    | "unsupported_type"
    | "too_large"
    | "too_many_pixels"
    | "undecodable"
    | "encode_failed"
    | "archive_failed";
