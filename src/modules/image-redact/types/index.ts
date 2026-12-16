import type { RasterFormat } from "@/modules/tools/types";
import { REDACT_KINDS } from "@/modules/tools/types/regions";

/** What the pointer does on the picture: pick and move an area, or draw one of a kind. */
export const REDACT_TOOLS = ["select", ...REDACT_KINDS] as const;

export type RedactTool = (typeof REDACT_TOOLS)[number];

/** The formats the picture is written in. AVIF is left out: it is slow, and this is a quick edit. */
export const REDACT_FORMATS = ["png", "jpeg", "webp"] as const satisfies readonly RasterFormat[];

export type RedactFormat = (typeof REDACT_FORMATS)[number];

export type RedactOptions = {
    readonly format: RedactFormat;
    /** 10–100. Ignored by PNG. */
    readonly quality: number;
};

export type RedactFailureReason =
    | "empty_file"
    | "unsupported_type"
    | "too_large"
    | "too_many_pixels"
    | "undecodable"
    | "encode_failed";
