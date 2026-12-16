export const SIGNATURE_MODES = ["type", "draw"] as const;

export type SignatureMode = (typeof SIGNATURE_MODES)[number];

/** The letters a name is written in, as far as choosing a typeface goes. */
export type NameScript = "latin" | "bengali" | "other";

/** Faces with Latin letters, the most like a real signature first. */
export const LATIN_FONTS = [
    "mr-dafoe",
    "great-vibes",
    "herr-von",
    "mrs-saint-delafield",
    "mr-de-haviland",
    "homemade-apple",
    "sacramento",
    "caveat",
    "allura",
    "alex-brush",
    "pinyon-script",
    "wind-song",
    "monsieur-la-doulaise",
    "ms-madi",
    "whisper",
    "luxurious-script",
    "hurricane",
    "qwigley",
    "vujahday-script",
    "nothing-you-could-do",
    "la-belle-aurore",
    "cedarville-cursive",
    "reenie-beanie",
    "zeyada",
    "dawning-of-a-new-day",
    "kristi",
    "square-peg",
    "the-nautigal",
    "parisienne",
    "arizonia",
    "ephesis",
    "miss-fajardose",
    "ruthie",
    "italianno",
    "corinthia",
    "mea-culpa",
    "imperial-script",
    "monte-carlo",
    "gwendolyn",
    "dancing-script",
    "satisfy",
    "yellowtail",
    "damion",
    "mrs-sheppards",
    "meddon",
    "marck-script",
    "qwitcher-grypen",
    "passions-conflict",
    "fuggles",
    "waterfall",
    "island-moments",
    "kolker-brush",
    "send-flowers",
    "meow-script",
    "allison",
    "rouge-script",
    "tangerine",
    "bilbo-swash-caps",
    "inspiration",
    "aguafina-script",
] as const;

/** Faces with Bangla letters. Open-licence ones that look written by hand are few. */
export const BENGALI_FONTS = ["galada", "atma", "tiro-bangla", "alkatra", "baloo-da-2"] as const;

export const SIGNATURE_FONTS = [...LATIN_FONTS, ...BENGALI_FONTS] as const;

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
