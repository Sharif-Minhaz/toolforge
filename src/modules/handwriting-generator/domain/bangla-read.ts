import type { CleanPage } from "../types";
import { partShape, readWords, type PartShape, type TargetWord } from "./bangla-parts";
import { BANGLA_BODY } from "./constants";
import { findHeads, type Heads } from "./headline";
import {
    averagePrint,
    connected,
    likeness,
    looksAlike,
    middle,
    printOf,
    trusted,
    type Bands,
} from "./prints";
import { relabelPage, type InkLetter, type LettersFound } from "./relabel-page";

/*
 * Reads Bangla writing whose words are known, in three steps that each narrow
 * the next: rows from the headline, words from the gaps, letters from the words.
 * A mistake in one word can then not move the names in another.
 */

/** A connected piece of ink that belongs to one row. */
type Blot = {
    readonly id: number;
    readonly pixels: readonly number[];
    readonly x0: number;
    readonly x1: number;
    readonly y0: number;
    readonly y1: number;
    /** Columns it covers between the headline and the line, or all it has. */
    readonly b0: number;
    readonly b1: number;
};

/** Ink with no gap across it: a word, or a part of one. */
type Chunk = { from: number; to: number; readonly blots: Blot[]; readonly row: number };

type Page = {
    readonly page: CleanPage;
    readonly heads: Heads;
    readonly chunks: readonly Chunk[];
};

const headAt = (heads: Heads, row: number, x: number): number =>
    heads.rows[row].y + x * heads.rows[row].slope;

/**
 * Which row every pixel of ink belongs to, or −1.
 *
 * A stroke that carries the headline of two rows is two strokes that touch: the
 * tail of a ছু running into the curl of the ই below. It is cut between the rows,
 * at the height where the least ink has to be cut.
 */
function rowOfInk(page: CleanPage, heads: Heads): Int16Array {
    const { width, height, labels, stroke } = page;
    const { body, rows, runs } = heads;
    const rowOf = new Int16Array(width * height).fill(-1);
    const carried = new Map<number, Map<number, number>>();

    for (const { from, to, y } of runs) {
        const middle = Math.round((from + to) / 2);
        const row = rows.findIndex((_, at) => Math.abs(headAt(heads, at, middle) - y) < body * 0.4);
        const id = labels[Math.round(y) * width + middle];

        if (row !== -1 && id > 0) {
            const lengths = carried.get(id) ?? new Map<number, number>();

            lengths.set(row, (lengths.get(row) ?? 0) + to - from);
            carried.set(id, lengths);
        }
    }

    const nearest = (x: number, y: number): number => {
        let best = -1;
        let distance = body * 1.6;

        for (const row of rows.keys()) {
            const off = Math.abs(headAt(heads, row, x) + body * 0.45 - y);

            if (off < distance) {
                distance = off;
                best = row;
            }
        }

        return best;
    };

    for (const { id, rect } of page.patches) {
        const own = [...(carried.get(id) ?? [])]
            .filter(([, length]) => length >= stroke * 3)
            .map(([row]) => row)
            .toSorted((a, b) => a - b);
        // Tall enough to reach another row's letters, whether or not it has their headline.
        const centre = rect.x + rect.width / 2;
        const touched = rows
            .map((_, row) => row)
            .filter(
                (row) =>
                    own.includes(row) ||
                    (own.length > 0 &&
                        rect.y < headAt(heads, row, centre) - body * 0.1 &&
                        rect.y + rect.height > headAt(heads, row, centre) + body * 0.8),
            );

        if (touched.length <= 1) {
            const row = touched[0] ?? nearest(centre, rect.y + rect.height / 2);

            for (let y = rect.y; y < rect.y + rect.height; y += 1) {
                for (let x = rect.x; x < rect.x + rect.width; x += 1) {
                    if (labels[y * width + x] === id) {
                        rowOf[y * width + x] = row;
                    }
                }
            }

            continue;
        }

        const cuts = touched.slice(1).map((row, index) => {
            const above = touched[index];
            const first = headAt(heads, above, 0) + body * 1.15;
            const last = headAt(heads, row, 0) - body * 0.15;
            let best = (first + last) / 2;
            let least = Infinity;

            for (let offset = first; offset <= last; offset += 1) {
                let crossed = 0;

                for (let x = rect.x; x < rect.x + rect.width; x += 1) {
                    const y = Math.round(offset + x * rows[row].slope);

                    crossed += y >= 0 && y < height && labels[y * width + x] === id ? 1 : 0;
                }

                const cost = crossed + Math.abs(offset - (first + last) / 2) * 0.05;

                if (cost < least) {
                    least = cost;
                    best = offset;
                }
            }

            return best;
        });

        for (let y = rect.y; y < rect.y + rect.height; y += 1) {
            for (let x = rect.x; x < rect.x + rect.width; x += 1) {
                if (labels[y * width + x] === id) {
                    const level = y - x * rows[touched[0]].slope;
                    const passed = cuts.filter((cut) => level >= cut).length;

                    rowOf[y * width + x] = touched[passed];
                }
            }
        }
    }

    return rowOf;
}

