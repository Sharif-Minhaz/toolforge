export const SIGNATURE_MODES = ["type", "draw"] as const;

export type SignatureMode = (typeof SIGNATURE_MODES)[number];

/** The letters a name is written in, as far as choosing a typeface goes. */
export type NameScript = "latin" | "bengali" | "other";

export const SIGNATURE_FONTS = [
    "mr-dafoe",
    "great-vibes",
    "herr-von",
    "sacramento",
    "homemade-apple",
    "caveat",
    "galada",
    "atma",
    "tiro-bangla",
] as const;

export type SignatureFont = (typeof SIGNATURE_FONTS)[number];

export const FLOURISHES = ["none", "underline", "swoosh", "loop"] as const;

export type Flourish = (typeof FLOURISHES)[number];

export const EXPORT_SCALES = ["1", "2", "4"] as const;

export type ExportScale = (typeof EXPORT_SCALES)[number];

export type SignatureStyle = {
    readonly font: SignatureFont;
    readonly flourish: Flourish;
    /** Degrees; positive leans right. */
    readonly slant: number;
    /** 0–10, extra ink around each letter. */
    readonly boldness: number;
};

/** Where the pointer was, on the pad's own grid. `time` is in milliseconds. */
export type PenPoint = {
    readonly x: number;
    readonly y: number;
    readonly time: number;
    /** 0–1 from a pen that feels pressure, or `null` for a finger or a mouse. */
    readonly pressure: number | null;
};

/** A point on a line of changing thickness. */
export type RibbonPoint = {
    readonly x: number;
    readonly y: number;
    readonly width: number;
};

/** The letters' own box, in the units the signature is drawn at. `y` grows downwards. */
export type InkBox = {
    readonly left: number;
    readonly right: number;
    readonly baseline: number;
};
