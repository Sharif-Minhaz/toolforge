import type { PixelSize, RasterFormat } from "@/modules/tools/types";

/** One tool, three arrangements. A literal union so `modes.<id>` message keys stay checkable. */
export const COMBINE_MODES = ["side-by-side", "stacked", "contact-sheet"] as const;

export type CombineMode = (typeof COMBINE_MODES)[number];

/** Where a shorter picture sits against the longest one. Start is top (side by side) or left (stacked). */
export const ALIGNMENTS = ["start", "center", "end"] as const;

export type Alignment = (typeof ALIGNMENTS)[number];

/** The formats the sheet is written in. AVIF is left out: it is slow, and a combined image is large. */
export const COMBINE_FORMATS = ["png", "jpeg", "webp"] as const satisfies readonly RasterFormat[];

export type CombineFormat = (typeof COMBINE_FORMATS)[number];

export type CombineOptions = {
    readonly mode: CombineMode;
    /** Side by side and stacked: scale every picture to the largest one's height (or width). */
    readonly matchSize: boolean;
    readonly align: Alignment;
    /** Side by side and stacked: pixels between pictures. */
    readonly gap: number;
    /** Contact sheet: the edge of each square cell. */
    readonly cellSize: number;
    /** Contact sheet: pixels between cells and around the sheet. */
    readonly spacing: number;
    readonly columns: number;
    readonly showNames: boolean;
    readonly title: string;
    readonly transparent: boolean;
    /** `#rrggbb`. */
    readonly background: string;
    readonly format: CombineFormat;
    /** 10–100. Ignored by PNG. */
    readonly quality: number;
};

/** A rectangle on the finished image, in its own pixels. */
export type Rect = {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
};

/** Where one picture goes. `index` is its position in the reader's list. */
export type Placement = Rect & { readonly index: number };

export type CaptionPlacement = Rect & { readonly index: number };

export type LayoutPlan = {
    readonly canvas: PixelSize;
    readonly placements: readonly Placement[];
    /** Contact sheet only: one band under each cell, when names are shown. */
    readonly captions: readonly CaptionPlacement[];
    readonly captionFontSize: number;
    /** Contact sheet only: the band across the top, when there is a title. */
    readonly title: Rect | null;
    readonly titleFontSize: number;
};

export type PlanFailureReason = "no_images" | "output_too_large";

export type PlanResult =
    | { readonly ok: true; readonly plan: LayoutPlan }
    | { readonly ok: false; readonly reason: PlanFailureReason };

export type CombineFailureReason =
    | "empty_file"
    | "unsupported_type"
    | "too_large"
    | "too_many_pixels"
    | "too_many_files"
    | "undecodable"
    | "output_too_large"
    | "encode_failed"
    | "no_images";
