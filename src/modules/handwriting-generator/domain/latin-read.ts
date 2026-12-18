import type { CleanPage, Letter } from "../types";
import { traceTranscript, type TracedWord } from "./align";
import { INK_LEVEL } from "./constants";
import { highest, lowest } from "./extent";
import { measureLines, type LineMetrics } from "./metrics";
import {
    averagePrint,
    consensusOf,
    bandsOf,
    connected,
    likeness,
    looksAlike,
    middle,
    printOf,
    trusted,
    type Bands,
} from "./prints";
import { relabelPage, type InkLetter, type LettersFound } from "./relabel-page";
import { plainUnit, shapeOf, type UnitShape } from "./units";

/*
 * Cuts joined English writing. `align.ts` says which words are where and is seldom
 * wrong; where it puts the cuts inside a joined word is a guess from typical
 * widths. Here they are placed again by what this hand's letters look like, learned
 * first from the letters that stand alone and then from each round of cuts.
 */

/** Heights are in x-heights over the writing line. Between these two lies the body of every letter. */
const BODY_TOP = 1.2;
const BODY_BOTTOM = -0.22;

/** A letter's print runs from the tail of a "g" to the top of an "l". */
const BANDS = 12;
const PRINT_TOP = 1.95;
const PRINT_BOTTOM = -0.85;

const PASSES = 5;

/** Copies of a letter needed before its average look says anything. */
const ENOUGH = 2;

/** How many measurements of a letter outweigh the shape letters usually have. */
const TRUST = 1;

/**
 * How much wider or narrower than the rest of a hand one letter of it may be.
 * Letters about as wide as an "n" are the ones mistaken for each other's parts; an
 * "l" with a long foot, or the bar of a "T", is really that wide.
 */
const ODD_WIDTH = 1.3;
const ODD_WIDTH_OF_OTHERS = 2.2;

const UNLIKE = 2.4;
const UNKNOWN_LIKENESS = 0.8;

/** Above this a letter does not look like its name, and is left for the reader to judge. */
const DOUBTFUL = 1.05;

/**
 * How much further than the fixed bars a cut may stray when the photo's other
 * copies of the letter vouch for it.
 */
const LOOSE = 1.6;

/** A word that lost more of its letters than this was matched with the wrong ink. */
const MIN_FOUND = 0.6;

/** What is known of a hand so far. */
type Hand = {
    readonly shapes: ReadonlyMap<string, UnitShape>;
    readonly prints: ReadonlyMap<string, Float32Array>;
};

type Features = {
    readonly from: number;
    readonly to: number;
    readonly shape: UnitShape;
    readonly print: Float32Array;
};

/** The ink of one word, measured once and cut many times. */
type Word = {
    readonly units: readonly string[];
    readonly line: LineMetrics;
    readonly lineIndex: number;
    readonly left: number;
    readonly width: number;
    /** Dots of i and j, which float free of the letter they belong to. */
    readonly dots: readonly (readonly number[])[];
    readonly body: readonly number[];
    readonly above: readonly number[];
    readonly below: readonly number[];
    /** Ink of the body in each column. */
    readonly ink: Float32Array;
    /** How high and how low the letter standing in each column reaches. */
    readonly tops: Float32Array;
    readonly bottoms: Float32Array;
    readonly bands: Bands;
    readonly step: number;
    /** The same stretch of a word is looked at for several letters, in every round. */
    readonly seen: Map<number, Features | null>;
};

type Span = Features & { readonly cost: number; readonly start: number; readonly end: number };

/** An i without its dot, which is put back afterwards. */
function usualShape(unit: string): UnitShape {
    const shape = shapeOf(unit, 1);

    return /^[ij]$/.test(unit) ? { ...shape, top: 1 } : shape;
}

const hasDot = (unit: string) => unit === "i" || unit === "j";

