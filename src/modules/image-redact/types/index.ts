import type { RasterFormat } from "@/modules/tools/types";

/** The three things an area can do to the pixels under it. */
export const REDACT_KINDS = ["blur", "pixelate", "box"] as const;

export type RedactKind = (typeof REDACT_KINDS)[number];

/** What the pointer does on the picture: pick and move an area, or draw one of a kind. */
export const REDACT_TOOLS = ["select", ...REDACT_KINDS] as const;

export type RedactTool = (typeof REDACT_TOOLS)[number];

/** The formats the picture is written in. AVIF is left out: it is slow, and this is a quick edit. */
export const REDACT_FORMATS = ["png", "jpeg", "webp"] as const satisfies readonly RasterFormat[];

export type RedactFormat = (typeof REDACT_FORMATS)[number];

/** A rectangle in the picture's own pixels. */
export type Rect = {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
};

/** The four corners an area can be resized from. */
export const HANDLES = ["nw", "ne", "sw", "se"] as const;

export type Handle = (typeof HANDLES)[number];

/** One covered area. `strength` is a blur radius or a block size, in the picture's own pixels. */
export type Region = Rect & {
    readonly id: string;
    readonly kind: RedactKind;
    readonly strength: number;
    /** `#rrggbb`, used by a black box. */
    readonly color: string;
};

export type RedactOptions = {
    readonly format: RedactFormat;
    /** 10–100. Ignored by PNG. */
    readonly quality: number;
};

/** The part of `ImageData` the redactor reads; a plain shape so tests need no canvas. */
export type PixelGrid = {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;
};

export type RedactFailureReason =
    | "empty_file"
    | "unsupported_type"
    | "too_large"
    | "too_many_pixels"
    | "undecodable"
    | "encode_failed";
