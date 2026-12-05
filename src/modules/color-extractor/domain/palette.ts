import { BIN_COUNT } from "./histogram";
import { MAX_COUNT, MIN_COUNT } from "./constants";
import type { ColorHistogram, ExtractedColor } from "../types";

/** One occupied bin: how many pixels, and their summed channels. */
type Entry = {
    readonly count: number;
    readonly r: number;
    readonly g: number;
    readonly b: number;
};

type Box = {
    readonly entries: readonly Entry[];
    readonly count: number;
};

type Channel = "r" | "g" | "b";

const CHANNELS: readonly Channel[] = ["r", "g", "b"];

export function clampCount(value: number): number {
    return Math.min(MAX_COUNT, Math.max(MIN_COUNT, Math.round(value)));
}

function occupiedEntries(histogram: ColorHistogram): Entry[] {
    const entries: Entry[] = [];

    for (let bin = 0; bin < BIN_COUNT; bin += 1) {
        const count = histogram.counts[bin];

        if (count > 0) {
            entries.push({
                count,
                r: histogram.sumR[bin],
                g: histogram.sumG[bin],
                b: histogram.sumB[bin],
            });
        }
    }

    return entries;
}

function makeBox(entries: readonly Entry[]): Box {
    return { entries, count: entries.reduce((total, entry) => total + entry.count, 0) };
}

/** The mean of one channel across the pixels a bin stands for. */
function mean(entry: Entry, channel: Channel): number {
    return entry[channel] / entry.count;
}

function spread(box: Box, channel: Channel): number {
    let low = 255;
    let high = 0;

    for (const entry of box.entries) {
        const value = mean(entry, channel);

        low = Math.min(low, value);
        high = Math.max(high, value);
    }

    return high - low;
}

/** The channel along which the box's colours differ most, and by how much. */
function widest(box: Box): { channel: Channel; range: number } {
    let best: { channel: Channel; range: number } = { channel: "r", range: -1 };

    for (const channel of CHANNELS) {
        const range = spread(box, channel);

        if (range > best.range) {
            best = { channel, range };
        }
    }

    return best;
}

/**
 * Cuts a box in two at the pixel-weighted median of its widest channel, so each
 * half holds about the same number of pixels. A box of one bin cannot be cut.
 */
function split(box: Box, channel: Channel): [Box, Box] | null {
    if (box.entries.length < 2) {
        return null;
    }

    const sorted = [...box.entries].sort((a, b) => mean(a, channel) - mean(b, channel));
    let running = 0;
    let cut = 1;

    for (const [index, entry] of sorted.entries()) {
        running += entry.count;

        if (running >= box.count / 2) {
            // Keep at least one bin on each side.
            cut = Math.min(sorted.length - 1, Math.max(1, index + 1));
            break;
        }
    }

    return [makeBox(sorted.slice(0, cut)), makeBox(sorted.slice(cut))];
}

/**
 * Splitting priority: how many pixels a box holds times how varied they are. A
 * box of one flat colour is never worth cutting however big it is, and a small
 * box of two vivid colours is — which is what lets a 5% red accent survive next
 * to a 40% dark background.
 */
function priority(box: Box): number {
    return box.count * Math.max(0, widest(box).range);
}

function boxColor(box: Box, total: number): ExtractedColor {
    let r = 0;
    let g = 0;
    let b = 0;

    for (const entry of box.entries) {
        r += entry.r;
        g += entry.g;
        b += entry.b;
    }

    return {
        r: Math.round(r / box.count),
        g: Math.round(g / box.count),
        b: Math.round(b / box.count),
        share: box.count / total,
    };
}

function hexKey(color: ExtractedColor): number {
    return (color.r << 16) | (color.g << 8) | color.b;
}

/**
 * Median cut over a histogram: start with every colour in one box and keep
 * cutting the most worthwhile box until there are `count` of them, then report
 * each box's true average and its share of the picture.
 *
 * Returns fewer than `count` when the picture has fewer distinct colours than
 * that — a two-colour logo asked for eight gives two, not six invented ones.
 * Sorted by share, largest first, with the colour value as the tie-break so the
 * order never depends on the order boxes happened to be cut in.
 */
export function extractPalette(histogram: ColorHistogram, count: number): ExtractedColor[] {
    if (histogram.total === 0) {
        return [];
    }

    const boxes: Box[] = [makeBox(occupiedEntries(histogram))];
    const wanted = clampCount(count);

    while (boxes.length < wanted) {
        let target = -1;
        let best = 0;

        for (const [index, box] of boxes.entries()) {
            const value = priority(box);

            if (value > best) {
                best = value;
                target = index;
            }
        }

        if (target === -1) {
            break;
        }

        const halves = split(boxes[target], widest(boxes[target]).channel);

        if (halves === null) {
            break;
        }

        boxes.splice(target, 1, ...halves);
    }

    return boxes
        .map((box) => boxColor(box, histogram.total))
        .sort((a, b) => b.share - a.share || hexKey(a) - hexKey(b));
}
