import type { NameScript, SignatureFont, SignatureStyle } from "../types";

/** A long full name fits; a paragraph is not a signature. */
export const MAX_NAME_LENGTH = 40;

export const MIN_SLANT = -15;
export const MAX_SLANT = 25;
export const MAX_BOLDNESS = 10;

/** Which letters each typeface was drawn for. A name is only offered faces that have its letters. */
export const FONT_SCRIPT: Record<SignatureFont, Exclude<NameScript, "other">> = {
    "mr-dafoe": "latin",
    "great-vibes": "latin",
    "herr-von": "latin",
    sacramento: "latin",
    "homemade-apple": "latin",
    caveat: "latin",
    galada: "bengali",
    atma: "bengali",
    "tiro-bangla": "bengali",
};

export const DEFAULT_STYLE: SignatureStyle = {
    font: "mr-dafoe",
    flourish: "underline",
    slant: 0,
    boldness: 0,
};

/*
 * Ink is the reader's output, not a surface the theme paints, so these are raw
 * colours: the two pens people sign with, and white for a dark page.
 */
export const INKS = ["#111827", "#1e3a8a", "#ffffff"] as const;

export const DEFAULT_INK: string = INKS[0];

/** The letters' size at 1×, in pixels. */
export const TYPE_SIZE = 96;

/** The drawing pad's own grid, whatever size it is on screen. Also its size at 1×. */
export const PAD = { width: 800, height: 320 } as const;

/** Pen thickness on the pad's grid. */
export const MIN_PEN = 2;
export const MAX_PEN = 10;
export const DEFAULT_PEN = 4;

export const MAX_STROKES = 200;

/** Clear space left around the ink, as a share of the letters' size. */
export const MARGIN = 0.08;

/** Below this alpha a pixel is the fringe of a smoothed edge, not ink worth framing. */
export const INK_THRESHOLD = 8;

/** The scale the outline is traced at. Higher follows the curves closer and writes more points. */
export const TRACE_SCALE = 4;

/** Wider than this and some browsers hand back a blank canvas. */
export const MAX_CANVAS_EDGE = 12_000;
