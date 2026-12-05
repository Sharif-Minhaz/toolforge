import { buildTimestampedFilename } from "@/modules/tools/domain/filenames";
import type { MorseAudioResult, MorsePlaybackSettings, MorseTimeline } from "../types";
import { MAX_MORSE_AUDIO_MS, MORSE_AUDIO_SAMPLE_RATE, MORSE_RAMP_MS } from "./constants";

const WAV_HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

/** Headroom under full scale, so a volume of 100 never clips on a player that adds gain. */
const PEAK = 0.9 * 32_767;

/**
 * How loud a tone is at `offset` ms into it: a raised-cosine rise and fall of
 * `MORSE_RAMP_MS` at each end — or a quarter of the tone, when the tone is too
 * short for two full ramps — and full level between.
 */
export function envelopeAt(offsetMs: number, durationMs: number): number {
    const ramp = Math.min(MORSE_RAMP_MS, durationMs / 4);

    if (offsetMs <= 0 || offsetMs >= durationMs) {
        return 0;
    }

    const edge = Math.min(offsetMs, durationMs - offsetMs);

    if (edge >= ramp) {
        return 1;
    }

    return 0.5 - 0.5 * Math.cos((Math.PI * edge) / ramp);
}

function writeAscii(view: DataView, offset: number, text: string): void {
    for (let index = 0; index < text.length; index += 1) {
        view.setUint8(offset + index, text.charCodeAt(index));
    }
}

/**
 * The timeline as a 16-bit mono PCM WAV — the one audio format every player,
 * editor and phone opens without asking.
 *
 * The sine runs continuously and the envelope gates it, so every tone starts
 * on the same phase it would have in the live player and nothing clicks.
 */
export function renderMorseWav(
    timeline: MorseTimeline,
    settings: Pick<MorsePlaybackSettings, "frequency" | "volume">,
    sampleRate: number = MORSE_AUDIO_SAMPLE_RATE,
): MorseAudioResult {
    if (timeline.tones.length === 0) {
        return { ok: false, reason: "empty" };
    }

    if (timeline.totalMs > MAX_MORSE_AUDIO_MS) {
        return { ok: false, reason: "too_long" };
    }

    const sampleCount = Math.ceil((timeline.totalMs / 1000) * sampleRate);
    const dataBytes = sampleCount * BYTES_PER_SAMPLE;
    const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
    const view = new DataView(buffer);

    writeAscii(view, 0, "RIFF");
    view.setUint32(4, 36 + dataBytes, true);
    writeAscii(view, 8, "WAVE");
    writeAscii(view, 12, "fmt ");
    view.setUint32(16, 16, true); // fmt chunk size
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true); // byte rate
    view.setUint16(32, BYTES_PER_SAMPLE, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    writeAscii(view, 36, "data");
    view.setUint32(40, dataBytes, true);

    // Silence is already zero in a fresh buffer, so only the tones are written.
    const amplitude = PEAK * (settings.volume / 100);
    const step = (2 * Math.PI * settings.frequency) / sampleRate;

    for (const tone of timeline.tones) {
        const first = Math.ceil((tone.startMs / 1000) * sampleRate);
        const last = Math.min(
            sampleCount - 1,
            Math.floor(((tone.startMs + tone.durationMs) / 1000) * sampleRate),
        );

        for (let sample = first; sample <= last; sample += 1) {
            const offsetMs = (sample / sampleRate) * 1000 - tone.startMs;
            const level = envelopeAt(offsetMs, tone.durationMs);
            const value = Math.round(amplitude * level * Math.sin(step * sample));

            view.setInt16(WAV_HEADER_BYTES + sample * BYTES_PER_SAMPLE, value, true);
        }
    }

    return { ok: true, bytes: new Uint8Array(buffer), durationMs: timeline.totalMs };
}

/** `toolforge-morse-20261205T101500Z.wav`. */
export function buildMorseAudioFilename(generatedAt: Date): string {
    return buildTimestampedFilename("morse", generatedAt, "wav");
}
