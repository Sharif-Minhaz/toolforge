import { describe, expect, test } from "bun:test";

import { buildMorseAudioFilename, envelopeAt, renderMorseWav } from "@/modules/morse/domain/audio";
import {
    DEFAULT_MORSE_PLAYBACK,
    MAX_MORSE_AUDIO_MS,
    MAX_SHARED_TEXT_LENGTH,
    MORSE_SAMPLE,
} from "@/modules/morse/domain/constants";
import { buildMorseShareUrl } from "@/modules/morse/domain/share";
import {
    buildMorseTimeline,
    morseUnits,
    parseMorseWords,
    resolvePlaybackSettings,
    signalAt,
    toneIndexAt,
    vibrationPattern,
} from "@/modules/morse/domain/timing";
import { morseSearchParamsSchema } from "@/modules/morse/validation/morse-options";

/** PARIS is the word every speed is defined by: exactly fifty units, word gap included. */
const PARIS = ".--. .- .-. .. ...";

const AT_20 = { wpm: 20, effectiveWpm: 20 };

describe("resolvePlaybackSettings", () => {
    test("fills the defaults", () => {
        expect(resolvePlaybackSettings({})).toEqual(DEFAULT_MORSE_PLAYBACK);
    });

    test("holds the Farnsworth speed at or under the character speed", () => {
        expect(resolvePlaybackSettings({ wpm: 15, effectiveWpm: 25 }).effectiveWpm).toBe(15);
        expect(resolvePlaybackSettings({ wpm: 25, effectiveWpm: 10 }).effectiveWpm).toBe(10);
    });

    test("an unset Farnsworth speed follows the character speed", () => {
        expect(resolvePlaybackSettings({ wpm: 30 }).effectiveWpm).toBe(30);
    });

    test("clamps and rounds out-of-range values", () => {
        expect(
            resolvePlaybackSettings({ wpm: 500, frequency: 3, volume: -4, effectiveWpm: 1 }),
        ).toEqual({ wpm: 60, effectiveWpm: 5, frequency: 200, volume: 0 });
        expect(resolvePlaybackSettings({ wpm: Number.NaN }).wpm).toBe(DEFAULT_MORSE_PLAYBACK.wpm);
        expect(resolvePlaybackSettings({ wpm: 12.6 }).wpm).toBe(13);
    });
});

describe("morseUnits", () => {
    test("a dit is 1200 / wpm milliseconds, and the rest are multiples of it", () => {
        expect(morseUnits(AT_20)).toEqual({
            ditMs: 60,
            dahMs: 180,
            elementGapMs: 60,
            letterGapMs: 180,
            wordGapMs: 420,
        });
    });

    test("PARIS plus its word gap takes exactly one minute / wpm", () => {
        for (const wpm of [5, 13, 20, 35, 60]) {
            const timeline = buildMorseTimeline(PARIS, { wpm, effectiveWpm: wpm });

            expect(timeline.totalMs + timeline.units.wordGapMs).toBeCloseTo(60_000 / wpm, 6);
        }
    });

    test("Farnsworth: letters keep their speed, the word still takes one minute / effective wpm", () => {
        const timeline = buildMorseTimeline(PARIS, { wpm: 20, effectiveWpm: 10 });

        expect(timeline.units.ditMs).toBe(60);
        expect(timeline.units.dahMs).toBe(180);
        expect(timeline.totalMs + timeline.units.wordGapMs).toBeCloseTo(6000, 6);
        // The 3 : 7 split of the stretched gaps.
        expect(timeline.units.wordGapMs / timeline.units.letterGapMs).toBeCloseTo(7 / 3, 9);
    });
});

describe("parseMorseWords", () => {
    test("reads every word break the decoder reads", () => {
        expect(parseMorseWords(".- / -... | -.-.   -..\n.")).toEqual([
            [".-"],
            ["-..."],
            ["-.-."],
            ["-.."],
            ["."],
        ]);
    });

    test("folds glyph dots and dashes, and drops anything else", () => {
        expect(parseMorseWords("·— x —·")).toEqual([[".-", "-."]]);
        expect(parseMorseWords("hello")).toEqual([]);
        expect(parseMorseWords("")).toEqual([]);
    });
});

