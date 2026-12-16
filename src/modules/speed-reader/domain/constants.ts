import type { ReaderSettings, ReaderSize } from "../types";

export const MIN_WPM = 100;
export const MAX_WPM = 1000;
export const WPM_STEP = 25;

/** About 90 minutes at 300 WPM in English. Past it the box says so and Play is off. */
export const MAX_TEXT_LENGTH = 200_000;

export const MAX_FILE_BYTES = 1024 * 1024;

export const TEXT_FILE_EXTENSIONS = ["txt", "text", "md", "markdown"] as const;

export const FILE_ACCEPT_ATTRIBUTE = ".txt,.text,.md,.markdown,text/plain,text/markdown";

/**
 * A run longer than this with no space in it — a URL, a hash — is shown in
 * pieces, because at one size it would not fit on a phone.
 */
export const MAX_WORD_CLUSTERS = 24;

export const DEFAULT_SETTINGS: ReaderSettings = {
    wpm: 300,
    words: "1",
    size: "medium",
    warmUp: "0",
    smartPauses: true,
};

/** The font size each setting starts from; `fitFontSize` shrinks it for a long word. */
export const SIZE_REM: Record<ReaderSize, number> = { small: 2, medium: 3, large: 4.25 };

/** Where the focus letter sits across the stage. Left of centre: more of a word follows it. */
export const FOCUS_POSITION = 0.38;

/** A warm-up starts at this share of the chosen speed. */
export const WARM_UP_START = 0.6;

/** How many words of a very long sentence are drawn either side of the current one. */
export const CONTEXT_WORDS = 14;
