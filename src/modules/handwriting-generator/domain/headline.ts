import type { CleanPage } from "../types";
import { INK_LEVEL } from "./constants";

/*
 * Bangla hangs from a line across the top of each word. That line is the one
 * thing every row of writing has, so the rows are found from it and not from the
 * letters, whose tall signs and long tails reach into the rows above and below.
 */

/** A level piece of ink, long and thin enough to be part of a headline. */
export type LevelRun = { readonly from: number; readonly to: number; readonly y: number };

export type HeadRow = {
    /** Height of the headline at the left edge of the page, and its slope. */
    readonly y: number;
    readonly slope: number;
};

export type Heads = {
    /** From the headline to the line letters sit on, in pixels. */
    readonly body: number;
    readonly rows: readonly HeadRow[];
    readonly runs: readonly LevelRun[];
};

function quantile(values: readonly number[], share: number): number {
    const sorted = values.toSorted((a, b) => a - b);

    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
}

/**
 * Thin strokes that keep to one direction: level ones, or with `upright` the ones
 * that stand. Followed along the middle of the stroke, so a lean is allowed.
 */
function straightRuns(page: CleanPage, upright: boolean): LevelRun[] {
    const { width, height, data, labels, stroke } = page;
    const along = upright ? height : width;
    const across = upright ? width : height;
    const step = upright ? width : 1;
    const side = upright ? 1 : width;
    const thin = Math.ceil(stroke * 2.2);
    const shortest = stroke * 3.5;
    const lean = upright ? 0.35 : 0.22;
    const known = new Set(page.patches.map((patch) => patch.id));
    const runs: LevelRun[] = [];
    let open: { from: number; at: number; sum: number; first: number }[] = [];

    for (let a = 0; a <= along; a += 1) {
        // The middle of every thin stroke crossed here.
        const middles: number[] = [];
        let run = 0;

        for (let c = 0; a < along && c <= across; c += 1) {
            const index = a * step + c * side;

            if (c < across && data[index] >= INK_LEVEL && known.has(labels[index])) {
                run += 1;
            } else if (run > 0) {
                if (run <= thin) {
                    middles.push(c - (run + 1) / 2);
                }

                run = 0;
            }
        }

        const next: typeof open = [];

        for (const current of open) {
            const found = middles.findIndex((at) => Math.abs(at - current.at) <= 1.5);
            const drift = found === -1 ? 0 : Math.abs(middles[found] - current.first);

            // Straight over its whole length, not only from one pixel to the next.
            if (found !== -1 && drift <= Math.max(stroke * 0.8, (a - current.from) * lean)) {
                next.push({ ...current, at: middles[found], sum: current.sum + middles[found] });
                middles.splice(found, 1);
            } else if (a - current.from >= shortest) {
                const { from } = current;

                runs.push({ from, to: a, y: current.sum / (a - from) });
            }
        }

        open = [...next, ...middles.map((at) => ({ from: a, at, sum: at, first: at }))];
    }

    return runs;
}

/** Fewer letters than this between two rows are a tail or a stain, not a row. */
const ROW_LETTERS = 4;

/**
 * The rows no headline gives away: digits have none, and letters written one by
 * one have little. They show as letters standing level with each other where no
 * row was found.
 */
function rowsWithout(
    page: CleanPage,
    known: readonly HeadRow[],
    slope: number,
    body: number,
): HeadRow[] {
    const loose = page.patches
        .filter(({ rect }) => rect.height > body * 0.6 && rect.height < body * 2)
        .map(({ rect }) => rect.y - (rect.x + rect.width / 2) * slope)
        .filter((top) => known.every(({ y }) => Math.abs(top - y) > body * 0.9))
        .toSorted((a, b) => a - b);
    const rows: HeadRow[] = [];
    let group: number[] = [];

    for (const [index, top] of loose.entries()) {
        group.push(top);

        if (index + 1 === loose.length || loose[index + 1] - top > body * 0.4) {
            if (group.length >= ROW_LETTERS) {
                rows.push({ y: quantile(group, 0.5), slope });
            }

            group = [];
        }
    }

    return rows;
}

/**
 * Finds the rows of writing. The lines of a page share a slope, so each slope is
 * tried and the one that stacks the headlines into the sharpest rows wins.
 */
export function findHeads(page: CleanPage): Heads {
    const runs = straightRuns(page, false);
    const uprights = straightRuns(page, true);
    const lengths = uprights.map(({ from, to }) => to - from);
    const guess = quantile(lengths, 0.6) || page.stroke * 8;
    const spread = Math.max(1, guess * 0.12);
    const stack = (slope: number): Float32Array => {
        const bins = new Float32Array(page.height * 2);

        for (const { from, to, y } of runs) {
            const at = y - ((from + to) / 2) * slope + page.height / 2;

            for (let bin = Math.ceil(at - spread * 2); bin <= at + spread * 2; bin += 1) {
                if (bin >= 0 && bin < bins.length) {
                    bins[bin] += (to - from) * Math.exp(-(((bin - at) / spread) ** 2) / 2);
                }
            }
        }

        return bins;
    };
    let slope = 0;
    let sharpest = -1;

    for (let tried = -0.1; tried <= 0.1001; tried += 0.005) {
        const score = stack(tried).reduce((sum, value) => sum + value * value, 0);

        if (score > sharpest) {
            sharpest = score;
            slope = tried;
        }
    }

    const bins = stack(slope);
    const top = Math.max(...bins);
    const peaks = [...bins.keys()]
        .filter((bin) => bins[bin] > top * 0.12)
        .toSorted((a, b) => bins[b] - bins[a]);
    const rowsApart = (distance: number): HeadRow[] => {
        const rows: HeadRow[] = [];

        for (const bin of peaks) {
            const y = bin - page.height / 2;

            if (rows.every((row) => Math.abs(row.y - y) > distance)) {
                rows.push({ y, slope });
            }
        }

        return rows.toSorted((a, b) => a.y - b.y);
    };
    const rough = rowsApart(guess * 1.25);
    // Strokes of every kind stand upright. Those that hang from a headline, as া
    // does, are the ones a letter tall.
    const hung = uprights
        .filter(({ from, y: x }) =>
            rough.some((row) => Math.abs(from - row.y - x * row.slope) < guess * 0.35),
        )
        .map(({ from, to }) => to - from)
        .filter((length) => length > guess * 0.8);
    const body = hung.length < 2 ? guess : quantile(hung, 0.5);

    const rows = rowsApart(body * 1.25);

    return {
        body,
        runs,
        rows: [...rows, ...rowsWithout(page, rows, slope, body)].toSorted((a, b) => a.y - b.y),
    };
}
