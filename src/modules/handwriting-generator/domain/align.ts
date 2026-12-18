import type { CleanPage, Letter, Segment } from "../types";
import { BANGLA_BODY } from "./constants";
import { guessMetrics, measureLines, type LineMetrics } from "./metrics";
import { cutSegment, joinSegments, segmentPage, unionRect } from "./segment";
import { isBangla, piecesOf, shapeOf, splitUnits, type UnitShape } from "./units";

/** At most this many letters joined by one unbroken stroke, and pieces in one letter. */
const MAX_JOINED = 8;
const MAX_PIECES = 4;

const SKIP_INK = 1.1;
const SKIP_LETTER = 1.3;
/** Leaving out a whole word is one mistake, so after its first letter the rest cost little. */
const SKIP_REST = 0.2;
const MAX_SKIP = 60;
const EXTRA_PIECE = 0.4;
const FEWER_PIECES = 0.05;
const EXTRA_JOINED = 0.3;
const WORD_MISMATCH = 0.5;

/** Past this a piece of ink does not look like the letter it was matched with. */
const DOUBTFUL = 1.15;

type Target = {
    readonly unit: string;
    readonly shape: UnitShape;
    readonly pieces: number;
    readonly wordStart: boolean;
};

export function readTranscript(text: string): Target[] {
    return text
        .split(/\s+/u)
        .filter((word) => word !== "")
        .flatMap((word) =>
            splitUnits(word).map((unit, index) => ({
                unit,
                shape: shapeOf(unit, BANGLA_BODY),
                pieces: piecesOf(unit),
                wordStart: index === 0,
            })),
        );
}

function measuredShape(segment: Segment, line: LineMetrics): UnitShape {
    const { rect } = segment;

    return {
        top: (line.baseline - rect.y) / line.xHeight,
        bottom: (line.baseline - rect.y - rect.height) / line.xHeight,
        width: rect.width / line.xHeight,
    };
}

/** A step is stored as one number; both halves stay below this. */
const STEP_BASE = 64;

/** For each place at the start of a word, how far the next word is; 1 anywhere else. */
function lengthsToNextWord(items: readonly { readonly wordStart: boolean }[]): number[] {
    return items.map(({ wordStart }, index) => {
        let length = 1;

        while (
            wordStart &&
            length < MAX_SKIP &&
            index + length < items.length &&
            !items[index + length].wordStart
        ) {
            length += 1;
        }

        return length;
    });
}

/** How unlike two outlines are. 0 is a perfect fit; about 1 is the wrong letter. */
export function shapeDistance(seen: UnitShape, expected: UnitShape): number {
    return (
        0.45 * Math.abs(seen.top - expected.top) +
        0.45 * Math.abs(seen.bottom - expected.bottom) +
        0.4 * Math.abs(Math.log(Math.max(0.05, seen.width) / expected.width))
    );
}

function joinedShape(shapes: readonly UnitShape[]): UnitShape {
    return {
        top: Math.max(...shapes.map((shape) => shape.top)),
        bottom: Math.min(...shapes.map((shape) => shape.bottom)),
        width: shapes.reduce((sum, shape) => sum + shape.width, 0) + (shapes.length - 1) * 0.12,
    };
}

/**
 * Joined writing is narrower than the same letters apart, but not by half. Ink
 * narrower than that is one letter, and the rest of the word is not in the photo.
 */
const MIN_JOINED_WIDTH = 0.55;

/** What one step of the match used up. `0` on one side means the other was skipped. */
type Step = { readonly pieces: number; readonly letters: number };

/**
 * Lines the ink up with what the reader says it spells.
 *
 * The cheapest path through a grid of pieces against letters, the same idea a
 * text diff uses. A letter can be two pieces (an i whose dot drifted), a piece
 * can be several letters (joined writing), and either can be skipped (a blot,
 * a word left out), so one mistake does not shift everything after it.
 */