function pixelsOf(page: CleanPage, letters: readonly Letter[]): number[] {
    const pixels = new Set<number>();

    for (const { rect, patches } of letters) {
        for (let y = rect.y; y < rect.y + rect.height; y += 1) {
            for (let x = rect.x; x < rect.x + rect.width; x += 1) {
                const index = y * page.width + x;

                if (page.data[index] >= INK_LEVEL && patches.includes(page.labels[index])) {
                    pixels.add(index);
                }
            }
        }
    }

    return [...pixels];
}

function measureWord(
    page: CleanPage,
    units: readonly string[],
    letters: readonly Letter[],
    line: LineMetrics,
): Word | null {
    const { width: pageWidth } = page;
    const { baseline, xHeight } = line;
    const level = (index: number) => (baseline - Math.floor(index / pageWidth)) / xHeight;
    const dots: number[][] = [];
    const body: number[] = [];
    const above: number[] = [];
    const below: number[] = [];
    const dotted = units.some(hasDot);
    const quoted = units.some((unit) => usualShape(unit).bottom > 1);

    for (const piece of connected(pixelsOf(page, letters), pageWidth)) {
        const levels = piece.map(level);
        const low = lowest(levels);
        const columns = piece.map((index) => index % pageWidth);
        const wide = highest(columns) - lowest(columns);

        if (dotted && low > 0.95 && wide < xHeight * 0.75) {
            dots.push(piece);
            continue;
        }

        // A quote has no body, so all of it stands in for one.
        const floats = quoted && low > BODY_TOP * 0.8;

        for (const [at, index] of piece.entries()) {
            (floats || (levels[at] <= BODY_TOP && levels[at] >= BODY_BOTTOM)
                ? body
                : levels[at] > BODY_TOP
                  ? above
                  : below
            ).push(index);
        }
    }

    if (body.length === 0) {
        return null;
    }

    const xs = body.map((index) => index % pageWidth);
    const left = lowest(xs);
    const width = highest(xs) - left + 1;
    const ink = new Float32Array(width);
    const tops = new Float32Array(width).fill(-Infinity);
    const bottoms = new Float32Array(width).fill(Infinity);

    for (const index of body) {
        const column = (index % pageWidth) - left;

        ink[column] += 1;
        tops[column] = Math.max(tops[column], level(index));
        bottoms[column] = Math.min(bottoms[column], level(index));
    }

    // The bar of a T and the tail of a y reach over other letters. How tall the
    // letter is gets noted only where the stroke leaves its body.
    for (const [pieces, edge] of [
        [connected(above, pageWidth), BODY_TOP],
        [connected(below, pageWidth), BODY_BOTTOM],
    ] as const) {
        for (const piece of pieces) {
            const levels = piece.map(level);
            const far = edge === BODY_TOP ? highest(levels) : lowest(levels);

            for (const [at, index] of piece.entries()) {
                const column = (index % pageWidth) - left;

                if (column >= 0 && column < width && Math.abs(levels[at] - edge) * xHeight <= 2.5) {
                    tops[column] = Math.max(tops[column], far);
                    bottoms[column] = Math.min(bottoms[column], far);
                }
            }
        }
    }

    return {
        units,
        line,
        lineIndex: letters[0].line,
        left,
        width,
        dots,
        body,
        above,
        below,
        ink,
        tops,
        bottoms,
        bands: bandsOf(
            BANDS,
            width,
            [...body, ...above, ...below],
            (index) => (index % pageWidth) - left,
            (index) =>
                Math.floor(((PRINT_TOP - level(index)) / (PRINT_TOP - PRINT_BOTTOM)) * BANDS),
        ),
        step: Math.max(1, Math.floor(page.stroke / 3)),
        seen: new Map(),
    };
}

