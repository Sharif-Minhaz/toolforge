import type { CleanPage, GlyphSample, Letter } from "../types";
import { isMostlyBangla } from "./align";
import { INK_LEVEL, SAMPLE_X_HEIGHT } from "./constants";
import { measureLines, type LineMetrics } from "./metrics";
import { plainUnit } from "./units";

/** Larger than any letter at the stored size; past it a cut went wrong. */
const MAX_EDGE = SAMPLE_X_HEIGHT * 8;

/**
 * One letter lifted off the page, with its neighbours' ink left behind.
 *
 * Only pixels of the letter's own patches count, plus the soft edge around them:
 * those belong to no patch, so each is kept when it touches one that does.
 */
export function liftLetter(page: CleanPage, letter: Letter, line: LineMetrics): GlyphSample | null {
    const { width, data, labels } = page;
    const own = new Set(letter.patches);
    const x0 = Math.max(0, letter.rect.x - 1);
    const y0 = Math.max(0, letter.rect.y - 1);
    const x1 = Math.min(width, letter.rect.x + letter.rect.width + 1);
    const y1 = Math.min(page.height, letter.rect.y + letter.rect.height + 1);
    const cropWidth = x1 - x0;
    const cropHeight = y1 - y0;
    const crop = new Float32Array(cropWidth * cropHeight);

    const belongs = (x: number, y: number): boolean => {
        const index = y * width + x;

        if (data[index] >= INK_LEVEL) {
            return own.has(labels[index]);
        }

        for (let ny = Math.max(0, y - 1); ny <= Math.min(page.height - 1, y + 1); ny += 1) {
            for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
                if (own.has(labels[ny * width + nx])) {
                    return true;
                }
            }
        }

        return false;
    };

    for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
            if (data[y * width + x] > 0 && belongs(x, y)) {
                crop[(y - y0) * cropWidth + x - x0] = data[y * width + x];
            }
        }
    }

    const scale = SAMPLE_X_HEIGHT / line.xHeight;
    const outWidth = Math.max(1, Math.round(cropWidth * scale));
    const outHeight = Math.max(1, Math.round(cropHeight * scale));

    if (outWidth > MAX_EDGE || outHeight > MAX_EDGE) {
        return null;
    }

    return {
        width: outWidth,
        height: outHeight,
        data: resize(crop, cropWidth, cropHeight, outWidth, outHeight),
        ascent: (line.baseline - y0) * scale,
    };
}

/** Averages the source area under each target pixel, so a shrunk stroke keeps its weight. */
function resize(
    source: Float32Array,
    width: number,
    height: number,
    outWidth: number,
    outHeight: number,
): Uint8ClampedArray {
    const out = new Uint8ClampedArray(outWidth * outHeight);
    const stepX = width / outWidth;
    const stepY = height / outHeight;

    for (let y = 0; y < outHeight; y += 1) {
        for (let x = 0; x < outWidth; x += 1) {
            let sum = 0;
            let weight = 0;

            for (let sy = Math.floor(y * stepY); sy < Math.min(height, (y + 1) * stepY); sy += 1) {
                const tall = Math.min(sy + 1, (y + 1) * stepY) - Math.max(sy, y * stepY);

                for (let sx = Math.floor(x * stepX); sx < Math.min(width, (x + 1) * stepX); sx++) {
                    const wide = Math.min(sx + 1, (x + 1) * stepX) - Math.max(sx, x * stepX);

                    sum += source[sy * width + sx] * tall * wide;
                    weight += tall * wide;
                }
            }

            out[y * outWidth + x] = weight === 0 ? 0 : sum / weight;
        }
    }

    return out;
}

/** Every usable letter of one photo, grouped by what it spells. */
export function samplesOf(page: CleanPage, letters: readonly Letter[]): Map<string, GlyphSample[]> {
    const lines = measureLines(letters, isMostlyBangla(letters.map((letter) => letter.label)));
    const samples = new Map<string, GlyphSample[]>();

    for (const letter of letters) {
        if (!letter.use || letter.label === "") {
            continue;
        }

        const { guide } = letter;
        const sample = liftLetter(page, letter, guide === undefined ? lines[letter.line] : guide);
        const unit = plainUnit(letter.label);

        if (sample !== null) {
            samples.set(unit, [...(samples.get(unit) ?? []), sample]);
        }
    }

    return samples;
}

export function mergeSamples(
    sets: readonly ReadonlyMap<string, readonly GlyphSample[]>[],
): Map<string, readonly GlyphSample[]> {
    const merged = new Map<string, readonly GlyphSample[]>();

    for (const set of sets) {
        for (const [unit, samples] of set) {
            merged.set(unit, [...(merged.get(unit) ?? []), ...samples]);
        }
    }

    return merged;
}

/**
 * How wide the pen's stroke is at the stored size, so letters from a font can
 * be thickened to match. Area over half the outline: a long line's width.
 */
export function strokeWidthOf(samples: Iterable<GlyphSample>): number | null {
    let area = 0;
    let edge = 0;

    for (const { width, height, data } of samples) {
        for (let y = 0; y < height; y += 1) {
            for (let x = 0; x < width; x += 1) {
                const here = data[y * width + x];
                const right = x + 1 < width ? data[y * width + x + 1] : 0;
                const below = y + 1 < height ? data[(y + 1) * width + x] : 0;

                area += here;
                // Both directions over-count a slanted edge, by 4/π on average.
                edge += (Math.abs(here - right) + Math.abs(here - below)) * (Math.PI / 4);
            }
        }
    }

    return edge === 0 ? null : (2 * area) / edge;
}
