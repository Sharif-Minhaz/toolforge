import type { CleanPage, Letter } from "../types";

/**
 * A letter is at least this many pen widths across or tall. Anything smaller is
 * a speck under a letter's name, and written at a letter's size it comes out as
 * a dark block.
 */
export const LEAST_LETTER_IN_STROKES = 3.5;

/** Punctuation and marks are meant to be small: a full stop, a hasanta, a chandrabindu. */
const SMALL_BY_NATURE = /^[\p{P}\p{M}]+$/u;

export function isSpeck(page: CleanPage, letter: Letter): boolean {
    const { width, height } = letter.rect;

    return (
        !SMALL_BY_NATURE.test(letter.label) &&
        Math.max(width, height) < page.stroke * LEAST_LETTER_IN_STROKES
    );
}

/** Letters that are specks are not written with, whatever their name. */
export function withoutSpecks(page: CleanPage, letters: readonly Letter[]): Letter[] {
    return letters.map((letter) =>
        letter.use && isSpeck(page, letter) ? { ...letter, use: false } : letter,
    );
}