/** What stands between two columns of a word, or `null` where there is nothing. */
function featuresOf(word: Word, start: number, end: number): Features | null {
    const key = start * (word.width + 1) + end;
    const known = word.seen.get(key);

    if (known !== undefined) {
        return known;
    }

    let from = start;
    let to = end;

    while (from < end && word.ink[from] === 0) {
        from += 1;
    }

    while (to > from && word.ink[to - 1] === 0) {
        to -= 1;
    }

    let top = -Infinity;
    let bottom = Infinity;

    for (let column = from; column < to; column += 1) {
        top = Math.max(top, word.tops[column]);
        bottom = Math.min(bottom, word.bottoms[column]);
    }

    const features =
        to <= from
            ? null
            : {
                  from,
                  to,
                  shape: { top, bottom, width: (to - from) / word.line.xHeight },
                  print: printOf(word.bands, from, to),
              };

    word.seen.set(key, features);

    return features;
}

function costOf(features: Features, shape: UnitShape, print: Float32Array | undefined): number {
    const like = print === undefined ? UNKNOWN_LIKENESS : likeness(print, features.print);

    return (
        0.8 * Math.abs(Math.log(features.shape.width / shape.width)) +
        0.45 * Math.abs(features.shape.top - shape.top) +
        0.45 * Math.abs(features.shape.bottom - shape.bottom) +
        (1 - like) * UNLIKE
    );
}

/** Chooses where each letter of a word begins and ends. */
function cutWord(word: Word, hand: Hand, stroke: number): Span[] {
    const { units, width, step, ink, line } = word;
    const shapes = units.map((unit) => hand.shapes.get(unit) ?? usualShape(unit));
    const stops = Array.from({ length: Math.ceil(width / step) + 1 }, (_, index) =>
        Math.min(width, index * step),
    );
    const last = stops.length - 1;
    const best = Array.from({ length: units.length + 1 }, () =>
        new Float32Array(stops.length).fill(Infinity),
    );
    const from = Array.from({ length: units.length + 1 }, () => new Int32Array(stops.length));

    best[0][0] = 0;

    for (const [index, unit] of units.entries()) {
        const print = hand.prints.get(unit);
        const widest = shapes[index].width * line.xHeight * 2 + stroke * 4;

        for (let end = index === units.length - 1 ? last : 1; end <= last; end += 1) {
            // What the cut goes through: a gap is free, a stroke is not.
            const crossed = end === last ? 0 : (ink[stops[end]] / stroke) * 0.3;

            for (let start = end - 1; start >= 0; start -= 1) {
                const before = best[index][start];

                // A gap wider than any letter is passed over with the letter before it.
                if (stops[end] - stops[start] > widest && ink[stops[start]] > 0) {
                    break;
                }

                if (before === Infinity || before + crossed >= best[index + 1][end]) {
                    continue;
                }

                const features = featuresOf(word, stops[start], stops[end]);

                if (features === null) {
                    continue;
                }

                const total = before + crossed + costOf(features, shapes[index], print);

                if (total < best[index + 1][end]) {
                    best[index + 1][end] = total;
                    from[index + 1][end] = start;
                }
            }
        }
    }

    if (best[units.length][last] === Infinity) {
        return [];
    }

    const spans: Span[] = [];
    let end = last;

    for (let index = units.length; index > 0; index -= 1) {
        const start = from[index][end];
        const features = featuresOf(word, stops[start], stops[end]);

        if (features === null) {
            return [];
        }

        spans.push({
            ...features,
            start: stops[start],
            end: stops[end],
            cost: costOf(features, shapes[index - 1], hand.prints.get(units[index - 1])),
        });
        end = start;
    }

    return spans.reverse();
}

