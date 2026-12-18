import type { OcrEngineFailureReason } from "@/modules/tools/types/ocr";
import type { Rect } from "@/modules/tools/types/regions";
import type { VisionFailureReason } from "@/modules/tools/types/vision";

export const PAPERS = ["ruled", "plain", "grid"] as const;

export type Paper = (typeof PAPERS)[number];

export const PAGE_FORMATS = ["a4", "letter"] as const;

export type PageFormat = (typeof PAGE_FORMATS)[number];

/** The two languages a page can be written in, as the recogniser names them. */
export const WRITING_LANGUAGES = ["eng", "ben"] as const;

export type WritingLanguage = (typeof WRITING_LANGUAGES)[number];

/** `photo` is the colour measured from the reader's own ink. */
export const INK_CHOICES = ["photo", "blue", "black", "red"] as const;

export type InkChoice = (typeof INK_CHOICES)[number];

/** Who writes the letters the photo does not have. */
export const LATIN_HANDS = ["caveat", "kalam", "patrick-hand", "reenie-beanie"] as const;

export type LatinHand = (typeof LATIN_HANDS)[number];

export const BANGLA_HANDS = ["atma", "galada", "alkatra"] as const;

export type BanglaHand = (typeof BANGLA_HANDS)[number];

export const CHART_KINDS = ["pie", "doughnut", "bar", "line", "area", "scatter"] as const;

export type ChartKind = (typeof CHART_KINDS)[number];

export type WritingOptions = {
    readonly format: PageFormat;
    readonly paper: Paper;
    readonly ink: InkChoice;
    readonly latinHand: LatinHand;
    readonly banglaHand: BanglaHand;
    /** Height of an "x", in page units. */
    readonly letterSize: number;
    /** 0–100. How much one copy of a letter differs from the next. */
    readonly variation: number;
    readonly scan: boolean;
    /** 0–100. */
    readonly scanStrength: number;
};

export type Rgb = readonly [number, number, number];

export type Point = { readonly x: number; readonly y: number };

/** An 8-bit coverage grid: 0 is bare paper, 255 is solid ink. */
export type InkGrid = {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;
};

/** A connected patch of ink. `id` is what `CleanPage.labels` holds, from 1. */
export type InkPatch = {
    readonly id: number;
    readonly rect: Rect;
    readonly area: number;
};

/** A photo after the paper, the shadows and the ruled lines are gone. */
export type CleanPage = InkGrid & {
    /** Per pixel, the patch it belongs to, or 0. */
    readonly labels: Int32Array;
    readonly patches: readonly InkPatch[];
    /** Typical pen width, in pixels. */
    readonly stroke: number;
    readonly ink: Rgb;
};

/** One piece of writing that is probably one letter. */
export type Segment = {
    readonly rect: Rect;
    readonly patches: readonly number[];
    readonly line: number;
    readonly wordStart: boolean;
};

/** A segment with the letter it stands for. `label` is empty when nobody knows yet. */
export type Letter = Segment & {
    readonly label: string;
    /** Whether the page may be written with it. */
    readonly use: boolean;
    /**
     * The line this letter sits on and how tall an "x" is there, in pixels, when
     * the reader of the photo knows them better than its line's average.
     */
    readonly guide?: { readonly baseline: number; readonly xHeight: number };
};

export type CleanFailureReason = "no_ink" | "too_dark";

export type CleanResult =
    | { readonly ok: true; readonly page: CleanPage }
    | { readonly ok: false; readonly reason: CleanFailureReason };

/** Why the AI reader refused or could not answer. */
export type AiReadFailureReason =
    | Exclude<VisionFailureReason, "too_large">
    /** The model answered, with no words in its answer. */
    | "no_words"
    | "challenge_missing"
    | "challenge_failed"
    | "challenge_unavailable"
    | "quota_unavailable"
    | "rate_limited"
    | "site_limited";

export type AiReadResult =
    | { readonly ok: true; readonly text: string }
    | { readonly ok: false; readonly reason: AiReadFailureReason };

export type ReadFailureReason =
    | AiReadFailureReason
    | CleanFailureReason
    | OcrEngineFailureReason
    | "no_letters"
    /** The recogniser read something, but too unsure of it to be worth showing. */
    | "unreadable"
    /** The tool itself failed while reading: a defect, never the photo's fault. */
    | "reader_failed";

/**
 * A letter ready to be written, at one fixed size so every source mixes.
 * `ascent` is how many rows sit above the line it is written on.
 */
export type GlyphSample = InkGrid & { readonly ascent: number };

export type TableBlock = {
    readonly kind: "table";
    /** Rectangular: short rows are padded. */
    readonly rows: readonly (readonly string[])[];
    readonly hasHeader: boolean;
};

export type ChartPoint = { readonly label: string; readonly value: number };

export type ChartBlock = {
    readonly kind: "chart";
    readonly chart: ChartKind;
    readonly title: string;
    readonly points: readonly ChartPoint[];
    /** Whether the chart is in Bangla, so the numbers drawn on it are too. */
    readonly banglaDigits: boolean;
};

export type DocumentBlock =
    | { readonly kind: "text"; readonly text: string }
    | { readonly kind: "heading"; readonly text: string }
    | { readonly kind: "bullet"; readonly text: string }
    | { readonly kind: "blank" }
    | TableBlock
    | ChartBlock;

export type DocumentProblemReason =
    | "chart_unclosed"
    | "chart_empty"
    | "chart_bad_row"
    | "chart_bad_number"
    | "chart_negative"
    | "chart_nothing_to_share"
    | "chart_too_many"
    | "table_too_wide";

export type DocumentProblem = {
    readonly reason: DocumentProblemReason;
    /** 1-based line of the text box. */
    readonly line: number;
};

/** One letter, placed. Lengths are page units, angles radians. */
export type Stamp = {
    readonly sample: GlyphSample;
    /** Left edge of the letter. */
    readonly x: number;
    readonly baseline: number;
    /** Height of an "x" for this copy. */
    readonly size: number;
    readonly stretch: number;
    readonly rotation: number;
    readonly slant: number;
    readonly bend: number;
    readonly bendPhase: number;
    /** −1 to 1. Positive presses harder. */
    readonly weight: number;
};

export type Stroke = {
    readonly points: readonly Point[];
    readonly width: number;
    /** 0–1, how dark the pen is. */
    readonly strength: number;
};

export type PageInk = {
    readonly stamps: readonly Stamp[];
    readonly strokes: readonly Stroke[];
};

export type PageGeometry = {
    readonly width: number;
    readonly height: number;
    readonly left: number;
    readonly right: number;
    /** Where the first rule is, and the distance between rules. */
    readonly top: number;
    readonly pitch: number;
    /** Lines of writing a page holds. */
    readonly lines: number;
};