function bestPath(
    segments: readonly Segment[],
    targets: readonly Target[],
    lines: readonly LineMetrics[],
): { readonly path: readonly Step[]; readonly cost: number } {
    const rows = segments.length + 1;
    const columns = targets.length + 1;
    const cost = new Float32Array(rows * columns).fill(Infinity);
    const steps = new Uint16Array(rows * columns);
    const wordLength = lengthsToNextWord(targets);
    const inkLength = lengthsToNextWord(segments);
    // Shapes of 1 to MAX_JOINED letters starting at each place, within one word.
    const joined = targets.map((_, start) => {
        const shapes: UnitShape[] = [];

        for (let end = start; end < Math.min(targets.length, start + MAX_JOINED); end += 1) {
            if (end > start && targets[end].wordStart) {
                break;
            }

            shapes.push(joinedShape(targets.slice(start, end + 1).map((item) => item.shape)));
        }

        return shapes;
    });
    const gathered = segments.map((segment, start) => {
        const shapes: UnitShape[] = [];
        let rect = segment.rect;

        for (let end = start; end < Math.min(segments.length, start + MAX_PIECES); end += 1) {
            if (end > start && segments[end].wordStart) {
                break;
            }

            rect = unionRect(rect, segments[end].rect);
            shapes.push(measuredShape({ ...segment, rect }, lines[segment.line]));
        }

        return shapes;
    });

    cost[0] = 0;

    const reach = (row: number, column: number, value: number, pieces: number, letters: number) => {
        const index = row * columns + column;

        if (value < cost[index]) {
            cost[index] = value;
            steps[index] = pieces * STEP_BASE + letters;
        }
    };

    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const here = cost[row * columns + column];

            if (row < segments.length) {
                reach(row + 1, column, here + SKIP_INK, 1, 0);
                reach(
                    row + inkLength[row],
                    column,
                    here + SKIP_INK + (inkLength[row] - 1) * SKIP_REST,
                    inkLength[row],
                    0,
                );
            }

            if (column < targets.length) {
                reach(row, column + 1, here + SKIP_LETTER, 0, 1);
                reach(
                    row,
                    column + wordLength[column],
                    here + SKIP_LETTER + (wordLength[column] - 1) * SKIP_REST,
                    0,
                    wordLength[column],
                );
            }

            if (row >= segments.length || column >= targets.length) {
                continue;
            }

            const breaks =
                segments[row].wordStart === targets[column].wordStart ? 0 : WORD_MISMATCH;

            for (const [extra, seen] of gathered[row].entries()) {
                const over = extra + 1 - targets[column].pieces;

                reach(
                    row + extra + 1,
                    column + 1,
                    here +
                        breaks +
                        shapeDistance(seen, targets[column].shape) +
                        (over > 0 ? over * EXTRA_PIECE : -over * FEWER_PIECES),
                    extra + 1,
                    1,
                );
            }

            for (const [extra, shape] of joined[column].entries()) {
                if (extra > 0 && gathered[row][0].width > shape.width * MIN_JOINED_WIDTH) {
                    reach(
                        row + 1,
                        column + extra + 1,
                        here +
                            breaks +
                            shapeDistance(gathered[row][0], shape) +
                            extra * EXTRA_JOINED,
                        1,
                        extra + 1,
                    );
                }
            }
        }
    }

    const path: Step[] = [];
    let row = segments.length;
    let column = targets.length;

    while (row > 0 || column > 0) {
        const step = steps[row * columns + column];
        const pieces = Math.floor(step / STEP_BASE);
        const letters = step % STEP_BASE;

        path.push({ pieces, letters });
        row -= pieces;
        column -= letters;
    }

    return { path: path.reverse(), cost: cost[cost.length - 1] };
}

/** Whether a letter looks enough like its label to be written with. */
export function looksRight(letter: Letter, line: LineMetrics): boolean {
    return (
        letter.label !== "" &&
        shapeDistance(measuredShape(letter, line), shapeOf(letter.label, BANGLA_BODY)) < DOUBTFUL
    );
}

/** Turns off every letter whose outline contradicts its label. The reader can turn it back on. */
export function vetLetters(letters: readonly Letter[]): Letter[] {
    const lines = measureLines(letters, isMostlyBangla(letters.map((letter) => letter.label)));

    return letters.map((letter) => ({ ...letter, use: looksRight(letter, lines[letter.line]) }));
}

export function isMostlyBangla(units: readonly string[]): boolean {
    const bangla = units.filter(isBangla).length;

    return bangla * 2 > units.filter((unit) => /\p{L}/u.test(unit)).length;
}

/** A letter the path found. `whole` when the pen lifted on both sides of it. */
type TracedLetter = { readonly letter: Letter; readonly whole: boolean };

/** A word of the transcript with the letters of it that were found. */
export type TracedWord = {
    readonly units: readonly string[];
    readonly letters: readonly TracedLetter[];
};

