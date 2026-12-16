/** One thing the reader is shown at a time: a word, with the punctuation that touches it. */
export type Word = {
    readonly text: string;
    /** Offsets into the source text, so a click in the text box finds its word. */
    readonly start: number;
    readonly end: number;
    /** Which sentence it belongs to, counted from 0. */
    readonly sentence: number;
    /** The last word before a blank line, or of the whole text. */
    readonly endsParagraph: boolean;
};

/** How many words are on screen at once. */
export const WORDS_AT_A_TIME = ["1", "2", "3"] as const;

export type WordsAtATime = (typeof WORDS_AT_A_TIME)[number];

export const READER_SIZES = ["small", "medium", "large"] as const;

export type ReaderSize = (typeof READER_SIZES)[number];

/** Seconds spent easing up to full speed. */
export const WARM_UPS = ["0", "20", "60"] as const;

export type WarmUp = (typeof WARM_UPS)[number];

export type ReaderSettings = {
    readonly wpm: number;
    readonly words: WordsAtATime;
    readonly size: ReaderSize;
    readonly warmUp: WarmUp;
    /** Longer on long words, commas and sentence ends; the average speed is unchanged. */
    readonly smartPauses: boolean;
};

/** Word indices, `end` exclusive. */
export type Frame = {
    readonly start: number;
    readonly end: number;
};

/** A frame's text cut around the letter the eye rests on. */
export type FocusSplit = {
    readonly before: string;
    /** Empty for a joining script, whose letters cannot be coloured apart. */
    readonly focus: string;
    readonly after: string;
};

export type ReaderFileFailureReason = "empty_file" | "unsupported_type" | "too_large" | "no_words";