/** The average of what each letter was seen to be like. */
function learn(seen: ReadonlyMap<string, readonly Features[]>): Hand {
    const shapes = new Map<string, UnitShape>();
    const prints = new Map<string, Float32Array>();
    const scale =
        middle(
            [...seen].flatMap(([unit, features]) =>
                features.map(({ shape }) => shape.width / usualShape(unit).width),
            ),
        ) ?? 1;

    for (const [unit, features] of seen) {
        const usual = usualShape(unit);
        const blend = (side: keyof UnitShape) =>
            (usual[side] * TRUST +
                (middle(features.map(({ shape }) => shape[side])) ?? usual[side]) *
                    features.length) /
            (TRUST + features.length);

        // Cut wrong the same way every time, "un" teaches that a "u" is one stem and
        // an "n" three. How far a letter may be from its usual width is limited.
        const odd = usual.width > 0.75 && usual.width < 1.1 ? ODD_WIDTH : ODD_WIDTH_OF_OTHERS;
        const width = Math.min(
            usual.width * scale * odd,
            Math.max((usual.width * scale) / odd, blend("width")),
        );

        shapes.set(unit, { top: blend("top"), bottom: blend("bottom"), width });

        if (features.length >= ENOUGH) {
            prints.set(unit, averagePrint(features.map(({ print }) => print)));
        }
    }

    return { shapes, prints };
}

/** Ink mostly inside one letter goes to it whole; only a stroke shared by two is cut. */
const MOSTLY = 0.86;

/** A piece of a letter smaller than this, cut loose from the rest of it, is a sliver. */
const SLIVER = 0.2;

/**
 * An upright cut through a slanting stroke leaves the tip of one letter on the far
 * side of it. Such a tip goes back to the letter it is still joined to.
 */
function returnSlivers(owner: Map<number, number>, count: number, width: number): void {
    const inks = Array.from({ length: count }, (): number[] => []);

    for (const [index, letter] of owner) {
        inks[letter].push(index);
    }

    for (const [letter, ink] of inks.entries()) {
        for (const piece of connected(ink, width)) {
            if (piece.length >= ink.length * SLIVER) {
                continue;
            }

            const beside = piece
                .flatMap((index) => [index - 1, index + 1, index - width, index + width])
                .map((index) => owner.get(index))
                .find((other) => other !== undefined && other !== letter);

            if (beside !== undefined) {
                piece.forEach((index) => owner.set(index, beside));
            }
        }
    }
}

/** Which letter of a word every pixel of it belongs to. */
function shareInk(page: CleanPage, word: Word, spans: readonly Span[]): number[][] {
    const { units, left, line } = word;
    const { width } = page;
    const shares: number[][] = spans.map(() => []);
    const inSpan = (index: number): number => {
        const at = spans.findIndex((span) => (index % width) - left < span.end);

        return at === -1 ? spans.length - 1 : at;
    };
    const awayFrom = (span: Span, pixels: readonly number[]): number =>
        lowest(
            pixels.map((index) => {
                const column = (index % width) - left;

                return Math.max(0, span.from - column, column - span.to);
            }),
        );
    const inkIn = spans.map(() => 0);
    const owner = new Map<number, number>();

    for (const index of word.body) {
        inkIn[inSpan(index)] += 1;
    }

    for (const piece of connected(word.body, width)) {
        const counts = spans.map(() => 0);

        for (const index of piece) {
            counts[inSpan(index)] += 1;
        }

        const most = counts.indexOf(highest(counts));
        // Never at the price of a letter that would be left with next to nothing.
        const whole =
            counts[most] >= piece.length * MOSTLY &&
            counts.every((count, at) => at === most || count < inkIn[at] * 0.5);

        for (const index of piece) {
            owner.set(index, whole ? most : inSpan(index));
        }
    }

    returnSlivers(owner, spans.length, width);

    for (const [index, letter] of owner) {
        shares[letter].push(index);
    }

    // What sticks out above or below belongs to the letter it grows from, however
    // far it reaches over the others.
    for (const [pixels, reaches] of [
        [word.above, (unit: string) => usualShape(unit).top > BODY_TOP],
        [word.below, (unit: string) => usualShape(unit).bottom < BODY_BOTTOM || unit === "f"],
    ] as const) {
        for (const piece of connected(pixels, width)) {
            const feet = new Map<number, number>();

            for (const index of piece) {
                for (const beside of [-width, width]) {
                    for (const side of [-1, 0, 1]) {
                        const letter = owner.get(index + beside + side);

                        if (letter !== undefined) {
                            feet.set(letter, (feet.get(letter) ?? 0) + 1);
                        }
                    }
                }
            }

            if (feet.size === 0) {
                // A tail the pen skipped in: it ends under another letter than its own.
                const own = spans
                    .map((span, at) => ({ at, away: awayFrom(span, piece) }))
                    .filter(({ at, away }) => reaches(units[at]) && away < line.xHeight)
                    .toSorted((a, b) => a.away - b.away)
                    .at(0);

                const target = shares[own?.at ?? inSpan(piece[0])];

                for (const index of piece) {
                    target.push(index);
                }
                continue;
            }

            const roots = [...feet].toSorted((a, b) => b[1] - a[1]).map(([letter]) => letter);
            const likely = roots.filter((letter) => reaches(units[letter]));

            // One bar across two letters, as in "tt", is cut between them.
            for (const index of piece) {
                const own =
                    likely.length > 1
                        ? likely.toSorted(
                              (a, b) => Math.abs(a - inSpan(index)) - Math.abs(b - inSpan(index)),
                          )[0]
                        : (likely[0] ?? roots[0] ?? inSpan(index));

                shares[own].push(index);
            }
        }
    }

    for (const dot of word.dots) {
        const middleOf = dot.reduce((sum, index) => sum + (index % width), 0) / dot.length - left;
        let nearest = inSpan(dot[0]);
        let distance = Infinity;

        for (const [at, span] of spans.entries()) {
            const away = Math.abs((span.from + span.to) / 2 - middleOf);

            if (hasDot(units[at]) && away < distance) {
                distance = away;
                nearest = at;
            }
        }

        if (distance < line.xHeight * 1.5 || distance === Infinity) {
            for (const index of dot) {
                shares[nearest].push(index);
            }
        }
    }

    return shares;
}

