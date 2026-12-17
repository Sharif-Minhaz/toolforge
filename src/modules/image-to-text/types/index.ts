import type { ImageFileRejection } from "@/modules/tools/domain/image-file";
import type { OcrEngineFailureReason } from "@/modules/tools/types/ocr";

/** One box per picture, or every picture's text in one box. */
export const RESULT_LAYOUTS = ["separate", "combined"] as const;

export type ResultLayout = (typeof RESULT_LAYOUTS)[number];

export type OcrFailureReason =
    | ImageFileRejection
    /** The browser could not decode the file into pixels. */
    | "undecodable"
    | OcrEngineFailureReason;

export type OcrFailure = {
    readonly ok: false;
    readonly reason: OcrFailureReason;
    /** The engine's own message, for the log only — never rendered. */
    readonly detail?: string;
};

/** Why a picture was turned away before reading: the file, or one too many. */
export type ImageRejectionReason = ImageFileRejection | "too_many";

export type OcrResult = { readonly ok: true; readonly text: string } | OcrFailure;