/** Connected ink, where ink of different rows does not connect. */
function findBlots(page: CleanPage, heads: Heads, rowOf: Int16Array): Map<number, Blot[]> {
    const { width, height, stroke } = page;
    const seen = new Uint8Array(rowOf.length);
    const found = new Map<number, Blot[]>();
    let id = 0;

    for (let start = 0; start < rowOf.length; start += 1) {
        const row = rowOf[start];

        if (row === -1 || seen[start] === 1) {
            continue;
        }

        const pixels = [start];
        let x0 = width;
        let x1 = 0;
        let y0 = height;
        let y1 = 0;
        let b0 = width;
        let b1 = -1;

        seen[start] = 1;

        for (let at = 0; at < pixels.length; at += 1) {
            const x = pixels[at] % width;
            const y = (pixels[at] - x) / width;
            const depth = y - headAt(heads, row, x);

            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);

            if (depth > -stroke * 1.5 && depth < heads.body) {
                b0 = Math.min(b0, x);
                b1 = Math.max(b1, x);
            }

            for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
                for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
                    const beside = ny * width + nx;

                    if (rowOf[beside] === row && seen[beside] === 0) {
                        seen[beside] = 1;
                        pixels.push(beside);
                    }
                }
            }
        }

        if (pixels.length >= stroke * stroke * 0.5) {
            const body = b1 === -1 ? { b0: x0, b1: x1 } : { b0, b1 };

            id += 1;
            found.set(row, [...(found.get(row) ?? []), { id, pixels, x0, x1, y0, y1, ...body }]);
        }
    }

    return found;
}

function findChunks(blots: ReadonlyMap<number, readonly Blot[]>): Chunk[] {
    return [...blots.entries()]
        .toSorted(([a], [b]) => a - b)
        .flatMap(([row, own]) => {
            const chunks: Chunk[] = [];

            for (const blot of own.toSorted((a, b) => a.b0 - b.b0)) {
                const last = chunks.at(-1);

                if (last !== undefined && blot.b0 <= last.to + 1) {
                    last.to = Math.max(last.to, blot.b1 + 1);
                    last.blots.push(blot);
                } else {
                    chunks.push({ from: blot.b0, to: blot.b1 + 1, blots: [blot], row });
                }
            }

            return chunks;
        });
}

/** A word may be written in this many separate pieces. */
const MAX_CHUNKS = 9;

/** A word of ink the text does not mention. A whole row of it, such as a printed date, is one mistake. */
const SKIP_CHUNK = 1.1;
const SKIP_ROW = 0.6;
const SKIP_WORD = 1.6;
const LINE_MISMATCH = 1.2;

/** Space a hand leaves between two letters of a word, in letter heights. */
const LETTER_GAP = 0.12;

export function wordWidth(shapes: readonly PartShape[]): number {
    return shapes.reduce((sum, shape) => sum + shape.width + LETTER_GAP, -LETTER_GAP);
}

type Found = { readonly word: number; readonly chunks: readonly Chunk[] };

