import { createSeededRandom } from "@/modules/tools/domain/seeded-random";
import type {
    DocumentBlock,
    PageGeometry,
    PageInk,
    Stamp,
    Stroke,
    TableBlock,
    WritingOptions,
} from "../types";
import { chartLines, drawChart } from "./chart";
import { MAX_PAGES, PAGE_SIZES, PITCH_RATIO } from "./constants";
import { drawLine, wander } from "./sketch";
import {
    createWriter,
    lineWidth,
    type GlyphSource,
    type Speller,
    type Word,
    type Writer,
} from "./writer";

const MARGIN = { top: 150, left: 160, right: 70, bottom: 90 } as const;

const HEADING_SCALE = 1.35;

/** A table's rules sit this far below the line of writing above them, in pitches. */
const CELL_DROP = 0.27;

export function pageGeometry(options: WritingOptions): PageGeometry {
    const { width, height } = PAGE_SIZES[options.format];
    const pitch = Math.round(options.letterSize * PITCH_RATIO);

    return {
        width,
        height,
        left: MARGIN.left,
        right: width - MARGIN.right,
        top: MARGIN.top,
        pitch,
        lines: Math.floor((height - MARGIN.top - MARGIN.bottom) / pitch) + 1,
    };
}

type LaidOut = {
    readonly pages: readonly PageInk[];
    /** Letters nothing could write, in the order they were met. */
    readonly missing: readonly string[];
    /** Whether the text went past `MAX_PAGES` and the rest was left out. */
    readonly cut: boolean;
};

type LayoutInput = {
    readonly blocks: readonly DocumentBlock[];
    readonly options: WritingOptions;
    readonly glyphs: GlyphSource;
    /** Left out, every letter is written whole. */
    readonly spell?: Speller;
    /** Pen width of the samples, at their stored size. */
    readonly stroke: number;
    readonly seed: string;
};

/** Breaks a word too long for the line into pieces that fit. */
function breakWord(writer: Writer, word: Word, room: number): Word[] {
    if (word.width <= room) {
        return [word];
    }

    const pieces: string[] = [""];
    let start = 0;

    for (const unit of word.units) {
        // Composed again below, a little wider or narrower, so it aims short.
        if (unit.x + unit.width - start > room * 0.92 && pieces[pieces.length - 1] !== "") {
            pieces.push("");
            start = unit.x;
        }

        pieces[pieces.length - 1] += unit.unit;
    }

    return pieces.map((piece) => writer.word(piece, word.size));
}

function wrap(writer: Writer, text: string, size: number, room: number): Word[][] {
    const lines: Word[][] = [[]];
    const words = text
        .split(/\s+/u)
        .filter((word) => word !== "")
        .flatMap((word) => breakWord(writer, writer.word(word, size), room));

    for (const word of words) {
        // A word of letters nobody can write takes no room and leaves no gap.
        if (word.units.length === 0) {
            continue;
        }

        const line = lines[lines.length - 1];

        if (line.length > 0 && lineWidth([...line, word]) > room) {
            lines.push([word]);
        } else {
            line.push(word);
        }
    }

    return lines;
}

/**
 * Writes a whole document onto as many pages as it needs.
 *
 * Everything random is drawn here, from one seed, so the preview, the PNG and
 * the PDF are the same handwriting, and a new seed is a new copy.
 */
