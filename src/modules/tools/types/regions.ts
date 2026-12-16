/**
 * Areas drawn on a picture, shared by the tools that let a reader draw one:
 * Blur & Redact and the Screenshot Editor.
 */

/** The three things an area can do to the pixels under it. */
export const REDACT_KINDS = ["blur", "pixelate", "box"] as const;

export type RedactKind = (typeof REDACT_KINDS)[number];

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

/** The part of `ImageData` the pixel tools read; a plain shape so tests need no canvas. */
export type PixelGrid = {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;
};
