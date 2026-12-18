import { INK_LEVEL } from "./constants";
import { highest, lowest } from "./extent";

/** A printed line crosses at least this much of the page. */
const MIN_LENGTH = 0.3;

/** And this much of the other side, or the strokes of a photo one line high would count. */
const MIN_LENGTH_ACROSS = 0.15;

/** What a gap costs a line, per pixel: a faint rule may break, two words may not join into one. */
const GAP_COST = 4;

/** Stretches a line is followed in. A bent page drifts, but not within one of them. */
const WINDOWS = 24;

/** How far a line's middle may move from one stretch to the next, in pixels. */
const DRIFT = 3;

/** Lines further from the notebook's spacing than this share of it are not the notebook's. */
const PITCH_TOLERANCE = 0.06;

/** With fewer lines than this there is no spacing to compare against. */
const MIN_LINES_FOR_PITCH = 3;

/**
 * Without a spacing to check, a line must run this share of the page. A rule
 * runs edge to edge; the tops of a row of letters line up for half of it at most.
 */
const LONE_LINE_SHARE = 0.6;

/**
 * What an empty place in a spacing costs it, against a full-length line found.
 * Without it a spacing a quarter as wide wins, because it takes in the rows of
 * letters too: four places for every rule, most of them empty.
 */
const MISSING_COST = 0.5;

/**
 * Erases the notebook's own printed lines, in both directions.
 *
 * Found in two steps. First every thin run of ink that can be followed a long
 * way, never stepping more than a pixel sideways, is a candidate. That is
 * generous on purpose: a pen stroke as thin as the rule and touching it can be
 * followed too, and on real notebooks that took the bottoms off `o e a u`.
 *
 * So, second, the candidates are gathered into lines and only what lies on a
 * line is erased: its middle is followed stretch by stretch (a page bends a
 * little), a rule is evenly spaced from its neighbours where there are enough
 * of them to tell (an underline is not), and the band erased is the line's own
 * thickness. A stroke that leaves the line stays, and a stroke that crosses it
 * is thick there and stays too.
 */
export function removeRules(ink: Uint8ClampedArray, width: number, height: number): void {
    removeAlong(ink, { along: width, across: height, step: 1, side: width, spaced: true });
    // Margins are one or two lines, so there is no spacing to check.
    removeAlong(ink, { along: height, across: width, step: width, side: 1, spaced: false });
}

type Direction = {
    readonly along: number;
    readonly across: number;
    /** Index distance of one step along the line, and of one step to its side. */
    readonly step: number;
    readonly side: number;
    /** Whether lines in this direction repeat at one spacing, as ruled lines do. */
    readonly spaced: boolean;
};

/** A printed line: its middle in each stretch (`NaN` where it was not seen), and its thickness. */
type Track = {
    readonly middles: Float32Array;
    readonly half: number;
    /** Where it is at the middle of the page, for the spacing check. */
    readonly at: number;
    /** The share of the page it was seen along. */
    readonly share: number;
};

function thinRuns(ink: Uint8ClampedArray, maxThickness: number, direction: Direction) {
    const { along, across, step, side } = direction;
    const thin = new Uint8Array(ink.length);

    for (let a = 0; a < along; a += 1) {
        let run = 0;

        for (let c = 0; c <= across; c += 1) {
            if (c < across && ink[a * step + c * side] >= INK_LEVEL) {
                run += 1;
                continue;
            }

            for (let back = 1; back <= run && run <= maxThickness; back += 1) {
                thin[a * step + (c - back) * side] = 1;
            }

            run = 0;
        }
    }

    return thin;
}

/** Thin pixels that can be followed far enough to be part of a printed line. */
function candidatesOf(ink: Uint8ClampedArray, thin: Uint8Array, direction: Direction): Uint8Array {
    const { along, across, step, side } = direction;
    const follow = (reverse: boolean): Float32Array => {
        const score = new Float32Array(ink.length);

        for (let moved = 0; moved < along; moved += 1) {
            const a = reverse ? along - 1 - moved : moved;
            const before = reverse ? a + 1 : a - 1;

            for (let c = 0; c < across; c += 1) {
                let best = 0;

                if (moved > 0) {
                    for (let n = Math.max(0, c - 1); n <= Math.min(across - 1, c + 1); n += 1) {
                        best = Math.max(best, score[before * step + n * side]);
                    }
                }

                const index = a * step + c * side;

                score[index] =
                    thin[index] === 1
                        ? best + 1
                        : ink[index] >= INK_LEVEL
                          ? best
                          : Math.max(0, best - GAP_COST);
            }
        }

        return score;
    };

    const ahead = follow(false);
    const behind = follow(true);
    const needed = Math.max(along * MIN_LENGTH, across * MIN_LENGTH_ACROSS);
    const candidates = new Uint8Array(ink.length);

    for (let index = 0; index < ink.length; index += 1) {
        candidates[index] = thin[index] === 1 && ahead[index] + behind[index] - 1 >= needed ? 1 : 0;
    }

    return candidates;
}