/** Pairs words with ink by how wide they are, where the gaps fall and where lines begin. */
function matchWords(
    { heads, chunks }: Page,
    words: readonly TargetWord[],
    { scale, shapeOf }: Hand,
): Found[] {
    const unit = heads.body * scale;
    const widths = words.map(({ parts }) => wordWidth(parts.map(shapeOf)) * unit);
    const rows = chunks.length + 1;
    const columns = words.length + 1;
    const cost = new Float32Array(rows * columns).fill(Infinity);
    const steps = new Uint16Array(rows * columns);
    const starts = chunks.map((chunk, index) => chunks[index - 1]?.row !== chunk.row);
    const manyLines = words.filter((word) => word.lineStart).length > 1;

    cost[0] = 0;

    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const here = cost[row * columns + column];
            const reach = (pieces: number, taken: number, added: number) => {
                const index = (row + pieces) * columns + column + taken;

                if (here + added < cost[index]) {
                    cost[index] = here + added;
                    steps[index] = pieces * 2 + taken;
                }
            };

            if (row < chunks.length) {
                const { from, to } = chunks[row];

                // A speck costs less to pass over than something the size of a word.
                reach(1, 0, SKIP_CHUNK * Math.min(1, 0.1 + ((to - from) / unit) * 0.7));

                if (starts[row]) {
                    const next = chunks.findIndex(({ row: other }) => other > chunks[row].row);

                    reach((next === -1 ? chunks.length : next) - row, 0, SKIP_ROW);
                }
            }

            if (column === words.length) {
                continue;
            }

            const word = words[column];

            reach(0, 1, word.mark ? 0.5 : SKIP_WORD);

            let gaps = 0;

            for (let pieces = 1; pieces <= MAX_CHUNKS && row + pieces <= chunks.length; pieces++) {
                const first = chunks[row];
                const last = chunks[row + pieces - 1];

                if (last.row !== first.row) {
                    break;
                }

                if (pieces > 1) {
                    // Wide gaps separate words; a word seldom holds one.
                    const gap = (last.from - chunks[row + pieces - 2].to) / heads.body;

                    gaps += Math.max(0, gap - 0.2) * 2.2;
                }

                const width = last.to - first.from;
                const off = Math.abs(Math.log(width / widths[column]));
                const before = row > 0 && !starts[row] ? first.from - chunks[row - 1].to : Infinity;
                const crowded = Math.max(0, 0.35 - before / heads.body) * (word.mark ? 0.5 : 2);
                const line =
                    manyLines && word.lineStart !== starts[row]
                        ? LINE_MISMATCH * (word.mark || words[column - 1]?.mark ? 0.5 : 1)
                        : 0;

                reach(pieces, 1, off * (word.mark ? 0.6 : 1.5) + gaps + crowded + line);
            }
        }
    }

    const found: Found[] = [];
    let row = chunks.length;
    let column = words.length;

    while (row > 0 || column > 0) {
        const step = steps[row * columns + column];
        const taken = step % 2;
        const pieces = (step - taken) / 2;

        row -= pieces;
        column -= taken;

        if (taken === 1 && pieces > 0) {
            found.push({ word: column, chunks: chunks.slice(row, row + pieces) });
        }
    }

    return found.reverse();
}

type Span = {
    readonly from: number;
    readonly to: number;
    /** Width of the ink inside. */
    readonly ink: number;
    readonly cost: number;
    readonly print: Float32Array;
};

/** What this hand's letters have been seen to be like so far. */
type Hand = {
    /** How wide it writes, against the typefaces the usual widths come from. */
    readonly scale: number;
    readonly shapeOf: (part: string) => PartShape;
    /** The average look of a letter seen several times. */
    readonly prints: ReadonlyMap<string, Float32Array>;
};

/** A letter's print runs from above the headline to below the line. */
const BANDS = 9;
const PRINT_TOP = -0.65;
const PRINT_BOTTOM = 1.35;

