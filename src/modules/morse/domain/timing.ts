import type {
    MorsePlaybackSettings,
    MorseTimeline,
    MorseTimelineLetter,
    MorseTone,
    MorseUnits,
} from "../types";
import { characterFor } from "./alphabet";
import {
    DEFAULT_MORSE_PLAYBACK,
    MORSE_FREQUENCY_RANGE,
    MORSE_VOLUME_RANGE,
    MORSE_WPM_RANGE,
} from "./constants";
import { normalizeGlyphs } from "./decode";

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function clampWhole(value: number, min: number, max: number, fallback: number): number {
    return Number.isFinite(value) ? clamp(Math.round(value), min, max) : fallback;
}

/**
 * Brings any settings inside their ranges. The Farnsworth speed can only slow
 * the gaps down, never speed them up past the letters, so it is held at or
 * under the character speed — a link that asks for more opens at the
 * character speed rather than at a timing that cannot exist.
 */
export function resolvePlaybackSettings(
    settings: Partial<MorsePlaybackSettings>,
): MorsePlaybackSettings {
    const wpm = clampWhole(
        settings.wpm ?? DEFAULT_MORSE_PLAYBACK.wpm,
        MORSE_WPM_RANGE.min,
        MORSE_WPM_RANGE.max,
        DEFAULT_MORSE_PLAYBACK.wpm,
    );
    const effectiveWpm = clampWhole(settings.effectiveWpm ?? wpm, MORSE_WPM_RANGE.min, wpm, wpm);

    return {
        wpm,
        effectiveWpm,
        frequency: clampWhole(
            settings.frequency ?? DEFAULT_MORSE_PLAYBACK.frequency,
            MORSE_FREQUENCY_RANGE.min,
            MORSE_FREQUENCY_RANGE.max,
            DEFAULT_MORSE_PLAYBACK.frequency,
        ),
        volume: clampWhole(
            settings.volume ?? DEFAULT_MORSE_PLAYBACK.volume,
            MORSE_VOLUME_RANGE.min,
            MORSE_VOLUME_RANGE.max,
            DEFAULT_MORSE_PLAYBACK.volume,
        ),
    };
}

/**
 * The lengths of a dit, a dah and the three gaps.
 *
 * A dit is `1200 / wpm` ms: the standard word PARIS is fifty units long, so
 * `wpm` words a minute is `50 × wpm` units in 60 000 ms. A dah is three units,
 * the gap inside a letter one, between letters three, between words seven.
 *
 * Farnsworth timing — letters sent at `wpm`, the message at `effectiveWpm` — is
 * the ARRL's formula: the time PARIS loses by slowing down,
 * `(60·c − 37.2·s) / (c·s)` seconds, is shared out over its four letter gaps and
 * one word gap in the ratio 3 : 7, nineteen parts in all.
 */
export function morseUnits(
    settings: Pick<MorsePlaybackSettings, "wpm" | "effectiveWpm">,
): MorseUnits {
    const ditMs = 1200 / settings.wpm;

    if (settings.effectiveWpm >= settings.wpm) {
        return {
            ditMs,
            dahMs: 3 * ditMs,
            elementGapMs: ditMs,
            letterGapMs: 3 * ditMs,
            wordGapMs: 7 * ditMs,
        };
    }

    const c = settings.wpm;
    const s = settings.effectiveWpm;
    const delayMs = ((60 * c - 37.2 * s) / (c * s)) * 1000;

    return {
        ditMs,
        dahMs: 3 * ditMs,
        elementGapMs: ditMs,
        letterGapMs: (3 * delayMs) / 19,
        wordGapMs: (7 * delayMs) / 19,
    };
}

/** Word breaks the decoder accepts: a slash, a bar, three or more spaces, or a new line. */
const WORD_BREAK = /\s*[/|]\s*|\s{3,}|\s*[\r\n]+\s*/u;

/**
 * Splits Morse into words of code groups. Anything that is not a dot or a dash
 * is dropped from a group rather than sounded, and a group left with nothing is
 * dropped — the sounder plays what it can read and never invents a signal.
 */
export function parseMorseWords(morse: string): string[][] {
    return normalizeGlyphs(morse)
        .split(WORD_BREAK)
        .map((word) =>
            word
                .trim()
                .split(/\s+/u)
                .map((group) => group.replace(/[^.-]/gu, ""))
                .filter((group) => group.length > 0),
        )
        .filter((word) => word.length > 0);
}

