import type { CleanPage } from "../types";
import { INK_LEVEL } from "./constants";
import { highest } from "./extent";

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

/** A row of ink this much weaker than the page's typical row is a stain or a stray tail. */
const FAINT_ROW = 0.2;

/**
 * The ink of a page, row by row along the writing's slope; `shift` rows of
 * margin each side. Only pieces the size of writing count: the dark edge of a
 * scan or a shadow is ink from top to bottom and would drown the rows.
 */
function inkProfile(page: CleanPage, slope: number, body: number) {
    const { width, height, data, labels } = page;
    const shift = Math.ceil(Math.abs(slope) * width) + 1;
    const profile = new Float32Array(height + shift * 2);
    const writing = new Set(
        page.patches
            .filter(({ rect }) => rect.height <= body * 3.5 && rect.width <= width * 0.5)
            .map(({ id }) => id),
    );

    for (let index = 0; index < data.length; index += 1) {
        if (data[index] >= INK_LEVEL && writing.has(labels[index])) {
            const x = index % width;
            const row = Math.round((index - x) / width - x * slope) + shift;

            if (row >= 0 && row < profile.length) {
                profile[row] += 1;
            }
        }
    }

    return { profile, shift };
}

function smoothed(values: Float32Array, half: number): Float32Array {
    const out = new Float32Array(values.length);
    let window = 0;

    for (let at = -half; at < values.length + half; at += 1) {
        window += at + half < values.length ? (values[at + half] ?? 0) : 0;
        window -= at - half - 1 >= 0 ? values[at - half - 1] : 0;

        if (at >= 0 && at < values.length) {
            out[at] = window;
        }
    }

    return out;
}

/**
 * The distance from one line of writing to the next: the lag at which the
 * page's ink profile best matches itself. `null` for a page of one line.
 */
function linePitch(profile: Float32Array, body: number): number | null {
    const mean = profile.reduce((sum, value) => sum + value, 0) / profile.length;
    const centred = profile.map((value) => value - mean);
    const energy = centred.reduce((sum, value) => sum + value * value, 0);
    let best: number | null = null;
    let bestScore = 0.15;

    for (
        let lag = Math.round(body * 1.3);
        lag <= Math.min(profile.length / 2, body * 8);
        lag += 1
    ) {
        let sum = 0;

        for (let at = 0; at + lag < centred.length; at += 1) {
            sum += centred[at] * centred[at + lag];
        }

        const score = energy <= 0 ? 0 : sum / energy;

        // The first strong repeat, not the strongest: two lines further on
        // repeats nearly as well.
        if (score > bestScore) {
            bestScore = score;
            best = lag;
        } else if (best !== null && score < bestScore * 0.7) {
            break;
        }
    }

    return best;
}

/** The middles of the bands of ink down the page, one per line of writing. */
function inkBands(page: CleanPage, slope: number, body: number) {
    const { profile, shift } = inkProfile(page, slope, body);
    const smooth = smoothed(profile, Math.max(1, Math.round(body * 0.25)));
    const pitch = linePitch(smooth, body) ?? body * 2.5;
    const peaks = [...smooth.keys()]
        .filter((row) => smooth[row] > 0)
        .toSorted((a, b) => smooth[b] - smooth[a]);
    const chosen: number[] = [];

    for (const row of peaks) {
        if (chosen.every((other) => Math.abs(other - row) > pitch * 0.6)) {
            chosen.push(row);
        }
    }

    const typical = quantile(
        chosen.map((row) => smooth[row]),
        0.5,
    );
    const middles = chosen.filter((row) => smooth[row] >= typical * FAINT_ROW);

    return { pitch, profile, shift, middles: middles.toSorted((a, b) => a - b) };
}

/**
 * One headline for each band of ink.
 *
 * A row is found wherever level strokes stack up, and in a hand whose letters
 * end in level strokes (ে, ব, the foot of a digit) the bottoms of a line stack
 * up too, half a line below its headline. Each band of ink holds one line of
 * writing, so of the rows found in a band only the one with the most headline
 * is its headline, and a band with none gets one where its ink is densest in
 * its upper part, which is where the drawn pieces of headline lie.
 */
function oneRowPerBand(
    page: CleanPage,
    found: readonly HeadRow[],
    strength: (row: HeadRow) => number,
    slope: number,
    body: number,
): HeadRow[] {
    const { pitch, profile, shift, middles } = inkBands(page, slope, body);

    return middles.map((band) => {
        const middle = band - shift;
        const inside = found.filter(
            ({ y }) => y >= middle - pitch * 0.55 && y <= middle + pitch * 0.05,
        );

        if (inside.length > 0) {
            return inside.reduce((best, row) =>
                strength(row) > strength(best) ||
                (strength(row) === strength(best) &&
                    Math.abs(row.y - (middle - body / 2)) < Math.abs(best.y - (middle - body / 2)))
                    ? row
                    : best,
            );
        }

        let y = middle - body / 2;
        let densest = -1;

        for (
            let row = Math.max(0, Math.round(band - body * 0.85));
            row <= Math.round(band - body * 0.15);
            row += 1
        ) {
            if (profile[row] > densest) {
                densest = profile[row];
                y = row - shift;
            }
        }

        return { y, slope };
    });
}

/** Rows of `extra` that are not within most of a body of a row already known. */
function besides(known: readonly HeadRow[], extra: readonly HeadRow[], body: number): HeadRow[] {
    const rows = [...known];

    for (const row of extra) {
        if (rows.every(({ y }) => Math.abs(y - row.y) > body * 0.9)) {
            rows.push(row);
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
    const top = highest(bins);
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

    const found = besides(rows, rowsWithout(page, rows, slope, body), body);
    const strength = ({ y }: HeadRow) => bins[Math.round(y + page.height / 2)] ?? 0;

    return {
        body,
        runs,
        rows: oneRowPerBand(page, found, strength, slope, body).toSorted((a, b) => a.y - b.y),
    };
}