/** Ink under the headline in each column of a word, over it, and how much of it stands upright. */
type Profile = {
    readonly left: number;
    readonly width: number;
    readonly head: (x: number) => number;
    readonly under: Float32Array;
    readonly over: Float32Array;
    readonly tall: Float32Array;
    /** Per band of height, the ink in all columns before each one. */
    readonly bands: Bands;
};

/** The headline across one word: its own level ink where it has some, else the row's. */
function headOfWord(heads: Heads, row: number, from: number, to: number) {
    const own = heads.runs.filter(
        (run) =>
            run.to > from &&
            run.from < to &&
            Math.abs(run.y - headAt(heads, row, (run.from + run.to) / 2)) < heads.body * 0.4,
    );
    const length = own.reduce((sum, run) => sum + run.to - run.from, 0);
    const shift =
        length === 0
            ? 0
            : own.reduce(
                  (sum, run) =>
                      sum +
                      (run.y - headAt(heads, row, (run.from + run.to) / 2)) * (run.to - run.from),
                  0,
              ) / length;

    return (x: number) => headAt(heads, row, x) + shift;
}

function profileOf({ page, heads }: Page, chunks: readonly Chunk[]): Profile {
    const left = chunks[0].from;
    const width = chunks[chunks.length - 1].to - left;
    const head = headOfWord(heads, chunks[0].row, left, left + width);
    const under = new Float32Array(width);
    const over = new Float32Array(width);
    const tall = new Float32Array(width);
    const bands = Array.from({ length: BANDS }, () => new Float32Array(width + 1));

    for (const { pixels } of chunks.flatMap((chunk) => chunk.blots)) {
        for (const index of pixels) {
            const x = index % page.width;
            const depth = (index - x) / page.width - head(x);

            if (x < left || x >= left + width) {
                continue;
            }

            const band = Math.floor(
                ((depth / heads.body - PRINT_TOP) / (PRINT_BOTTOM - PRINT_TOP)) * BANDS,
            );

            if (band >= 0 && band < BANDS) {
                bands[band][x - left + 1] += 1;
            }

            if (depth > page.stroke * 0.9) {
                under[x - left] += 1;
                tall[x - left] += depth < heads.body * 1.05 ? 1 : 0;
            } else if (depth < -page.stroke * 0.9) {
                over[x - left] += 1;
            }
        }
    }

    for (const band of bands) {
        for (let x = 0; x < width; x += 1) {
            band[x + 1] += band[x];
        }
    }

    return { left, width, head, under, over, tall, bands };
}

const UPRIGHT_MISSING = 0.8;

/** Share of a letter's height an upright fills, and where it no longer is one. */
const UPRIGHT_TALL = 0.85;
const UPRIGHT_SHORT = 0.55;

const ABOVE_MISSING = 0.5;

/** Ink no wider than this, in letter heights, is one upright stroke and no more. */
const LONE_WIDTH = 0.32;

/** What looking nothing like the other copies of a letter costs. */
const UNLIKE = 2;

/** Counted for a letter with too few copies to compare, so it is neither favoured nor avoided. */
const UNKNOWN_LIKENESS = 0.82;

