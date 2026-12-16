import type { MarkSize, SceneStyle, ScreenshotOutput } from "../types";

export const MAX_MARKS = 100;
export const MAX_LABEL_LENGTH = 120;
export const MAX_ADDRESS_LENGTH = 80;

export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;

/** Wider or taller than this and some browsers hand back a blank canvas. */
export const MAX_SCENE_EDGE = 16_000;

/** Pixels in the finished file. Past it a tab runs out of memory instead of saving. */
export const MAX_SCENE_PIXELS = 80_000_000;

/** A pen line closer together than this, in stroke widths, is hand shake. */
export const PEN_SPACING = 0.5;

/*
 * Marks are paint on the reader's picture, not surfaces the theme colours, so
 * these are raw: bright enough to stand out on a light or a dark screenshot.
 */
export const MARK_COLORS = [
    "#ef4444",
    "#f59e0b",
    "#22c55e",
    "#3b82f6",
    "#111827",
    "#ffffff",
] as const;

export const DEFAULT_MARK_COLOR: string = MARK_COLORS[0];

export const SIZE_FACTOR: Record<MarkSize, number> = { small: 0.6, medium: 1, large: 1.7 };

export const DEFAULT_SCENE: SceneStyle = {
    backdrop: "none",
    backdropColor: "#e2e8f0",
    padding: 40,
    radius: 30,
    shadow: 50,
    frame: "none",
    darkFrame: false,
    address: "",
    aspect: "auto",
};

export const DEFAULT_OUTPUT: ScreenshotOutput = { format: "png", quality: 92, scale: "1" };
