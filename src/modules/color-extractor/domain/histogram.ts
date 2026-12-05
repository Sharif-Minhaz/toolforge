import { BIN_BITS, MAX_SAMPLES, OPAQUE_ALPHA } from "./constants";
import type { ColorHistogram } from "../types";

const BIN_SHIFT = 8 - BIN_BITS;
export const BIN_COUNT = 1 << (BIN_BITS * 3);

/** The bin a colour falls in: its top five bits per channel, packed. */
export function binIndex(r: number, g: number, b: number): number {
    return ((r >> BIN_SHIFT) << (BIN_BITS * 2)) | ((g >> BIN_SHIFT) << BIN_BITS) | (b >> BIN_SHIFT);
}

/** How far apart sampled rows and columns are, so at most `MAX_SAMPLES` pixels are read. */
export function sampleStep(width: number, height: number, maxSamples = MAX_SAMPLES): number {
    const pixels = width * height;

    return pixels <= maxSamples ? 1 : Math.ceil(Math.sqrt(pixels / maxSamples));
}

/**
 * Counts a picture's opaque pixels into colour bins, remembering each bin's
 * running sum so the palette can report real averages.
 *
 * Deterministic: the same picture always samples the same pixels, so the same
 * palette comes back on every visit. Transparent pixels are skipped — a cut-out
 * logo's palette is the logo's, not "mostly nothing".
 */
export function buildHistogram(
    data: Uint8ClampedArray,
    width: number,
    height: number,
): ColorHistogram {
    const counts = new Uint32Array(BIN_COUNT);
    const sumR = new Uint32Array(BIN_COUNT);
    const sumG = new Uint32Array(BIN_COUNT);
    const sumB = new Uint32Array(BIN_COUNT);
    const step = sampleStep(width, height);
    let total = 0;

    for (let y = 0; y < height; y += step) {
        for (let x = 0; x < width; x += step) {
            const index = (y * width + x) * 4;

            if (data[index + 3] < OPAQUE_ALPHA) {
                continue;
            }

            const bin = binIndex(data[index], data[index + 1], data[index + 2]);

            counts[bin] += 1;
            sumR[bin] += data[index];
            sumG[bin] += data[index + 1];
            sumB[bin] += data[index + 2];
            total += 1;
        }
    }

    return { counts, sumR, sumG, sumB, total };
}
