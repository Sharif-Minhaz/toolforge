import type { MorseDirection, MorsePlaybackSettings } from "../types";

/**
 * Ceiling on one conversion. A pass is linear and Morse is five to eight
 * characters a letter, so two hundred thousand characters in is already a
 * megabyte out — far more than anyone keys by hand.
 */
export const MAX_MORSE_INPUT_LENGTH = 200_000;

/** Longest `?text=` value accepted from a shared link. */
export const MAX_SHARED_TEXT_LENGTH = 2048;

/** How many distinct untranslatable things are listed before the rest are only counted. */
export const MAX_SKIPPED_LISTED = 12;

export const DEFAULT_MORSE_DIRECTION: MorseDirection = "to-morse";

/** What a code group that matches no character decodes to: a visible gap, never a guess. */
export const UNKNOWN_CHARACTER = "�";

/** Between two words in the output, and the form most Morse tools accept back. */
export const WORD_SEPARATOR = " / ";

/** The two sample sentences. Data rather than copy: Morse is the same in either locale. */
export const MORSE_SAMPLE = {
    text: "Hello ToolForge",
    morse: ".... . .-.. .-.. --- / - --- --- .-.. ..-. --- .-. --. .",
} as const;

/**
 * Character speed, words per minute. Five is a first lesson; sixty is past what
 * most operators copy by ear.
 */
export const MORSE_WPM_RANGE = { min: 5, max: 60 } as const;

/** Tone pitch, hertz. Operators mostly listen between 500 and 800. */
export const MORSE_FREQUENCY_RANGE = { min: 200, max: 1500, step: 10 } as const;

export const MORSE_VOLUME_RANGE = { min: 0, max: 100 } as const;

export const DEFAULT_MORSE_PLAYBACK: MorsePlaybackSettings = {
    wpm: 20,
    effectiveWpm: 20,
    frequency: 600,
    volume: 80,
};

/**
 * Rise and fall of every tone. A tone switched on in one sample clicks — the
 * square edge is a burst of every frequency at once — so each one fades in and
 * out over a few milliseconds, as a real transmitter's keying does.
 */
export const MORSE_RAMP_MS = 5;

/**
 * Sample rate of a saved WAV. A sine of at most 1500 Hz needs no more than
 * this, and a lower rate keeps a ten-minute file near nineteen megabytes.
 */
export const MORSE_AUDIO_SAMPLE_RATE = 16_000;

/** Longest audio the page will render to a file, in milliseconds. */
export const MAX_MORSE_AUDIO_MS = 10 * 60 * 1000;

/**
 * Most entries one `navigator.vibrate` call is given. Chromium ignores a
 * pattern longer than 99, so a long message is vibrated in slices.
 */
export const MAX_VIBRATION_ENTRIES = 98;