/** Chooses where each letter of a word begins and ends. */
function cutWord(page: Page, profile: Profile, parts: readonly string[], hand: Hand): Span[] {
    const shapes = parts.map(hand.shapeOf);
    // An upright is judged by being upright. It is too thin for a grid to say more.
    const prints = parts.map((part, index) =>
        shapes[index].upright ? undefined : hand.prints.get(part),
    );
    const { width, under, over, tall } = profile;
    const { stroke } = page.page;
    const { body } = page.heads;
    // This word may be written wider or tighter than the rest.
    const scale = width / (wordWidth(shapes) * body);
    const step = Math.max(1, Math.floor(stroke / 3));
    const stops = Array.from({ length: Math.ceil(width / step) + 1 }, (_, index) =>
        Math.min(width, index * step),
    );
    const firstInk = new Int32Array(width + 1).fill(width);
    const lastInk = new Int32Array(width + 1);
    const overUpTo = new Float32Array(width + 1);

    for (let x = width - 1; x >= 0; x -= 1) {
        firstInk[x] = under[x] > 0 ? x : firstInk[x + 1];
    }

    for (let x = 0; x < width; x += 1) {
        lastInk[x + 1] = under[x] > 0 ? x + 1 : lastInk[x];
        overUpTo[x + 1] = overUpTo[x] + over[x];
    }

    const standing = (from: number, to: number): number => {
        let best = 0;
        const reach = Math.ceil(stroke * 2.4);

        for (let x = from; x < to; x += 1) {
            let sum = 0;

            for (let near = x; near < Math.min(to, x + reach); near += 1) {
                sum += tall[near];
            }

            best = Math.max(best, sum);
        }

        return best / (stroke * body);
    };
    const fit = (letter: number, from: number, to: number): number => {
        const shape = shapes[letter];
        const print = prints[letter];
        const start = firstInk[from];
        const end = lastInk[to];

        if (end <= start) {
            return 3;
        }

        const seen = (end - start) / body;
        let cost = Math.abs(Math.log(Math.max(0.05, seen) / (shape.width * scale))) * 0.8;

        if (shape.upright) {
            // By degrees: the side of a round letter stands too, only not as tall.
            const short = (UPRIGHT_TALL - standing(start, end)) / (UPRIGHT_TALL - UPRIGHT_SHORT);

            cost += UPRIGHT_MISSING * Math.min(1, Math.max(0, short));
        } else if (shape.width > LONE_WIDTH && !shape.hook && seen < LONE_WIDTH) {
            // All there is here is the upright of a া.
            cost += standing(start, end) > 0.7 ? UPRIGHT_MISSING : 0;
        }

        if (shape.above) {
            const slack = Math.round(body * 0.15);
            const ink =
                overUpTo[Math.min(width, end + slack)] - overUpTo[Math.max(0, start - slack)];

            cost += ink < stroke * stroke ? ABOVE_MISSING : 0;
        }

        const like =
            print === undefined
                ? UNKNOWN_LIKENESS
                : likeness(print, printOf(profile.bands, start, end));

        return cost + (1 - like) * UNLIKE;
    };
    const count = shapes.length;
    const best = Array.from({ length: count + 1 }, () =>
        new Float32Array(stops.length).fill(Infinity),
    );
    const from = Array.from({ length: count + 1 }, () => new Int32Array(stops.length));

    best[0][0] = 0;

    for (const [index, shape] of shapes.entries()) {
        const widest = Math.max(stroke * 3, shape.width * scale * body * 2.4);

        for (let end = 1; end < stops.length; end += 1) {
            if (index === count - 1 && end !== stops.length - 1) {
                continue;
            }

            // What the cut goes through: a gap is free, a stroke is not.
            const crossed = stops[end] >= width ? 0 : (under[stops[end]] / stroke) * 0.3;

            for (let start = end - 1; start >= 0; start -= 1) {
                if (stops[end] - stops[start] > widest + stroke * 4) {
                    break;
                }

                if (best[index][start] === Infinity) {
                    continue;
                }

                const total = best[index][start] + fit(index, stops[start], stops[end]) + crossed;

                if (total < best[index + 1][end]) {
                    best[index + 1][end] = total;
                    from[index + 1][end] = start;
                }
            }
        }
    }

    const spans: Span[] = [];
    let end = stops.length - 1;

    if (best[count][end] === Infinity) {
        return [];
    }

    for (let index = count; index > 0; index -= 1) {
        const start = from[index][end];

        spans.push({
            from: stops[start],
            to: stops[end],
            ink: Math.max(1, lastInk[stops[end]] - firstInk[stops[start]]),
            cost: fit(index - 1, stops[start], stops[end]),
            print: printOf(
                profile.bands,
                firstInk[stops[start]],
                Math.max(firstInk[stops[start]] + 1, lastInk[stops[end]]),
            ),
        });
        end = start;
    }

    return spans.reverse();
}

/** Ink mostly inside one letter goes to it whole; only a stroke shared by two is cut. */
const MOSTLY = 0.78;

