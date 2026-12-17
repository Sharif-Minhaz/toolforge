import type { Letter, Segment } from "../types";
import { BANGLA_BODY } from "./constants";
import { shapeOf } from "./units";

/** Where a line of writing sits in the photo, and how tall its "x" is. In pixels. */
export type LineMetrics = { readonly baseline: number; readonly xHeight: number };

function median(values: readonly number[]): number | null {
    const sorted = values.toSorted((a, b) => a - b);

    return sorted[Math.floor(sorted.length / 2)] ?? null;
}

/** Fewer letters than this and a line borrows its size from the rest of the photo. */
const ENOUGH = 3;

/** A first guess, before anybody knows which letter is which: most letters are an "x" tall. */
export function guessMetrics(segments: readonly Segment[], bangla: boolean): LineMetrics[] {
    const lines = Math.max(0, ...segments.map((segment) => segment.line + 1));

    return Array.from({ length: lines }, (_, line) => {
        const own = segments.filter((segment) => segment.line === line);
        const height = median(own.map((segment) => segment.rect.height)) ?? 1;
        const letters = own.filter((segment) => segment.rect.height > height * 0.5);

        return {
            baseline:
                median(letters.map((segment) => segment.rect.y + segment.rect.height)) ?? height,
            xHeight: bangla ? height / BANGLA_BODY : height,
        };
    });
}

/**
 * The same two numbers, measured from letters whose shape is known: a "b" says
 * where the line is, a "g" does not, and both say how tall an "x" must be.
 */
export function measureLines(letters: readonly Letter[], bangla: boolean): LineMetrics[] {
    const guesses = guessMetrics(letters, bangla);
    const known = letters
        .filter((letter) => letter.label !== "")
        .map((letter) => ({ letter, shape: shapeOf(letter.label, BANGLA_BODY) }));

    const measured = guesses.map((guess, line) => {
        const own = known.filter(({ letter }) => letter.line === line);
        const baseline =
            median(
                own
                    .filter(({ shape }) => shape.bottom === 0)
                    .map(({ letter }) => letter.rect.y + letter.rect.height),
            ) ?? guess.baseline;
        const heights = own
            .filter(({ shape }) => shape.top >= 0.9)
            .map(({ letter, shape }) => (baseline - letter.rect.y) / shape.top)
            .filter((height) => height > 1);

        return { baseline, heights };
    });
    const overall = median(measured.flatMap(({ heights }) => heights));

    return measured.map(({ baseline, heights }, line) => ({
        baseline,
        xHeight: (heights.length >= ENOUGH ? median(heights) : overall) ?? guesses[line].xHeight,
    }));
}