/** Candidates per position across the page, in one stretch along it. */
function countsIn(candidates: Uint8Array, direction: Direction, from: number, to: number) {
    const { across, step, side } = direction;
    const counts = new Float32Array(across);

    for (let a = from; a < to; a += 1) {
        for (let c = 0; c < across; c += 1) {
            counts[c] += candidates[a * step + c * side];
        }
    }

    return counts;
}

/** The weighted middle of the counts within `reach` of `near`, or `NaN` if there are too few. */
function middleNear(counts: Float32Array, near: number, reach: number, least: number): number {
    let sum = 0;
    let weight = 0;

    for (
        let c = Math.max(0, Math.round(near - reach));
        c <= Math.min(counts.length - 1, Math.round(near + reach));
        c += 1
    ) {
        sum += c * counts[c];
        weight += counts[c];
    }

    return weight >= least ? sum / weight : Number.NaN;
}

function findTracks(candidates: Uint8Array, maxThickness: number, direction: Direction): Track[] {
    const { along } = direction;
    const size = Math.max(1, Math.ceil(along / WINDOWS));
    const windows = Math.ceil(along / size);
    const perWindow = Array.from({ length: windows }, (_, window) =>
        countsIn(candidates, direction, window * size, Math.min(along, (window + 1) * size)),
    );
    const total = new Float32Array(direction.across);

    for (const counts of perWindow) {
        counts.forEach((count, c) => {
            total[c] += count;
        });
    }

    // Where a line is, the whole page's candidates pile up within its thickness.
    const reach = maxThickness + DRIFT;
    const least = along * MIN_LENGTH * 0.5;
    const seeds: number[] = [];

    for (let c = 0; c < total.length; c += 1) {
        let sum = 0;
        let isPeak = true;

        for (let n = Math.max(0, c - reach); n <= Math.min(total.length - 1, c + reach); n += 1) {
            sum += total[n];
            isPeak &&= total[n] <= total[c] && (total[n] < total[c] || n >= c);
        }

        if (isPeak && sum >= least) {
            seeds.push(c);
        }
    }

    const leastPerWindow = Math.max(2, size * 0.25);

    return seeds.flatMap((seed) => {
        const middles = new Float32Array(windows).fill(Number.NaN);
        const strongest = perWindow.reduce(
            (best, counts, window) => (counts[seed] > perWindow[best][seed] ? window : best),
            0,
        );

        // From where the line is clearest, out to both ends, letting it drift.
        for (const direction of [1, -1]) {
            let near = seed;

            for (
                let window = direction === 1 ? strongest : strongest - 1;
                window >= 0 && window < windows;
                window += direction
            ) {
                const middle = middleNear(perWindow[window], near, DRIFT + 1, leastPerWindow);

                middles[window] = middle;
                near = Number.isNaN(middle) ? near : middle;
            }
        }

        const seen = middles.filter((middle) => !Number.isNaN(middle)).length;

        if (seen * size < along * MIN_LENGTH) {
            return [];
        }

        return [
            {
                middles,
                half: maxThickness / 2,
                at: middleAt(middles, along / 2, size),
                share: seen / windows,
            },
        ];
    });
}

/** Where a track is at one point along, between the middles of the stretches either side. */
function middleAt(middles: Float32Array, a: number, size: number): number {
    const position = a / size - 0.5;
    let before = Math.floor(position);
    let after = before + 1;

    while (before >= 0 && Number.isNaN(middles[before])) {
        before -= 1;
    }

    while (after < middles.length && Number.isNaN(middles[after])) {
        after += 1;
    }

    if (before < 0 && after >= middles.length) {
        return Number.NaN;
    }

    if (before < 0) {
        return middles[after];
    }

    if (after >= middles.length) {
        return middles[before];
    }

    const share = (position - before) / (after - before);

    return middles[before] * (1 - share) + middles[after] * share;
}

/**
 * The tracks that keep the notebook's spacing.
 *
 * Writing makes tracks of its own: the tops of a row of letters, and its
 * bottoms, line up across half the page. So the spacing is not the middle gap
 * of all of them; it is the one that the most line, weighted by length, keeps
 * to. A track between two rules, or off the spacing, is writing, or somebody's
 * underline. Each accepted rule becomes the start of the next step, so a
 * spacing that narrows up the page, as a photo taken at an angle has, is
 * followed.
 */