/** Which letter of a word every pixel of it belongs to. */
function shareInk(
    { page, heads }: Page,
    profile: Profile,
    chunks: readonly Chunk[],
    spans: readonly Span[],
    shapes: readonly PartShape[],
): number[][] {
    const { width, stroke } = page;
    const { left, head } = profile;
    const nearestInk = (
        piece: readonly number[],
        others: readonly { readonly pixels: readonly number[]; readonly letter: number }[],
    ): number | null => {
        let nearest: number | null = null;
        let distance = heads.body * 0.3;

        for (const { pixels, letter } of others) {
            for (const a of pixels) {
                for (let at = 0; at < piece.length; at += 3) {
                    const dx = (a % width) - (piece[at] % width);
                    const dy = Math.floor(a / width) - Math.floor(piece[at] / width);
                    const away = Math.hypot(dx, dy);

                    if (away < distance) {
                        distance = away;
                        nearest = letter;
                    }
                }
            }
        }

        return nearest;
    };
    const shares: number[][] = spans.map(() => []);
    const inSpan = (x: number): number => {
        const at = spans.findIndex((span) => x - left < span.to);

        return at === -1 ? spans.length - 1 : at;
    };
    const line: number[] = [];
    const under: number[] = [];
    const over: number[] = [];

    for (const index of chunks.flatMap((chunk) => chunk.blots).flatMap((blot) => blot.pixels)) {
        const x = index % width;
        const depth = (index - x) / width - head(x);

        (depth > stroke * 0.9 ? under : depth < -stroke * 0.9 ? over : line).push(index);
    }

    const extent = spans.map(() => ({ from: Infinity, to: -Infinity }));
    const give = (letter: number, pixels: readonly number[]) => {
        for (const index of pixels) {
            shares[letter].push(index);
        }
    };

    const inkIn = spans.map(() => 0);

    for (const index of under) {
        inkIn[inSpan(index % width)] += 1;
    }

    const pieces = connected(under, width).toSorted((a, b) => b.length - a.length);
    const placed: { readonly pixels: readonly number[]; readonly letter: number }[] = [];

    /** The part of a ে that runs on under the next letter: low, and joined to it there. */
    const curlsOf = (piece: readonly number[]): Map<number, number> => {
        const owners = new Map<number, number>();
        const low = piece.filter((index) => {
            const x = index % width;

            return (index - x) / width - head(x) > heads.body * 0.62;
        });

        for (const curl of connected(low, width)) {
            const letters = curl.map((index) => inSpan(index % width));
            const first = Math.min(...letters);

            if (shapes[first].hook && Math.max(...letters) === first + 1) {
                const edge = left + spans[first].to + heads.body * 0.5;

                for (const index of curl) {
                    if (index % width < edge) {
                        owners.set(index, first);
                    }
                }
            }
        }

        return owners;
    };

    for (const piece of pieces) {
        const here = inSpan(piece[Math.floor(piece.length / 2)] % width);
        const small = piece.length < stroke * heads.body * 0.4;
        const low = piece.every((index) => {
            const x = index % width;

            return (index - x) / width - head(x) > heads.body * 0.55;
        });

        // A dot is where it should be, under the letter that has one, and a crumb
        // that is most of its letter stays too: that is a letter written faintly.
        if (small && !shapes[here].dotted && piece.length < inkIn[here] * 0.35) {
            // The end of a ে curls under the next letter, and where the pen skipped
            // it lies there alone, closer to that letter than to its own.
            const owner =
                low && here > 0 && shapes[here - 1].hook ? here - 1 : nearestInk(piece, placed);

            if (owner !== null) {
                give(owner, piece);
                continue;
            }
        }

        const counts = spans.map(() => 0);

        for (const index of piece) {
            counts[inSpan(index % width)] += 1;
        }

        const most = counts.indexOf(Math.max(...counts));
        // Never at the price of a letter that would be left with next to nothing.
        const whole =
            counts[most] >= piece.length * MOSTLY &&
            counts.every((count, letter) => letter === most || count < inkIn[letter] * 0.5);

        if (whole) {
            placed.push({ pixels: piece, letter: most });
        }

        const curls = whole ? new Map<number, number>() : curlsOf(piece);

        for (const index of piece) {
            const letter = whole ? most : (curls.get(index) ?? inSpan(index % width));

            shares[letter].push(index);
            extent[letter].from = Math.min(extent[letter].from, index % width);
            extent[letter].to = Math.max(extent[letter].to, index % width);
        }
    }

    for (const piece of connected(over, width)) {
        // Where the stroke leaves the headline says whose it is; where it ends up does not.
        const feet = piece
            .filter((index) => {
                const x = index % width;

                return head(x) - (index - x) / width < stroke * 2.2;
            })
            .map((index) => index % width);
        const from = Math.min(...(feet.length > 0 ? feet : piece.map((index) => index % width)));
        const to = Math.max(...(feet.length > 0 ? feet : piece.map((index) => index % width)));
        const scored = spans.map((_, letter) => {
            const own = extent[letter];
            const away = Math.max(0, own.from - to, from - own.to) / heads.body;

            return away + (shapes[letter].above ? 0 : 0.45);
        });

        const owner = scored.indexOf(Math.min(...scored));
        const own = extent[owner];
        // Only an arch reaches far from its letter. Anything else out there is the
        // tail of a letter in the row above.
        const reach = heads.body * (shapes[owner].upright ? 1.8 : 0.35);

        give(
            owner,
            piece.filter((index) => {
                const x = index % width;

                return (
                    x > own.from - reach &&
                    x < own.to + reach &&
                    head(x) - (index - x) / width < heads.body * 1.15
                );
            }),
        );
    }

    // The headline itself is drawn again when a word is written. A letter keeps
    // only what is over its own ink, not the long tail after a word.
    for (const index of line) {
        const x = index % width;
        const letter = extent.findIndex(
            ({ from, to }) => x >= from - stroke * 0.5 && x <= to + stroke * 0.5,
        );

        if (letter !== -1) {
            shares[letter].push(index);
        }
    }

    return shares;
}

