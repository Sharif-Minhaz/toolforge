import type { CleanPage, Letter } from "../types";

/**
 * Below this share of the pieces it found, a photo writes a worse page than the
 * ready-made handwriting does.
 *
 * Set from seven public photos put through the page: the four whose pages came
 * out unreadable kept 10–24% of their pieces (sideways, ruled paper, a scribble,
 * a hand without a headline), and the two that came out readable kept 77% and
 * 84%. A third sits well clear of both. The evaluation harness of the plan in
 * `docs/plans/handwriting-generator-v2.md` is where it is to be tuned.
 */
export const POOR_YIELD = 1 / 3;

/** How much of a photo the page can be written with. */
export type PhotoYield = {
    /**
     * Every piece of ink found, named or not, as the grid counts them. Pieces no
     * word could be matched to count too: on a good photo there are few of them.
     */
    readonly found: number;
    /** Pieces the page may be written with. */
    readonly kept: number;
    /** Whether so little was kept that the photo makes the page worse. */
    readonly poor: boolean;
};

export function photoYield(letters: readonly Letter[]): PhotoYield {
    const kept = letters.filter(({ use }) => use).length;

    return {
        found: letters.length,
        kept,
        poor: letters.length > 0 && kept < letters.length * POOR_YIELD,
    };
}

/** In a photo read poorly, a letter is written with only when this many copies of it were kept. */
export const COPIES_IN_A_POOR_READ = 3;

/**
 * A photo that was read poorly was mostly read wrong, so a letter of it found
 * once or twice is as likely a stray stroke under the letter's name as the
 * letter itself, and nothing in the photo can say which. Only letters kept
 * several times over are written with; the rest come from the font. A photo
 * read well is left as it is.
 */
export function trustedInPoorRead(letters: readonly Letter[]): Letter[] {
    if (!photoYield(letters).poor) {
        return [...letters];
    }

    const copies = new Map<string, number>();

    for (const { label, use } of letters) {
        if (use) {
            copies.set(label, (copies.get(label) ?? 0) + 1);
        }
    }

    return letters.map((letter) =>
        letter.use && (copies.get(letter.label) ?? 0) < COPIES_IN_A_POOR_READ
            ? { ...letter, use: false }
            : letter,
    );
}

/**
 * Rows found and lines given further apart than this are worth a word: one
 * apart is usually a short last line or a heading counted differently.
 */
export const LINE_COUNT_SLACK = 2;

/** How many rows of writing the reader found, against the lines of the words it was given. */
export type LineCount = {
    readonly rows: number;
    readonly lines: number;
    /** Whether they differ by enough that a line is probably missing, merged or split. */
    readonly differ: boolean;
};

export function lineCount(letters: readonly Letter[], text: string): LineCount {
    const rows = new Set(letters.map(({ line }) => line)).size;
    const lines = text.split("\n").filter((line) => line.trim() !== "").length;

    return { rows, lines, differ: rows > 0 && Math.abs(rows - lines) >= LINE_COUNT_SLACK };
}

/** A piece of ink taller than this many pen widths is no letter: a fold, a frame, a drawing. */
export const TALL_IN_STROKES = 25;

/** Ink this close to the picture's edge runs off it: the desk, a ring binder, the next page. */
const EDGE = 2;

/** Above this share of the ink in pieces of that kind, the photo holds more than writing. */
export const NOT_ONLY_WRITING = 0.25;

/**
 * How much of a page's ink is in pieces that cannot be writing: ones that run off
 * the edge of the picture, or stand many letters tall.
 */
export function strayInkShare(page: CleanPage): number {
    const tall = page.stroke * TALL_IN_STROKES;
    let all = 0;
    let stray = 0;

    for (const { rect, area } of page.patches) {
        const offEdge =
            rect.x <= EDGE ||
            rect.y <= EDGE ||
            rect.x + rect.width >= page.width - EDGE ||
            rect.y + rect.height >= page.height - EDGE;

        all += area;

        if (offEdge || rect.height > tall) {
            stray += area;
        }
    }

    return all === 0 ? 0 : stray / all;
}
