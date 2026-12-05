import { z } from "zod";

import { renderMorseWav } from "@/modules/morse/domain/audio";
import { DEFAULT_MORSE_DIRECTION, DEFAULT_MORSE_PLAYBACK } from "@/modules/morse/domain/constants";
import { convertMorse } from "@/modules/morse/domain/convert";
import { buildMorseTimeline, resolvePlaybackSettings } from "@/modules/morse/domain/timing";
import {
    morseDirectionSchema,
    morseFrequencySchema,
    morseInputSchema,
    morseVolumeSchema,
    morseWpmSchema,
} from "@/modules/morse/validation/morse-options";
import { bytesToBase64 } from "@/modules/tools/domain/base64";

import { defineMcpTool } from "../domain/define-tool";
import { refuseWithReason, succeed } from "../domain/result";

export const morseConvertTool = defineMcpTool({
    toolId: "morse",
    verb: "convert",
    title: "Translate text to and from Morse code",
    description:
        "Translate text to International Morse code (ITU-R M.1677-1) or Morse back to text. Text to Morse writes dots and dashes with a space between letters and ' / ' between words, folds accented letters to their base letter, and skips and names any character Morse has no code for. Morse to text reads dots, dashes, spaces and slashes — a word ends at '/', '|' or three spaces — and shows an unrecognised group as a replacement character and lists it. Handles letters, digits, and the punctuation . , ? ' / ( ) : = + - \" @ plus ! & ; _ $.",
    kind: "offline",
    inputSchema: z.object({
        text: morseInputSchema.describe("The text to encode, or the Morse code to decode"),
        direction: morseDirectionSchema
            .default(DEFAULT_MORSE_DIRECTION)
            .describe(
                "`to-morse` reads text and writes Morse; `to-text` reads Morse and writes text",
            ),
    }),
    run: ({ text, direction }) => {
        const result = convertMorse(text, direction);

        if (!result.ok) {
            return refuseWithReason("Morse code translator", result.reason, { direction });
        }

        return succeed(result.text, {
            text: result.text,
            direction,
            characters: result.stats.characters,
            words: result.stats.words,
            lines: result.stats.lines,
            // A caller has no status strip to read, so what was skipped and the
            // likely wrong direction are said in the answer itself.
            skipped: [...result.skipped],
            skippedCount: result.skippedCount,
            notice: result.notice,
        });
    },
});

/**
 * The MCP answer is base64 inside somebody's context window, so it is held to
 * a minute of audio at a telephone sample rate — sixteen kilobytes a second,
 * under a megabyte and a half of base64 at the ceiling. Longer messages are
 * refused by name and pointed at the page, which hands over a file instead.
 */
const MCP_AUDIO_SAMPLE_RATE = 8000;
const MAX_MCP_AUDIO_MS = 60_000;

export const morseAudioTool = defineMcpTool({
    toolId: "morse",
    verb: "audio",
    title: "Render Morse code as a WAV file",
    description:
        "Sound text or Morse code as International Morse and return it as a 16-bit mono WAV file (8 kHz), base64-encoded. `direction: to-morse` encodes `text` first; `to-text` treats `text` as Morse already. Speeds are words per minute on the PARIS standard; `effectiveWpm` below `wpm` gives Farnsworth spacing — letters at full speed, longer gaps between them. Returns the Morse that was sounded, the duration, and the timing units. Up to one minute of audio; longer messages are refused with `too_long`.",
    kind: "offline",
    inputSchema: z.object({
        text: morseInputSchema.describe("The text to sound, or the Morse code to sound"),
        direction: morseDirectionSchema
            .default(DEFAULT_MORSE_DIRECTION)
            .describe("`to-morse` encodes the text first; `to-text` reads it as Morse already"),
        wpm: morseWpmSchema
            .default(DEFAULT_MORSE_PLAYBACK.wpm)
            .describe("Character speed in words per minute"),
        effectiveWpm: morseWpmSchema
            .nullable()
            .default(null)
            .describe("Farnsworth speed, at or under `wpm`. Null for standard spacing"),
        frequency: morseFrequencySchema
            .default(DEFAULT_MORSE_PLAYBACK.frequency)
            .describe("Tone pitch in hertz"),
        volume: morseVolumeSchema
            .default(DEFAULT_MORSE_PLAYBACK.volume)
            .describe("Loudness, 0 to 100"),
    }),
    run: ({ text, direction, wpm, effectiveWpm, frequency, volume }) => {
        const morse = direction === "to-morse" ? convertMorse(text, "to-morse") : null;

        if (morse !== null && !morse.ok) {
            return refuseWithReason("Morse audio", morse.reason, { direction });
        }

        const code = morse === null ? text : morse.text;
        const settings = resolvePlaybackSettings({
            wpm,
            effectiveWpm: effectiveWpm ?? undefined,
            frequency,
            volume,
        });
        const timeline = buildMorseTimeline(code, settings);

        if (timeline.totalMs > MAX_MCP_AUDIO_MS) {
            return refuseWithReason("Morse audio", "too_long", {
                durationMs: Math.round(timeline.totalMs),
                maxDurationMs: MAX_MCP_AUDIO_MS,
                page: "/tools/morse",
            });
        }

        const audio = renderMorseWav(timeline, settings, MCP_AUDIO_SAMPLE_RATE);

        if (!audio.ok) {
            return refuseWithReason("Morse audio", audio.reason, { direction });
        }

        const seconds = (audio.durationMs / 1000).toFixed(1);

        return succeed(
            `${seconds} s of Morse at ${settings.wpm} WPM, ${settings.frequency} Hz, ${audio.bytes.length} bytes of WAV.`,
            {
                wav: bytesToBase64(audio.bytes),
                mimeType: "audio/wav",
                morse: code,
                durationMs: Math.round(audio.durationMs),
                sampleRate: MCP_AUDIO_SAMPLE_RATE,
                wpm: settings.wpm,
                effectiveWpm: settings.effectiveWpm,
                frequency: settings.frequency,
                volume: settings.volume,
                ditMs: timeline.units.ditMs,
                letterGapMs: timeline.units.letterGapMs,
                wordGapMs: timeline.units.wordGapMs,
                // Groups the sounder could not read are still sounded; a
                // caller has no lamp to watch, so they are named here.
                unrecognised: timeline.letters
                    .filter((letter) => letter.character === null)
                    .map((letter) => letter.pattern),
            },
        );
    },
});