describe("buildMorseTimeline", () => {
    test("lays out E E as dit, letter gap, dit", () => {
        const timeline = buildMorseTimeline(". .", AT_20);

        expect(timeline.tones).toEqual([
            { startMs: 0, durationMs: 60, letter: 0 },
            { startMs: 240, durationMs: 60, letter: 1 },
        ]);
        expect(timeline.totalMs).toBe(300);
    });

    test("a word gap between words, an element gap inside a letter", () => {
        const timeline = buildMorseTimeline(".- / -", AT_20);

        expect(timeline.tones.map((tone) => tone.startMs)).toEqual([0, 120, 300 + 420]);
        expect(timeline.totalMs).toBe(300 + 420 + 180);
    });

    test("names the character of every group, and null for one that matches none", () => {
        const timeline = buildMorseTimeline(MORSE_SAMPLE.morse, AT_20);

        expect(timeline.letters.map((letter) => letter.character).join("")).toBe("HELLOTOOLFORGE");
        expect(buildMorseTimeline("........", AT_20).letters[0].character).toBeNull();
    });

    test("empty Morse is an empty timeline", () => {
        expect(buildMorseTimeline("", AT_20)).toMatchObject({ tones: [], letters: [], totalMs: 0 });
    });
});

describe("signalAt and toneIndexAt", () => {
    const timeline = buildMorseTimeline(".- .", AT_20);
    // tones: [0,60) [120,300) [480,540)

    test("finds the first tone not yet ended", () => {
        expect(toneIndexAt(timeline.tones, 0)).toBe(0);
        expect(toneIndexAt(timeline.tones, 60)).toBe(1);
        expect(toneIndexAt(timeline.tones, 299)).toBe(1);
        expect(toneIndexAt(timeline.tones, 540)).toBe(3);
    });

    test("is on inside a tone and off in a gap", () => {
        expect(signalAt(timeline, 10)).toEqual({ on: true, letter: 0 });
        expect(signalAt(timeline, 90)).toEqual({ on: false, letter: 0 });
        expect(signalAt(timeline, 200)).toEqual({ on: true, letter: 0 });
        expect(signalAt(timeline, 400)).toEqual({ on: false, letter: 0 });
        expect(signalAt(timeline, 500)).toEqual({ on: true, letter: 1 });
        expect(signalAt(timeline, 600)).toEqual({ on: false, letter: null });
    });
});

describe("vibrationPattern", () => {
    const timeline = buildMorseTimeline(".- .", AT_20);

    test("alternates on and off, starting with on", () => {
        expect(vibrationPattern(timeline, 0, 98)).toEqual({
            pattern: [60, 60, 180, 180, 60],
            untilMs: 540,
        });
    });

    test("from inside a tone, buzzes only what is left of it", () => {
        expect(vibrationPattern(timeline, 150, 98).pattern).toEqual([150, 180, 60]);
    });

    test("from inside a gap, waits first with a zero-length buzz", () => {
        expect(vibrationPattern(timeline, 90, 98).pattern).toEqual([0, 30, 180, 180, 60]);
    });

    test("never exceeds the entry cap, and says where the slice ends", () => {
        const long = buildMorseTimeline(". ".repeat(200), AT_20);
        const slice = vibrationPattern(long, 0, 98);

        expect(slice.pattern.length).toBeLessThanOrEqual(98);
        expect(slice.pattern.length % 2).toBe(1);
        expect(slice.untilMs).toBe(long.tones[48].startMs + long.tones[48].durationMs);

        const next = vibrationPattern(long, slice.untilMs, 98);
        expect(next.pattern[0]).toBe(0);
    });

    test("past the end is an empty pattern", () => {
        expect(vibrationPattern(timeline, 10_000, 98).pattern).toEqual([]);
    });
});

/** Reads back the fields a player checks first. */
function readWav(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ascii = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));

    return {
        riff: ascii(0),
        riffSize: view.getUint32(4, true),
        wave: ascii(8),
        fmt: ascii(12),
        format: view.getUint16(20, true),
        channels: view.getUint16(22, true),
        sampleRate: view.getUint32(24, true),
        byteRate: view.getUint32(28, true),
        bitsPerSample: view.getUint16(34, true),
        data: ascii(36),
        dataSize: view.getUint32(40, true),
        sample: (index: number) => view.getInt16(44 + index * 2, true),
    };
}