function notebookLines(tracks: readonly Track[], maxThickness: number): Track[] {
    const ordered = tracks.filter(({ at }) => !Number.isNaN(at)).toSorted((a, b) => a.at - b.at);
    const alone = () => ordered.filter(({ share }) => share >= LONE_LINE_SHARE);

    if (ordered.length < MIN_LINES_FOR_PITCH) {
        return alone();
    }

    let best: readonly Track[] = [];
    let bestScore = 0;

    for (let first = 0; first < ordered.length; first += 1) {
        for (let second = first + 1; second < ordered.length; second += 1) {
            for (let times = 1; times <= 4; times += 1) {
                const pitch = (ordered[second].at - ordered[first].at) / times;

                if (pitch < maxThickness * 4) {
                    continue;
                }

                const members = chain(ordered, first, pitch);
                const ends = members.map(({ at }) => at);
                const places = Math.round((highest(ends) - lowest(ends)) / pitch) + 1;
                const score =
                    members.reduce((sum, { share }) => sum + share, 0) -
                    (places - members.length) * MISSING_COST;

                if (score > bestScore) {
                    bestScore = score;
                    best = members;
                }
            }
        }
    }

    return best.length >= MIN_LINES_FOR_PITCH ? [...best] : alone();
}

/** The tracks reached from `anchor` in steps of about `pitch`, up and down. */
function chain(ordered: readonly Track[], anchor: number, pitch: number): Track[] {
    const members = [ordered[anchor]];

    for (const way of [1, -1]) {
        let last = ordered[anchor].at;

        for (let index = anchor + way; index >= 0 && index < ordered.length; index += way) {
            const gap = (ordered[index].at - last) * way;
            const times = Math.round(gap / pitch);

            if (
                times >= 1 &&
                times <= 4 &&
                Math.abs(gap - times * pitch) <= pitch * PITCH_TOLERANCE
            ) {
                members.push(ordered[index]);
                last = ordered[index].at;
            }
        }
    }

    return members;
}

/** How thick the line really is where it is seen, from its thin runs across. */
function thicknessOf(
    track: Track,
    thin: Uint8Array,
    direction: Direction,
    size: number,
    maxThickness: number,
): number {
    const { along, across, step, side } = direction;
    const runs: number[] = [];

    for (let a = 0; a < along; a += Math.max(1, Math.floor(size / 4))) {
        const middle = middleAt(track.middles, a, size);

        if (Number.isNaN(middle)) {
            continue;
        }

        const centre = Math.round(middle);
        let run = 0;

        for (let c = centre - maxThickness; c <= centre + maxThickness; c += 1) {
            if (c >= 0 && c < across && thin[a * step + c * side] === 1) {
                run += 1;
            }
        }

        if (run > 0) {
            runs.push(run);
        }
    }

    return runs.length === 0 ? maxThickness : runs.toSorted((a, b) => a - b)[runs.length >> 1];
}

function removeAlong(ink: Uint8ClampedArray, direction: Direction): void {
    const { along, across, step, side, spaced } = direction;
    const maxThickness = Math.max(4, Math.round(along / 300));
    const thin = thinRuns(ink, maxThickness, direction);
    const candidates = candidatesOf(ink, thin, direction);
    const size = Math.max(1, Math.ceil(along / WINDOWS));
    const found = findTracks(candidates, maxThickness, direction);
    const tracks = spaced
        ? notebookLines(found, maxThickness)
        : found.filter(({ share }) => share >= LONE_LINE_SHARE);

    for (const track of tracks) {
        const half = thicknessOf(track, thin, direction, size, maxThickness) / 2 + 0.75;

        for (let a = 0; a < along; a += 1) {
            const middle = middleAt(track.middles, a, size);

            if (Number.isNaN(middle)) {
                continue;
            }

            for (let c = Math.ceil(middle - half); c <= Math.floor(middle + half); c += 1) {
                const index = a * step + c * side;

                // Only the thin ink of the line: a stroke crossing it is thick here.
                if (c < 0 || c >= across || thin[index] === 0) {
                    continue;
                }

                ink[index] = 0;

                // The rule's soft edge, unless it already belongs to a letter.
                for (const next of [c - 1, c + 1]) {
                    const beside = a * step + next * side;

                    if (next >= 0 && next < across && ink[beside] < INK_LEVEL) {
                        ink[beside] = 0;
                    }
                }
            }
        }
    }
}
