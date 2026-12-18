import type { CleanPage, Letter } from "../types";
import { spellTogether, spellWith } from "./bangla-parts";
import { cutSegment, joinSegments } from "./segment";
import { plainUnit, splitUnits } from "./units";

/**
 * The reader's corrections to the letters found in a photo. Each returns a new
 * list and leaves the one it was given alone.
 */

/**
 * Names a letter. Only the last one typed counts, so writing over a wrong label
 * does not need the old one deleted first. A named letter is one to write with.
 */
export function relabel(letters: readonly Letter[], index: number, typed: string): Letter[] {
    const label = splitUnits(typed).at(-1) ?? "";

    return letters.map((letter, at) =>
        at === index ? { ...letter, label, use: label !== "" } : letter,
    );
}

export function toggleUse(letters: readonly Letter[], index: number): Letter[] {
    return letters.map((letter, at) =>
        at === index ? { ...letter, use: !letter.use && letter.label !== "" } : letter,
    );
}

export function canJoin(letters: readonly Letter[], index: number): boolean {
    const here = letters[index];
    const next = letters[index + 1];

    return here !== undefined && next !== undefined && here.line === next.line;
}

/** Makes one letter out of two: a Bangla letter and its sign become both, others keep the first name. */
export function joinNext(letters: readonly Letter[], index: number): Letter[] {
    if (!canJoin(letters, index)) {
        return [...letters];
    }

    const here = letters[index];
    const next = letters[index + 1];
    const label = spellTogether(here.label, next.label);

    return [
        ...letters.slice(0, index),
        { ...here, ...joinSegments(here, next), label, use: label !== "" },
        ...letters.slice(index + 2),
    ];
}

/** Cuts a letter in two where its ink is thinnest. The second half has to be named. */
export function splitLetter(page: CleanPage, letters: readonly Letter[], index: number): Letter[] {
    const here = letters[index];

    if (here === undefined || here.rect.width < 4) {
        return [...letters];
    }

    const [first, second] = cutSegment(page, here, [1, 1]);

    return [
        ...letters.slice(0, index),
        { ...here, ...first },
        { ...here, ...second, label: "", use: false },
        ...letters.slice(index + 1),
    ];
}

/** How a letter is written with what the photos have. */
export function spellerFor(owned: { has: (unit: string) => boolean }) {
    return (unit: string): readonly string[] => spellWith(unit, (part) => owned.has(part));
}

/** Pieces the text needs that the photos do not have, in the order they are met. */
/** Every different letter a text is written with, once each, spelt with what the photos have. */
export function lettersNeeded(units: Iterable<string>, owned: ReadonlySet<string>): string[] {
    return [...new Set([...units].map(plainUnit).flatMap(spellerFor(owned)))];
}

export function lettersToBorrow(units: Iterable<string>, owned: ReadonlySet<string>): string[] {
    return lettersNeeded(units, owned).filter((unit) => !owned.has(unit));
}