function fitsWidth(
    span: Span,
    usual: UnitShape,
    line: LineMetrics,
    stroke: number,
    slack = 1,
): boolean {
    const off = Math.abs(span.shape.width - usual.width);

    return off < Math.max((stroke * 1.3) / line.xHeight, usual.width * 0.35) * slack;
}

/** Copies of a letter that stood alone, which no cut can have spoiled. */
function learnFromLoose(
    page: CleanPage,
    words: readonly TracedWord[],
    lines: readonly LineMetrics[],
) {
    const seen = new Map<string, Features[]>();

    for (const { letters } of words) {
        for (const { letter, whole } of letters) {
            const word = whole
                ? measureWord(page, [letter.label], [letter], lines[letter.line])
                : null;
            const features = word === null ? null : featuresOf(word, 0, word.width);

            if (features !== null && letter.use) {
                seen.set(letter.label, [...(seen.get(letter.label) ?? []), features]);
            }
        }
    }

    return seen;
}

/**
 * Where the writing line is under one word. A line of writing climbs and sinks,
 * and a letter taken with the wrong one hops when it is written with.
 */
function lineUnder(word: Word, spans: readonly Span[]): LineMetrics {
    const { baseline, xHeight } = word.line;
    const standing = spans
        .filter((_, at) => usualShape(word.units[at]).bottom === 0 && word.units[at] !== "f")
        .map(({ shape }) => shape.bottom)
        .filter((bottom) => Math.abs(bottom) < 0.25);
    const off = standing.length < 2 ? 0 : (middle(standing) ?? 0);

    return { baseline: baseline - off * xHeight, xHeight };
}