/** Above this a letter does not look like its name, and is left for the reader to judge. */
const DOUBTFUL = 1;

/** How many measurements of a letter outweigh the typefaces its usual width comes from. */
const TRUST = 1.5;

/** Copies of a letter needed before its average look says anything. */
const ENOUGH = 3;

const PASSES = 4;

/**
 * Matches the words several times, each with what the last one learned about this
 * hand: how wide it writes, how wide each letter is, and what each looks like.
 * A letter cut wrongly once is outvoted by its other copies.
 */
function settle(read: Page, words: readonly TargetWord[]): { matched: Found[]; hand: Hand } {
    const { body } = read.heads;
    let hand: Hand = { scale: 1, shapeOf: partShape, prints: new Map() };
    let matched = matchWords(read, words, hand);

    for (let pass = 1; pass < PASSES; pass += 1) {
        const letters = matched.filter(({ word }) => !words[word].mark);
        const { shapeOf } = hand;
        const scale =
            middle(
                letters.map(
                    ({ word, chunks }) =>
                        (chunks[chunks.length - 1].to - chunks[0].from) /
                        (wordWidth(words[word].parts.map(shapeOf)) * body),
                ),
            ) ?? 1;
        const seen = new Map<string, Span[]>();

        for (const { word, chunks } of letters) {
            const { parts } = words[word];

            for (const [index, span] of cutWord(
                read,
                profileOf(read, chunks),
                parts,
                hand,
            ).entries()) {
                seen.set(parts[index], [...(seen.get(parts[index]) ?? []), span]);
            }
        }

        const learned = new Map<string, PartShape>();
        const prints = new Map<string, Float32Array>();

        for (const [part, spans] of seen) {
            const usual = partShape(part);
            const typical = middle(spans.map(({ ink }) => ink / (body * scale))) ?? usual.width;

            learned.set(part, {
                ...usual,
                width: (usual.width * TRUST + typical * spans.length) / (TRUST + spans.length),
            });

            if (spans.length >= ENOUGH) {
                prints.set(part, averagePrint(spans.map(({ print }) => print)));
            }
        }

        hand = { scale, shapeOf: (part) => learned.get(part) ?? partShape(part), prints };
        matched = matchWords(read, words, hand);
    }

    return { matched, hand };
}

