import type { Rect } from "@/modules/tools/types/regions";
import type { CleanPage, InkPatch, Segment } from "../types";
import { INK_LEVEL, MAX_SEGMENTS } from "./constants";

/** A gap wider than this share of a letter's height is the space between two words. */
const WORD_GAP = 0.55;

export function unionRect(a: Rect, b: Rect): Rect {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);

    return {
        x,
        y,
        width: Math.max(a.x + a.width, b.x + b.width) - x,
        height: Math.max(a.y + a.height, b.y + b.height) - y,
    };
}

function median(values: readonly number[]): number {
    const sorted = values.toSorted((a, b) => a - b);

    return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function overlap(a0: number, a1: number, b0: number, b1: number): number {
    return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

type Row = { top: number; bottom: number; patches: InkPatch[] };

/**
 * Folds a line of one or two patches into the full line beside it. The curl over
 * a ঈ is as tall as a letter and floats clear of the rest, so on its own it
 * looks like a line of writing; real lines are further apart than a letter is tall.
 */
function gatherStrays(rows: Row[], body: number): void {
    const middle = (row: Row) => (row.top + row.bottom) / 2;

    for (const row of [...rows]) {
        const host = rows
            .filter(
                (other) =>
                    other.patches.length >= row.patches.length * 4 &&
                    Math.abs(middle(other) - middle(row)) < body,
            )
            .toSorted(
                (a, b) => Math.abs(middle(a) - middle(row)) - Math.abs(middle(b) - middle(row)),
            )
            .at(0);

        if (host !== undefined) {
            host.patches.push(...row.patches);
            rows.splice(rows.indexOf(row), 1);
        }
    }
}

/**
 * Groups letters into lines of writing, walking left to right: each one joins
 * the line it sits level with. Dots and commas are placed afterwards, beside
 * the letter nearest to them, because on their own they are level with nothing.
 */
function findRows(patches: readonly InkPatch[], body: number): Row[] {
    const isBody = (patch: InkPatch) => patch.rect.height >= body * 0.5;
    const rows: Row[] = [];

    for (const patch of patches.filter(isBody).toSorted((a, b) => a.rect.x - b.rect.x)) {
        const { y, height } = patch.rect;
        let best: Row | null = null;
        let bestShare = 0.35;

        for (const row of rows) {
            const share =
                overlap(y, y + height, row.top, row.bottom) /
                Math.min(height, row.bottom - row.top);

            if (share > bestShare) {
                bestShare = share;
                best = row;
            }
        }

        if (best === null) {
            rows.push({ top: y, bottom: y + height, patches: [patch] });
            continue;
        }

        best.patches.push(patch);

        // Follows the line slowly, so one tall letter does not pull it away.
        const pull = 1 / Math.min(8, best.patches.length);

        best.top += (y - best.top) * pull;
        best.bottom += (y + height - best.bottom) * pull;
    }

    rows.sort((a, b) => a.top + a.bottom - (b.top + b.bottom));

    const merged: Row[] = [];

    for (const row of rows) {
        const last = merged.at(-1);
        const shared = last === undefined ? 0 : overlap(row.top, row.bottom, last.top, last.bottom);

        if (
            last !== undefined &&
            shared > 0.6 * Math.min(row.bottom - row.top, last.bottom - last.top)
        ) {
            last.patches.push(...row.patches);
        } else {
            merged.push(row);
        }
    }

    gatherStrays(merged, body);

    for (const patch of patches.filter((item) => !isBody(item))) {
        const cx = patch.rect.x + patch.rect.width / 2;
        const cy = patch.rect.y + patch.rect.height / 2;
        let best: Row | null = null;
        let bestDistance = body * 3;

        for (const row of merged) {
            for (const { rect } of row.patches) {
                const dx = Math.max(0, rect.x - cx, cx - rect.x - rect.width);
                const dy = Math.max(0, rect.y - cy, cy - rect.y - rect.height);
                const distance = Math.hypot(dx, dy);

                if (distance < bestDistance) {
                    bestDistance = distance;
                    best = row;
                }
            }
        }

        best?.patches.push(patch);
    }

    return merged;
}

type Piece = { rect: Rect; patches: number[] };

/** Trims a piece cut out of a larger patch down to its own ink. */
function fitToInk(page: CleanPage, { rect, patches }: Piece): Piece {
    let top = rect.y + rect.height;
    let bottom = rect.y;

    for (let y = rect.y; y < rect.y + rect.height; y += 1) {
        for (let x = rect.x; x < rect.x + rect.width; x += 1) {
            if (patches.includes(page.labels[y * page.width + x])) {
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
            }
        }
    }

    return bottom < top
        ? { rect, patches }
        : { rect: { ...rect, y: top, height: bottom - top + 1 }, patches };
}

/** Puts a dot back on its i, and the two halves of a colon back together. */
function joinStacked(patches: readonly InkPatch[], body: number): Piece[] {
    const out: Piece[] = [];

    for (const piece of patches.toSorted((a, b) => b.rect.width - a.rect.width)) {
        const small = piece.rect.height < body * 0.6;
        const reach = small ? body * 0.2 : 0;
        const centre = piece.rect.x + piece.rect.width / 2;
        // The nearest one, not the first: the dot of an i also reaches the u before it.
        const [host] = out
            .filter((other) => {
                const { rect } = other;
                const shared = overlap(
                    rect.x - reach,
                    rect.x + rect.width + reach,
                    piece.rect.x,
                    piece.rect.x + piece.rect.width,
                );
                const level = overlap(
                    rect.y,
                    rect.y + rect.height,
                    piece.rect.y,
                    piece.rect.y + piece.rect.height,
                );
                const needed = Math.min(rect.width + reach * 2, piece.rect.width) * 0.6;

                // Side by side at the same height is two letters, however close.
                return shared >= needed && (small || level < piece.rect.height * 0.5);
            })
            .toSorted(
                (a, b) =>
                    Math.abs(a.rect.x + a.rect.width / 2 - centre) -
                    Math.abs(b.rect.x + b.rect.width / 2 - centre),
            );

        if (host === undefined) {
            out.push({ rect: piece.rect, patches: [piece.id] });
            continue;
        }

        host.rect = unionRect(host.rect, piece.rect);
        host.patches.push(piece.id);
    }

    return out;
}

/**
 * Every piece of English writing on the page in reading order, one per letter where
 * the pen lifted. Bangla hangs its words from a headline and is cut in `bangla-read.ts`.
 */
export function segmentPage(page: CleanPage): Segment[] {
    const heights = page.patches
        .map((patch) => patch.rect.height)
        .filter((height) => height > page.stroke * 2.5);
    const body = median(heights);

    if (body === 0) {
        return [];
    }

    const segments: Segment[] = [];

    for (const [line, row] of findRows(page.patches, body).entries()) {
        const pieces = joinStacked(row.patches, body).toSorted((a, b) => a.rect.x - b.rect.x);
        let end: number | null = null;

        for (const piece of pieces) {
            const gap: number = end === null ? Infinity : piece.rect.x - end;

            segments.push({ ...piece, line, wordStart: gap > body * WORD_GAP });
            end = Math.max(end ?? 0, piece.rect.x + piece.rect.width);
        }
    }

    return segments.slice(0, MAX_SEGMENTS);
}

/** Ink in each column of a segment, its own only. */
export function columnInk(page: CleanPage, segment: Segment): number[] {
    const { rect, patches } = segment;

    return Array.from({ length: rect.width }, (_, column) => {
        let count = 0;

        for (let y = rect.y; y < rect.y + rect.height; y += 1) {
            const index = y * page.width + rect.x + column;

            count += page.data[index] >= INK_LEVEL && patches.includes(page.labels[index]) ? 1 : 0;
        }

        return count;
    });
}

/**
 * Cuts joined writing into pieces of the given relative widths. Each cut slides
 * to the thinnest ink nearby, which is where one letter's tail meets the next.
 */
export function cutSegment(
    page: CleanPage,
    segment: Segment,
    widths: readonly number[],
): Segment[] {
    const { rect } = segment;
    const total = widths.reduce((sum, width) => sum + width, 0);
    const columns = columnInk(page, segment);
    const cuts = [0];
    let passed = 0;

    for (const width of widths.slice(0, -1)) {
        passed += width;

        const ideal = (passed / total) * rect.width;
        const reach = (Math.min(...widths) / total) * rect.width * 0.4;
        const last = cuts[cuts.length - 1];
        let best = Math.round(ideal);
        let bestCost = Infinity;

        for (
            let column = Math.max(last + 1, Math.round(ideal - reach));
            column <= Math.min(rect.width - 1, Math.round(ideal + reach));
            column += 1
        ) {
            const cost = columns[column] + Math.abs(column - ideal) * 0.1;

            if (cost < bestCost) {
                bestCost = cost;
                best = column;
            }
        }

        cuts.push(Math.max(last + 1, Math.min(rect.width - 1, best)));
    }

    cuts.push(rect.width);

    return widths.map((_, index) => ({
        ...fitToInk(page, {
            rect: {
                ...rect,
                x: rect.x + cuts[index],
                width: Math.max(1, cuts[index + 1] - cuts[index]),
            },
            patches: [...segment.patches],
        }),
        line: segment.line,
        wordStart: index === 0 && segment.wordStart,
    }));
}

export function joinSegments(a: Segment, b: Segment): Segment {
    return {
        rect: unionRect(a.rect, b.rect),
        patches: [...new Set([...a.patches, ...b.patches])],
        line: a.line,
        wordStart: a.wordStart,
    };
}