describe("renderMorseWav", () => {
    const settings = { frequency: 600, volume: 100 };

    test("writes a 16-bit mono PCM header that adds up", () => {
        const timeline = buildMorseTimeline("...", AT_20);
        const result = renderMorseWav(timeline, settings, 8000);

        expect(result.ok).toBe(true);

        if (!result.ok) {
            return;
        }

        const wav = readWav(result.bytes);
        const samples = Math.ceil((timeline.totalMs / 1000) * 8000);

        expect(wav).toMatchObject({
            riff: "RIFF",
            wave: "WAVE",
            fmt: "fmt ",
            format: 1,
            channels: 1,
            sampleRate: 8000,
            byteRate: 16_000,
            bitsPerSample: 16,
            data: "data",
            dataSize: samples * 2,
            riffSize: 36 + samples * 2,
        });
        expect(result.bytes.length).toBe(44 + samples * 2);
        expect(result.durationMs).toBe(timeline.totalMs);
    });

    test("sounds in the tones and is silent in the gaps", () => {
        const timeline = buildMorseTimeline(". .", AT_20);
        const result = renderMorseWav(timeline, settings, 8000);

        if (!result.ok) {
            throw new Error("expected audio");
        }

        const wav = readWav(result.bytes);
        const peak = (fromMs: number, toMs: number) => {
            let max = 0;

            for (let sample = (fromMs * 8000) / 1000; sample < (toMs * 8000) / 1000; sample += 1) {
                max = Math.max(max, Math.abs(wav.sample(sample)));
            }

            return max;
        };

        expect(peak(10, 50)).toBeGreaterThan(25_000);
        expect(peak(70, 230)).toBe(0);
        expect(peak(250, 290)).toBeGreaterThan(25_000);
        // Never past full scale.
        expect(peak(0, 300)).toBeLessThanOrEqual(32_767 * 0.9 + 1);
    });

    test("ramps in and out instead of switching on in one sample", () => {
        expect(envelopeAt(0, 60)).toBe(0);
        expect(envelopeAt(2.5, 60)).toBeCloseTo(0.5, 9);
        expect(envelopeAt(30, 60)).toBe(1);
        expect(envelopeAt(60, 60)).toBe(0);
    });

    test("volume scales the level", () => {
        const timeline = buildMorseTimeline("-", AT_20);
        const loud = renderMorseWav(timeline, { frequency: 600, volume: 100 }, 8000);
        const quiet = renderMorseWav(timeline, { frequency: 600, volume: 25 }, 8000);

        if (!loud.ok || !quiet.ok) {
            throw new Error("expected audio");
        }

        expect(readWav(quiet.bytes).sample(400)).toBeCloseTo(
            readWav(loud.bytes).sample(400) / 4,
            -1,
        );
    });

    test("refuses nothing to sound, and more than the ceiling", () => {
        expect(renderMorseWav(buildMorseTimeline("", AT_20), settings)).toEqual({
            ok: false,
            reason: "empty",
        });

        const minutes = buildMorseTimeline("----- / ".repeat(1200), { wpm: 5, effectiveWpm: 5 });

        expect(minutes.totalMs).toBeGreaterThan(MAX_MORSE_AUDIO_MS);
        expect(renderMorseWav(minutes, settings)).toEqual({ ok: false, reason: "too_long" });
    });

    test("names the file", () => {
        expect(buildMorseAudioFilename(new Date("2026-12-05T10:15:00.000Z"))).toBe(
            "toolforge-morse-20261205T101500Z.wav",
        );
    });
});

describe("buildMorseShareUrl", () => {
    const base = {
        path: "/tools/morse",
        text: "Hello",
        direction: "to-morse" as const,
        playback: DEFAULT_MORSE_PLAYBACK,
    };

    test("writes only the text when everything else is the default", () => {
        expect(buildMorseShareUrl(base)).toEqual({ ok: true, url: "/tools/morse?text=Hello" });
    });

    test("writes the direction, speeds and pitch that differ, and never the volume", () => {
        const result = buildMorseShareUrl({
            ...base,
            text: "... ---",
            direction: "to-text",
            playback: { wpm: 25, effectiveWpm: 12, frequency: 700, volume: 10 },
        });

        expect(result).toEqual({
            ok: true,
            url: "/tools/morse?text=...+---&to=text&wpm=25&fwpm=12&hz=700",
        });
    });

    test("round-trips through the page's own search-param schema", () => {
        const result = buildMorseShareUrl({
            ...base,
            text: "Hello ToolForge",
            playback: { wpm: 30, effectiveWpm: 18, frequency: 550, volume: 80 },
        });

        if (!result.ok) {
            throw new Error("expected a link");
        }

        const params = Object.fromEntries(new URL(result.url, "https://x.test").searchParams);

        expect(morseSearchParamsSchema.parse(params)).toEqual({
            text: "Hello ToolForge",
            to: undefined,
            wpm: 30,
            fwpm: 18,
            hz: 550,
        });
    });

    test("refuses an empty message and one longer than a link may carry", () => {
        expect(buildMorseShareUrl({ ...base, text: "  " })).toEqual({ ok: false, reason: "empty" });
        expect(
            buildMorseShareUrl({ ...base, text: "a".repeat(MAX_SHARED_TEXT_LENGTH + 1) }),
        ).toEqual({ ok: false, reason: "too_long" });
    });
});

describe("playback search params", () => {
    test("each number degrades on its own", () => {
        expect(morseSearchParamsSchema.parse({ wpm: "25", fwpm: "abc", hz: "99999" })).toEqual({
            text: undefined,
            to: undefined,
            wpm: 25,
            fwpm: undefined,
            hz: undefined,
        });
        expect(morseSearchParamsSchema.parse({ wpm: "2.5" }).wpm).toBeUndefined();
    });
});
