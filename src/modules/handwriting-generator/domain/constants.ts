import type { BanglaHand, InkChoice, LatinHand, PageFormat, Rgb, WritingOptions } from "../types";

/** Photos read for one handwriting. Each keeps a working copy of about 12 MB in the tab. */
export const MAX_PHOTOS = 5;

/** A photo's longest edge while it is read. A letter is still 30–60 pixels tall at this size. */
export const WORK_EDGE = 2000;

/** A picture sent through a chat app can be this much smaller than `WORK_EDGE`. */
export const MAX_ENLARGE = 4;

/**
 * Below this, out of 100, what the recogniser read is mostly invented. Clear
 * handwriting scores 80 and more; a real Bangla letter on ruled paper scored 23.
 */
export const MIN_CONFIDENCE = 60;

/**
 * How tall letters are when the on-device recogniser sees them. Over six hands
 * it made the fewest mistakes near this size; a photo's own is about double.
 */
export const RECOGNISER_LETTER_HEIGHT = 22;

/** Longest edge of the writing sent to the AI reader, which looks at well under this. */
export const AI_PICTURE_EDGE = 1536;

export const AI_PICTURE_QUALITY = 0.86;

/** Under the worker's own ceiling of about 1.5 MB, so the refusal is ours and named. */
export const MAX_AI_PICTURE_BYTES = 1_400_000;

export const AI_PICTURE_TYPES = ["image/jpeg"] as const;

export const AI_IMAGE_FIELD = "image";
export const AI_TOKEN_FIELD = "token";
export const AI_LANGUAGE_FIELD = "language";
export const AI_TURNSTILE_ACTION = "handwriting-read";

/** A full transcript in Bangla, which takes the most tokens, and the JSON around it. */
export const AI_MAX_TOKENS = 4_000;

export const AI_TIMEOUT_MS = 90_000;

/**
 * Readings in a day, per visitor and for the whole site.
 *
 * One picture and a page of text cost about what Image to 3D's do, 20 to 45
 * neurons, out of the 10,000 a day one Cloudflare account has for every tool on
 * it. Eighty keeps this tool near a third of that at its worst.
 */
export const AI_READS_PER_ADDRESS = 12;
export const AI_READS_PER_DEPLOYMENT = 80;
export const AI_READ_WINDOW_MS = 24 * 60 * 60 * 1_000;

/** Coverage at or above this, out of 255, counts as ink when shapes are traced. */
export const INK_LEVEL = 110;

/** Pieces of writing handled in one photo. A dense A4 page holds about this many letters. */
export const MAX_SEGMENTS = 1500;

export const MAX_TRANSCRIPT_LENGTH = 2000;

export const MAX_TEXT_LENGTH = 12_000;

export const MAX_PAGES = 20;

/** Page units are pixels at 150 dpi. */
export const PAGE_DPI = 150;

export const PAGE_SIZES: Record<PageFormat, { readonly width: number; readonly height: number }> = {
    a4: { width: 1240, height: 1754 },
    letter: { width: 1275, height: 1650 },
};

export const PREVIEW_SCALE = 1;

/** 225 dpi: prints clean, and a page is under five megapixels, which a phone can hold. */
export const EXPORT_SCALE = 1.5;

/** Every letter is stored with an "x" this tall, whether it came from a photo or a font. */
export const SAMPLE_X_HEIGHT = 32;

/**
 * How tall a Bangla letter is from the headline to the line it sits on, in
 * x-heights. Bangla has no small and capital letters, so this is what makes the
 * two scripts look the same size beside each other.
 */
export const BANGLA_BODY = 1.4;

export const MIN_LETTER_SIZE = 12;
export const MAX_LETTER_SIZE = 26;

/** Line distance as a multiple of the letter size. 17 gives 8 mm, a school notebook. */
export const PITCH_RATIO = 2.8;

export const DEFAULT_OPTIONS: WritingOptions = {
    format: "a4",
    paper: "ruled",
    ink: "photo",
    latinHand: "caveat",
    banglaHand: "atma",
    letterSize: 17,
    variation: 45,
    scan: true,
    scanStrength: 50,
};

/*
 * Pens and paper, not themed surfaces: these are the pixels of a picture the
 * reader downloads.
 */
export const INK_COLORS: Record<Exclude<InkChoice, "photo">, Rgb> = {
    blue: [32, 58, 138],
    black: [34, 34, 38],
    red: [178, 34, 34],
};

/** Proper names, so data and not copy. */
export const HAND_NAMES: Record<LatinHand | BanglaHand, string> = {
    caveat: "Caveat",
    kalam: "Kalam",
    "patrick-hand": "Patrick Hand",
    "reenie-beanie": "Reenie Beanie",
    atma: "Atma",
    galada: "Galada",
    alkatra: "Alkatra",
};

export const MAX_TABLE_COLUMNS = 8;

export const MAX_SLICES = 8;

export const MAX_BARS = 12;

export const MAX_PLOT_POINTS = 40;

export const MAX_CHART_LABEL = 24;

/**
 * What to copy onto paper when there is no writing to hand yet. Every letter
 * appears, and the common ones several times, because each repeat is one more
 * version the page can be written with.
 */
export const PRACTICE_SHEETS = {
    english: [
        "The quick brown fox jumps over the lazy dog.",
        "Pack my box with five dozen liquor jugs.",
        "a e i o u n t s r l a e i o u n t s r l",
        "A B C D E F G H I J K L M",
        "N O P Q R S T U V W X Y Z",
        "0 1 2 3 4 5 6 7 8 9 , . ? ! ( ) - :",
    ].join("\n"),
    bangla: [
        "অ আ ই ঈ উ ঊ ঋ এ ঐ ও ঔ",
        "ক খ গ ঘ ঙ চ ছ জ ঝ ঞ",
        "ট ঠ ড ঢ ণ ত থ দ ধ ন",
        "প ফ ব ভ ম য র ল শ ষ",
        "স হ ড় ঢ় য় ৎ",
        "কা কি কী কু কে কো না নি নে রা রি রে",
        "বা বি বে তা তি তে লা লি লে মা মি মে",
        "০ ১ ২ ৩ ৪ ৫ ৬ ৭ ৮ ৯ । , ?",
    ].join("\n"),
} as const;