/**
 * Morse to a schedule of tones, in milliseconds from the first signal. The
 * page plays it, the WAV writer renders it, and the light and the vibration
 * motor follow it, so all four agree on when a signal is on.
 */
export function buildMorseTimeline(
    morse: string,
    settings: Pick<MorsePlaybackSettings, "wpm" | "effectiveWpm">,
): MorseTimeline {
    const units = morseUnits(settings);
    const tones: MorseTone[] = [];
    const letters: MorseTimelineLetter[] = [];
    const words = parseMorseWords(morse);
    let cursor = 0;

    words.forEach((word, wordIndex) => {
        if (wordIndex > 0) {
            cursor += units.wordGapMs;
        }

        word.forEach((pattern, groupIndex) => {
            if (groupIndex > 0) {
                cursor += units.letterGapMs;
            }

            const letter = letters.length;
            letters.push({ pattern, character: characterFor(pattern) ?? null, startMs: cursor });

            [...pattern].forEach((mark, markIndex) => {
                if (markIndex > 0) {
                    cursor += units.elementGapMs;
                }

                const durationMs = mark === "." ? units.ditMs : units.dahMs;
                tones.push({ startMs: cursor, durationMs, letter });
                cursor += durationMs;
            });
        });
    });

    return { tones, letters, totalMs: cursor, units };
}

/**
 * The tone sounding at `elapsedMs`, or the one about to — the index of the
 * first tone that has not yet ended. Binary search: the player asks sixty times
 * a second, and a long message has tens of thousands of tones.
 */
export function toneIndexAt(tones: readonly MorseTone[], elapsedMs: number): number {
    let low = 0;
    let high = tones.length;

    while (low < high) {
        const middle = (low + high) >>> 1;
        const tone = tones[middle];

        if (tone.startMs + tone.durationMs <= elapsedMs) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }

    return low;
}

/** What the signal is doing at a moment: on or off, and which letter it belongs to. */
export function signalAt(
    timeline: MorseTimeline,
    elapsedMs: number,
): { readonly on: boolean; readonly letter: number | null } {
    const index = toneIndexAt(timeline.tones, elapsedMs);
    const tone = timeline.tones.at(index);

    if (tone === undefined) {
        return { on: false, letter: null };
    }

    const on = tone.startMs <= elapsedMs;

    // In the gap after a letter, the letter just sent is still the one shown,
    // so the readout does not flicker to blank between every letter.
    const previous = index > 0 ? timeline.tones[index - 1] : undefined;
    const letter = on || previous === undefined ? tone.letter : previous.letter;

    return { on, letter: elapsedMs < 0 ? null : letter };
}

/**
 * A `navigator.vibrate` pattern for the tones from `fromMs` on — alternating
 * on and off durations, starting with on — and the moment it runs out.
 *
 * Capped at `maxEntries`, because Chromium ignores a longer pattern outright;
 * the player asks again from `untilMs` when the slice is spent. A slice that
 * starts in a gap opens with a zero-length buzz, which is how the API spells
 * "wait first".
 */
export function vibrationPattern(
    timeline: MorseTimeline,
    fromMs: number,
    maxEntries: number,
): { readonly pattern: number[]; readonly untilMs: number } {
    const pattern: number[] = [];
    let cursor = fromMs;

    for (
        let index = toneIndexAt(timeline.tones, fromMs);
        index < timeline.tones.length;
        index += 1
    ) {
        const tone = timeline.tones[index];
        const start = Math.max(tone.startMs, cursor);
        const end = tone.startMs + tone.durationMs;
        const gap = start - cursor;

        // An off entry is needed before this tone unless it is the very first
        // and already sounding.
        const needsGap = pattern.length > 0 || gap > 0;
        const entries = needsGap ? (pattern.length === 0 ? 3 : 2) : 1;

        if (pattern.length + entries > maxEntries) {
            break;
        }

        if (pattern.length === 0 && gap > 0) {
            pattern.push(0);
        }

        if (pattern.length > 0) {
            pattern.push(Math.round(gap));
        }

        pattern.push(Math.round(end - start));
        cursor = end;
    }

    return { pattern, untilMs: cursor };
}