/** Names the letters of an English text in a photo of it, and cuts them apart. */
export function readLatin(page: CleanPage, transcript: string): LettersFound {
    const { letters: first, words: traced, rest } = traceTranscript(page, transcript);

    if (first.length === 0) {
        return { page, letters: [] };
    }

    const lines = measureLines(first, false);
    const loose = learnFromLoose(page, traced, lines);
    const kept: Letter[] = [...rest];
    const words: Word[] = [];

    for (const { units, letters } of traced) {
        const own = letters.map(({ letter }) => letter);
        const word =
            own.length < units.length * MIN_FOUND || own.some(({ line }) => line !== own[0].line)
                ? null
                : measureWord(page, units.map(plainUnit), own, lines[own[0].line]);

        if (word === null) {
            kept.push(...own);
        } else {
            words.push(word);
        }
    }

    let hand = learn(loose);
    let cuts = words.map((word) => cutWord(word, hand, page.stroke));

    for (let pass = 1; pass < PASSES; pass += 1) {
        const seen = new Map<string, Features[]>();

        for (const [at, spans] of cuts.entries()) {
            for (const [index, span] of spans.entries()) {
                const unit = words[at].units[index];

                seen.set(unit, [...(seen.get(unit) ?? []), span]);
            }
        }

        hand = learn(seen);
        cuts = words.map((word) => cutWord(word, hand, page.stroke));
    }

    const copies = new Map<string, number>();
    const looks = new Map<string, Float32Array[]>();

    for (const [at, word] of words.entries()) {
        for (const [index, unit] of word.units.entries()) {
            copies.set(unit, (copies.get(unit) ?? 0) + 1);

            const span = cuts[at][index];

            if (span !== undefined && span.cost < DOUBTFUL * LOOSE) {
                looks.set(unit, [...(looks.get(unit) ?? []), span.print]);
            }
        }
    }

    const judge = consensusOf(looks);

    const found: InkLetter[] = [];
    const dots = words.flatMap((word) => word.dots).length;
    const dotted = words.flatMap(({ units }) => units).filter(hasDot).length;
    // Some hands leave dots out. In one that does not, an i without its dot lost it.
    const needsDot = dots > dotted * 0.5;

    for (const [at, word] of words.entries()) {
        const spans = cuts[at];
        const line = lineUnder(word, spans);
        const shares = spans.length === 0 ? [] : shareInk(page, word, spans);
        const inDots = new Set(word.dots.flat());
        const sound = trusted(
            spans.map((span, index) => {
                const unit = word.units[index];
                const shape = hand.shapes.get(unit) ?? usualShape(unit);
                // Next to a letter cut badly, the same cut is this one's too.
                const beside = Math.max(spans[index - 1]?.cost ?? 0, spans[index + 1]?.cost ?? 0);

                const dotted = !(
                    needsDot &&
                    hasDot(unit) &&
                    !shares[index].some((at) => inDots.has(at))
                );
                const verdict = judge(unit, span.print);

                // Where the photo has enough copies of a letter, they judge it, and
                // the fixed bars only keep out a cut that went badly wrong.
                if (verdict !== "too_few") {
                    return (
                        verdict === "agrees" &&
                        span.cost < DOUBTFUL * LOOSE &&
                        fitsWidth(span, shape, word.line, page.stroke, LOOSE) &&
                        dotted
                    );
                }

                return (
                    span.cost < DOUBTFUL &&
                    beside < DOUBTFUL * 1.4 &&
                    fitsWidth(span, shape, word.line, page.stroke) &&
                    looksAlike(span.print, copies.get(unit) ?? 0, hand.prints.get(unit)) &&
                    dotted
                );
            }),
        );

        for (const [index, pixels] of shares.entries()) {
            found.push({
                pixels,
                line: word.lineIndex,
                wordStart: index === 0,
                label: word.units[index],
                use: sound[index],
                guide: line,
            });
        }
    }

    for (const letter of kept) {
        const { line, wordStart, label } = letter;

        found.push({ line, wordStart, label, use: false, pixels: pixelsOf(page, [letter]) });
    }

    const order = (letter: InkLetter) => letter.line * page.width + (letter.pixels[0] % page.width);

    return relabelPage(
        page,
        found.filter(({ pixels }) => pixels.length > 0).toSorted((a, b) => order(a) - order(b)),
    );
}
