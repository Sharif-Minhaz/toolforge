/** How a colour is written out. A literal union so `formats.<id>` message keys stay checkable. */
export const PALETTE_FORMATS = ["hex", "rgb", "hsl"] as const;

export type PaletteFormat = (typeof PALETTE_FORMATS)[number];

export type ExtractorOptions = {
    /** How many colours to ask for. Fewer come back when the picture has fewer. */
    readonly count: number;
    readonly format: PaletteFormat;
};

/** One palette entry: the true average of the pixels it stands for. */
export type ExtractedColor = {
    readonly r: number;
    readonly g: number;
    readonly b: number;
    /** 0–1: the share of the picture's opaque pixels this colour covers. */
    readonly share: number;
};

/**
 * What is kept of a picture once it has been looked at: a count and a running
 * sum per quantised colour, so a bin remembers its real average rather than its
 * centre. Built once when a picture is chosen; every change to the colour count
 * is then arithmetic over at most 32,768 bins.
 */
export type ColorHistogram = {
    readonly counts: Uint32Array;
    readonly sumR: Uint32Array;
    readonly sumG: Uint32Array;
    readonly sumB: Uint32Array;
    /** Opaque pixels sampled. */
    readonly total: number;
};

export type ExtractorFailureReason =
    | "empty_file"
    | "unsupported_type"
    | "too_large"
    | "too_many_pixels"
    | "undecodable"
    | "no_opaque_pixels";
