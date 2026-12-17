import type { CleanResult, Rgb } from "../types";
import { INK_LEVEL } from "./constants";
import { findPatches } from "./patches";
import { removeRules } from "./rules";
import { findTilt, straighten } from "./tilt";

type Pixels = {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;
};

/** Below this much darkening, out of 255, a pixel is paper grain or camera noise. */
const NOISE_FLOOR = 20;

/** A block darker than this is the desk or a shadow with nothing readable in it. */
const DARK_PAPER = 45;

const PAPER_PERCENTILE = 0.85;

const MIN_INK_SHARE = 0.0002;
const MAX_INK_SHARE = 0.35;

function toGray({ data, width, height }: Pixels): Uint8ClampedArray {
    const gray = new Uint8ClampedArray(width * height);

    for (let index = 0; index < gray.length; index += 1) {
        const at = index * 4;

        gray[index] = 0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2];
    }

    return gray;
}

/**
 * How bright the bare paper is around every pixel.
 *
 * One threshold for the whole photo fails on the first shadow. The paper is
 * measured block by block instead, as the brightness most of the block reaches:
 * even a block full of writing is mostly paper.
 */
function paperAround(gray: Uint8ClampedArray, width: number, height: number) {
    const block = Math.max(8, Math.round(Math.max(width, height) / 64));
    const columns = Math.ceil(width / block);
    const rows = Math.ceil(height / block);
    const raw = new Float32Array(columns * rows);

    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const counts = new Uint32Array(256);
            let total = 0;

            for (let y = row * block; y < Math.min(height, (row + 1) * block); y += 1) {
                for (let x = column * block; x < Math.min(width, (column + 1) * block); x += 1) {
                    counts[gray[y * width + x]] += 1;
                    total += 1;
                }
            }

            let seen = 0;
            let level = 0;

            while (level < 255 && seen + counts[level] < total * PAPER_PERCENTILE) {
                seen += counts[level];
                level += 1;
            }

            raw[row * columns + column] = level;
        }
    }

    const smooth = new Float32Array(raw.length);

    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            let sum = 0;
            let count = 0;

            for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y += 1) {
                for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x++) {
                    sum += raw[y * columns + x];
                    count += 1;
                }
            }

            smooth[row * columns + column] = sum / count;
        }
    }

    return (x: number, y: number): number => {
        const gx = Math.min(columns - 1, Math.max(0, (x + 0.5) / block - 0.5));
        const gy = Math.min(rows - 1, Math.max(0, (y + 0.5) / block - 0.5));
        const x0 = Math.floor(gx);
        const y0 = Math.floor(gy);
        const x1 = Math.min(columns - 1, x0 + 1);
        const y1 = Math.min(rows - 1, y0 + 1);
        const fx = gx - x0;
        const fy = gy - y0;
        const top = smooth[y0 * columns + x0] * (1 - fx) + smooth[y0 * columns + x1] * fx;
        const bottom = smooth[y1 * columns + x0] * (1 - fx) + smooth[y1 * columns + x1] * fx;

        return top * (1 - fy) + bottom * fy;
    };
}

/** Otsu's split of the counts from `from` up: the edge between a faint fringe and real ink. */
function splitLevel(counts: Uint32Array, from: number): number {
    let total = 0;
    let sum = 0;

    for (let level = from; level < 256; level += 1) {
        total += counts[level];
        sum += level * counts[level];
    }

    let below = 0;
    let belowSum = 0;
    let best = from;
    let bestScore = -1;

    for (let level = from; level < 256; level += 1) {
        below += counts[level];
        belowSum += level * counts[level];

        const above = total - below;

        if (below === 0 || above === 0) {
            continue;
        }

        const score = below * above * (belowSum / below - (sum - belowSum) / above) ** 2;

        if (score > bestScore) {
            bestScore = score;
            best = level;
        }
    }

    return best;
}

function percentile(counts: Uint32Array, from: number, share: number): number {
    let total = 0;

    for (let level = from; level < counts.length; level += 1) {
        total += counts[level];
    }

    let seen = 0;

    for (let level = from; level < counts.length; level += 1) {
        seen += counts[level];

        if (seen >= total * share) {
            return level;
        }
    }

    return counts.length - 1;
}

/**
 * The middle value of each channel over the darkest ink, so a highlight does not
 * bleach it. Each pixel is first lit as if its paper were white: ink in a shadow
 * is the same ink.
 */
function inkColour(
    pixels: Pixels,
    darkness: Uint8ClampedArray,
    paper: (x: number, y: number) => number,
    from: number,
): Rgb {
    const channel = (offset: number) => {
        const counts = new Uint32Array(256);

        for (let index = 0; index < darkness.length; index += 1) {
            if (darkness[index] >= from) {
                const x = index % pixels.width;
                const light = 250 / paper(x, (index - x) / pixels.width);

                counts[Math.min(255, Math.round(pixels.data[index * 4 + offset] * light))] += 1;
            }
        }

        return percentile(counts, 0, 0.4);
    };

    return [channel(0), channel(1), channel(2)];
}

/** Typical pen width: the middle length of a horizontal run of ink. */
function penWidth(ink: Uint8ClampedArray, width: number, height: number): number {
    const runs = new Uint32Array(65);

    for (let y = 0; y < height; y += 2) {
        let run = 0;

        for (let x = 0; x <= width; x += 1) {
            if (x < width && ink[y * width + x] >= INK_LEVEL) {
                run += 1;
            } else if (run > 0) {
                runs[Math.min(64, run)] += 1;
                run = 0;
            }
        }
    }

    return Math.max(1, percentile(runs, 1, 0.5));
}

/**
 * Turns a photo of a page into ink on nothing: the shadow, the paper and its
 * printed lines go, the pen's own soft edges stay, and the writing is level.
 */
export function cleanPhoto(pixels: Pixels): CleanResult {
    const { width, height } = pixels;
    const gray = toGray(pixels);
    const paper = paperAround(gray, width, height);
    const darkness = new Uint8ClampedArray(width * height);
    const counts = new Uint32Array(256);

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const index = y * width + x;
            const level = paper(x, y);
            const value = level < DARK_PAPER ? 0 : (1 - gray[index] / level) * 255;

            darkness[index] = value;
            counts[darkness[index]] += 1;
        }
    }

    const threshold = Math.max(NOISE_FLOOR + 8, splitLevel(counts, NOISE_FLOOR) * 0.85);
    const full = percentile(counts, Math.ceil(threshold), 0.6);
    const from = threshold * 0.5;
    const to = Math.max(from + 10, full * 0.9);
    const ink = new Uint8ClampedArray(width * height);
    let covered = 0;

    for (let index = 0; index < ink.length; index += 1) {
        const share = Math.min(1, Math.max(0, (darkness[index] - from) / (to - from)));

        ink[index] = share * share * (3 - 2 * share) * 255;
        covered += ink[index] >= INK_LEVEL ? 1 : 0;
    }

    if (covered < ink.length * MIN_INK_SHARE) {
        return { ok: false, reason: "no_ink" };
    }

    if (covered > ink.length * MAX_INK_SHARE) {
        return { ok: false, reason: "too_dark" };
    }

    const colour = inkColour(pixels, darkness, paper, full);
    const level = straighten(ink, width, height, findTilt(ink, width, height));

    removeRules(level, width, height);

    const stroke = penWidth(level, width, height);
    const { labels, patches } = findPatches(level, width, height, stroke);

    return patches.length === 0
        ? { ok: false, reason: "no_ink" }
        : {
              ok: true,
              page: { width, height, data: level, labels, patches, stroke, ink: colour },
          };
}