/**
 * Whether a letter is as wide as the others of its kind. One that is not was cut
 * in the wrong place, or took the comma after it along.
 */
function fitsWidth(span: Span, shape: PartShape, { page, heads }: Page, hand: Hand): boolean {
    const usual = shape.width * hand.scale * heads.body;

    return Math.abs(span.ink - usual) < Math.max(page.stroke * 1.3, usual * 0.4);
}

/** A letter without the specks beside it and without ink that starts under its line. */
function withoutStrays(
    pixels: readonly number[],
    shape: PartShape,
    { head }: Profile,
    { page, heads }: Page,
): readonly number[] {
    if (shape.dotted) {
        return pixels;
    }

    const kept = connected(pixels, page.width).filter((piece) => {
        const top = Math.min(
            ...piece.map((index) => {
                const x = index % page.width;

                return (index - x) / page.width - head(x);
            }),
        );

        return piece.length > pixels.length * 0.08 && (shape.below || top < heads.body * 0.9);
    });

    return kept.flat();
}

/** Whether an upright runs unbroken from the headline to the line. */
function standsWhole(pixels: readonly number[], { head }: Profile, { page, heads }: Page): boolean {
    const bands = new Uint8Array(10);

    for (const index of pixels) {
        const x = index % page.width;
        const band = Math.floor((((index - x) / page.width - head(x)) / heads.body) * 10);

        if (band >= 0 && band < bands.length) {
            bands[band] = 1;
        }
    }

    // The first tenth is the headline, and not every hand comes down all the way.
    return bands.slice(1, 8).every((inked) => inked === 1);
}

/**
 * Names the letters of a Bangla text in a photo of it.
 *
 * Returns the page with its ink relabelled, one label per letter: a ি arches
 * over the letter after it, so no rectangle could tell the two apart.
 */
export function readBangla(page: CleanPage, transcript: string): LettersFound {
    const words = readWords(transcript);
    const heads = findHeads(page);

    if (words.length === 0 || heads.rows.length === 0) {
        return { page, letters: [] };
    }

    const chunks = findChunks(findBlots(page, heads, rowOfInk(page, heads)));
    const read: Page = { page, heads, chunks };
    const { matched, hand } = settle(read, words);
    const copies = new Map<string, number>();

    for (const part of matched.flatMap(({ word }) => words[word].parts)) {
        copies.set(part, (copies.get(part) ?? 0) + 1);
    }

    const letters: InkLetter[] = [];

    for (const { word, chunks: own } of matched) {
        const { parts } = words[word];
        const shapes = parts.map(hand.shapeOf);
        const profile = profileOf(read, own);
        const spans = cutWord(read, profile, parts, hand);

        if (spans.length === 0) {
            continue;
        }

        const shares = shareInk(read, profile, own, spans, shapes).map((pixels, index) =>
            withoutStrays(pixels, shapes[index], profile, read),
        );
        const sound = trusted(
            spans.map((span, index) => {
                const shape = shapes[index];

                return (
                    fitsWidth(span, shape, read, hand) &&
                    (shape.upright
                        ? standsWhole(shares[index], profile, read)
                        : span.cost < DOUBTFUL &&
                          looksAlike(
                              span.print,
                              copies.get(parts[index]) ?? 0,
                              hand.prints.get(parts[index]),
                          ))
                );
            }),
        );

        for (const [index, pixels] of shares.entries()) {
            if (pixels.length === 0) {
                continue;
            }

            const columns = pixels.map((at) => at % page.width);

            letters.push({
                pixels,
                line: own[0].row,
                wordStart: index === 0,
                label: parts[index],
                use: sound[index],
                guide: {
                    baseline:
                        profile.head((Math.min(...columns) + Math.max(...columns)) / 2) +
                        heads.body,
                    xHeight: heads.body / BANGLA_BODY,
                },
            });
        }
    }

    return relabelPage(page, letters);
}
