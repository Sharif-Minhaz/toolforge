import type { TextStats } from "@/modules/tools/types";

/** Which way the text is going, named for the destination like the other two-way converters. */
export const MORSE_DIRECTIONS = ["to-morse", "to-text"] as const;

export type MorseDirection = (typeof MORSE_DIRECTIONS)[number];

export type MorseFailureReason = "too_long";

export type MorseFailure = {
    readonly ok: false;
    readonly reason: MorseFailureReason;
};

/**
 * What the converter noticed that the reader should hear about. Neither refuses:
 * the text is still converted, because a reader who pasted the wrong thing wants
 * to be told, not to be left with an empty box.
 */
export type MorseNotice =
    /** Going to text, but the input is not made of dots, dashes and spaces. */
    | "not_morse"
    /** Going to Morse, but the input is already nothing but dots, dashes and spaces. */
    | "looks_like_morse";

export type MorseSuccess = {
    readonly ok: true;
    readonly text: string;
    readonly stats: TextStats;
    readonly notice: MorseNotice | null;
    /**
     * Distinct things the converter could not translate, in order of first
     * appearance: characters Morse has no code for when encoding, code groups
     * that match no character when decoding. Capped, so a pasted novel does not
     * produce a list of thousands.
     */
    readonly skipped: readonly string[];
    /** How many were skipped in all, including repeats and the ones past the cap. */
    readonly skippedCount: number;
};

export type MorseResult = MorseSuccess | MorseFailure;

export type MorseExportRequest = {
    readonly content: string;
    readonly direction: MorseDirection;
    /** Injected so exported filenames are deterministic in tests. */
    readonly generatedAt: Date;
};

/**
 * How the code is sounded. Speeds are words per minute on the PARIS standard
 * (fifty dit units a word); `effectiveWpm` is the Farnsworth speed — the letters
 * keep `wpm`, and only the gaps between them stretch.
 */
export type MorsePlaybackSettings = {
    readonly wpm: number;
    readonly effectiveWpm: number;
    /** Tone pitch in hertz. */
    readonly frequency: number;
    /** 0 to 100. */
    readonly volume: number;
};

/** The three ways a gap can fall between two signals, each with its own length. */
export type MorseUnits = {
    readonly ditMs: number;
    readonly dahMs: number;
    /** Between the dits and dahs inside one letter. */
    readonly elementGapMs: number;
    readonly letterGapMs: number;
    readonly wordGapMs: number;
};

/** One sounded dit or dah. */
export type MorseTone = {
    readonly startMs: number;
    readonly durationMs: number;
    /** Index into `MorseTimeline.letters`. */
    readonly letter: number;
};

/** One code group, and the character it reads as — `null` when it matches none. */
export type MorseTimelineLetter = {
    readonly pattern: string;
    readonly character: string | null;
    readonly startMs: number;
};

export type MorseTimeline = {
    readonly tones: readonly MorseTone[];
    readonly letters: readonly MorseTimelineLetter[];
    /** From the first tone's start to the last tone's end. */
    readonly totalMs: number;
    readonly units: MorseUnits;
};

export type MorseAudioFailureReason = "empty" | "too_long";

export type MorseAudioResult =
    | { readonly ok: true; readonly bytes: Uint8Array; readonly durationMs: number }
    | { readonly ok: false; readonly reason: MorseAudioFailureReason };