/** The letters a path spells, cut and joined as it says, and the word each is in. */
function lettersAlong(
    page: CleanPage,
    segments: readonly Segment[],
    targets: readonly Target[],
    path: readonly Step[],
): (TracedLetter & { readonly target: number | null })[] {
    const letters: (TracedLetter & { readonly target: number | null })[] = [];
    let row = 0;
    let column = 0;

    for (const { pieces, letters: count } of path) {
        const used = segments.slice(row, row + pieces);
        const units = targets.slice(column, column + count);
        const target = column;

        row += pieces;
        column += count;

        if (used.length === 0) {
            continue;
        }

        if (units.length === 0) {
            for (const segment of used) {
                letters.push({
                    letter: { ...segment, label: "", use: false },
                    whole: false,
                    target: null,
                });
            }

            continue;
        }

        if (units.length === 1) {
            letters.push({
                letter: { ...used.reduce(joinSegments), label: units[0].unit, use: false },
                whole: true,
                target,
            });
            continue;
        }

        const cut = cutSegment(
            page,
            used[0],
            units.map(({ shape }) => shape.width),
        );

        for (const [index, segment] of cut.entries()) {
            letters.push({
                letter: { ...segment, label: units[index].unit, use: false },
                whole: false,
                target: target + index,
            });
        }
    }

    return letters;
}

/**
 * The path, found one line of text against one row of ink when the page has as
 * many rows as the text has lines, so a misread word cannot slide the letters of
 * every line after it. Otherwise one path over the whole page.
 *
 * The rows' paths join into one path over the page, because the segments come
 * row by row and the targets line by line.
 */
function pathByLines(
    segments: readonly Segment[],
    targets: readonly Target[],
    perLine: readonly number[],
    lines: readonly LineMetrics[],
): { readonly path: readonly Step[]; readonly cost: number } {
    const rows: Segment[][] = [];

    for (const segment of segments) {
        if (rows.length === 0 || rows[rows.length - 1][0].line !== segment.line) {
            rows.push([]);
        }

        rows[rows.length - 1].push(segment);
    }

    if (rows.length !== perLine.length || rows.length < 2) {
        return bestPath(segments, targets, lines);
    }

    const path: Step[] = [];
    let cost = 0;
    let from = 0;

    for (const [index, row] of rows.entries()) {
        const found = bestPath(row, targets.slice(from, from + perLine[index]), lines);

        // A row its line cannot be spelt along was not that line after all.
        if (!Number.isFinite(found.cost)) {
            return bestPath(segments, targets, lines);
        }

        path.push(...found.path);
        cost += found.cost;
        from += perLine[index];
    }

    return { path, cost };
}

/**
 * An "x" as a share of the height most pieces of ink have. Where the pen lifts
 * after every letter that is 1. Where it runs on, a piece is a word, and as tall
 * as the tallest letter in it.
 */
const X_SHARES = [1, 0.55];

/**
 * Names every piece of ink from the text the reader says is in the photo.
 *
 * Matched twice. The first pass has to guess how tall an "x" is, keeps the guess
 * that fits best, and gets a line of capitals wrong; its answer is right often enough to measure the lines
 * properly, and the second pass uses that.
 */
export function traceTranscript(
    page: CleanPage,
    transcript: string,
): {
    readonly letters: readonly Letter[];
    readonly words: readonly TracedWord[];
    /** Ink the transcript does not mention. */
    readonly rest: readonly Letter[];
} {
    const segments = segmentPage(page);
    const targets = readTranscript(transcript);

    if (segments.length === 0 || targets.length === 0) {
        return { letters: [], words: [], rest: [] };
    }

    const perLine = transcript
        .split("\n")
        .map((line) => readTranscript(line).length)
        .filter((count) => count > 0);
    const guesses = guessMetrics(segments, false);
    const [{ path }] = X_SHARES.map((share) =>
        pathByLines(
            segments,
            targets,
            perLine,
            guesses.map(({ baseline, xHeight }) => ({ baseline, xHeight: xHeight * share })),
        ),
    ).toSorted((a, b) => a.cost - b.cost);
    const first = lettersAlong(page, segments, targets, path).map(({ letter }) => letter);
    const lines = measureLines(first, false);
    const traced = lettersAlong(
        page,
        segments,
        targets,
        pathByLines(segments, targets, perLine, lines).path,
    );
    const letters = vetLetters(traced.map(({ letter }) => letter));
    const words: { units: string[]; letters: TracedLetter[] }[] = [];
    const wordOf: number[] = [];

    for (const { unit, wordStart } of targets) {
        if (wordStart) {
            words.push({ units: [], letters: [] });
        }

        words[words.length - 1].units.push(unit);
        wordOf.push(words.length - 1);
    }

    for (const [index, { target, whole }] of traced.entries()) {
        if (target !== null) {
            words[wordOf[target]].letters.push({ letter: letters[index], whole });
        }
    }

    return {
        letters,
        words: words.filter((word) => word.letters.length > 0),
        rest: letters.filter((_, index) => traced[index].target === null),
    };
}