export function layoutDocument({
    blocks,
    options,
    glyphs,
    spell = (unit) => [unit],
    stroke,
    seed,
}: LayoutInput): LaidOut {
    const random = createSeededRandom(seed);
    const geometry = pageGeometry(options);
    const { pitch, left, right, top } = geometry;
    const size = options.letterSize;
    const variation = options.variation / 100;
    const room = right - left;
    const missing = new Set<string>();
    const pages: { stamps: Stamp[]; strokes: Stroke[] }[] = [];
    let writer: Writer;
    let line = 0;
    let cut = false;

    function turnPage(): void {
        const page = { stamps: [], strokes: [] };

        pages.push(page);
        line = 0;
        writer = createWriter({ random, glyphs, spell, variation, stroke, missing, ...page });
    }

    /** Makes sure `count` lines are left. `false` when the last page is full. */
    function reserve(count: number): boolean {
        if (line + count <= geometry.lines) {
            return true;
        }

        if (pages.length >= MAX_PAGES) {
            cut = true;

            return false;
        }

        turnPage();

        return true;
    }

    const yOf = (at: number) => top + at * pitch;
    const strokes = () => pages[pages.length - 1].strokes;
    const penLine = (scale = 1) => ({
        width: writer.pen(size) * scale,
        wobble: 0.8 + 2.2 * variation,
    });

    function writeText(text: string, at: number, scale: number, indent: number): boolean {
        for (const words of wrap(writer, text, at, right - indent)) {
            if (!reserve(scale)) {
                return false;
            }

            writer.line(words, indent + wander(random) * 5 * variation, yOf(line));
            line += scale;
        }

        return true;
    }

    function writeHeading(text: string): boolean {
        const at = size * HEADING_SCALE;

        for (const words of wrap(writer, text, at, room)) {
            if (!reserve(1)) {
                return false;
            }

            const width = lineWidth(words);
            const y = yOf(line) + pitch * 0.22;

            writer.line(words, left, yOf(line));
            strokes().push(
                drawLine(random, { x: left - 4, y }, { x: left + width + 8, y }, penLine()),
            );
            line += 1;
        }

        return true;
    }

    function writeTable(table: TableBlock): boolean {
        const padding = size * 0.7;
        const columns = table.rows[0].length;
        const natural = Array.from({ length: columns }, (_, column) =>
            Math.max(
                size * 3,
                ...table.rows.map((row) => {
                    const words = row[column].split(/\s+/u).map((word) => writer.word(word, size));

                    // The cell is composed again when it is written, a little wider or
                    // narrower, so there is a letter's room to spare.
                    return lineWidth(words) + size;
                }),
            ),
        ).map((width) => width + padding * 2);
        const total = natural.reduce((sum, width) => sum + width, 0);
        const widths = total <= room ? natural : shrinkColumns(natural, room);
        const edges = widths.reduce<number[]>(
            (all, width) => [...all, all[all.length - 1] + width],
            [left],
        );
        const end = edges[edges.length - 1];
        const rule = (y: number, weight = 1) =>
            strokes().push(drawLine(random, { x: left, y }, { x: end, y }, penLine(weight)));
        let fresh = true;

        for (const [index, row] of table.rows.entries()) {
            const cells = row.map((cell, column) =>
                wrap(writer, cell, size, widths[column] - padding * 2),
            );
            const height = Math.min(
                geometry.lines,
                Math.max(1, ...cells.map((lines) => lines.length)),
            );
            const pagesBefore = pages.length;

            if (!reserve(height)) {
                return false;
            }

            const from = yOf(line - 1 + CELL_DROP);
            const to = yOf(line + height - 1 + CELL_DROP);

            // A table carried over the page starts with its own top line again.
            if (fresh || pages.length > pagesBefore) {
                rule(from);
                fresh = false;
            }

            for (const [column, lines] of cells.entries()) {
                for (const [offset, words] of lines.slice(0, height).entries()) {
                    writer.line(words, edges[column] + padding, yOf(line + offset));
                }
            }

            for (const x of edges) {
                strokes().push(drawLine(random, { x, y: from }, { x, y: to }, penLine()));
            }

            rule(to, index === 0 && table.hasHeader ? 1.8 : 1);

            line += height;
        }

        return true;
    }

    function writeBlock(block: DocumentBlock): boolean {
        switch (block.kind) {
            case "blank":
                // A gap at the top of a page would look like a mistake.
                line += line === 0 ? 0 : 1;

                return true;
            case "text":
                return writeText(block.text, size, 1, left);
            case "heading":
                return writeHeading(block.text);
            case "bullet": {
                if (!reserve(1)) {
                    return false;
                }

                const y = yOf(line) - size * 0.5;
                const x = left + size * 0.6;

                strokes().push({
                    points: [
                        { x, y },
                        { x: x + 1.5, y: y + wander(random) },
                    ],
                    width: writer.pen(size) * 2.2,
                    strength: 1,
                });

                return writeText(block.text, size, 1, left + size * 1.8);
            }
            case "table":
                return writeTable(block);
            case "chart": {
                const height = chartLines(block);

                if (!reserve(height)) {
                    return false;
                }

                drawChart(
                    block,
                    { left, width: room, top: yOf(line - 1) + pitch * 0.2, pitch, size },
                    { random, writer, strokes: strokes() },
                );
                line += height;

                return true;
            }
        }
    }

    turnPage();

    for (const block of blocks) {
        if (!writeBlock(block)) {
            break;
        }
    }

    return { pages, missing: [...missing], cut };
}

/** Narrow columns keep their width; the wide ones share what is left. */
export function shrinkColumns(natural: readonly number[], room: number): number[] {
    const widths = [...natural];
    const open = new Set(natural.keys());
    let left = room;

    for (;;) {
        const share = left / open.size;
        const fits = [...open].filter((column) => natural[column] <= share);

        if (fits.length === 0 || fits.length === open.size) {
            for (const column of open) {
                widths[column] = Math.min(natural[column], share);
            }

            return widths;
        }

        for (const column of fits) {
            left -= natural[column];
            open.delete(column);
        }
    }
}
