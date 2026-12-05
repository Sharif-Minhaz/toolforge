import { characterFor } from "./alphabet";
import { MAX_SKIPPED_LISTED, UNKNOWN_CHARACTER } from "./constants";

export type Decoded = {
    readonly text: string;
    readonly skipped: readonly string[];
    readonly skippedCount: number;
};

/** Every glyph a pasted dot comes as: ASCII, middle dot, bullet, fullwidth, and the like. */
const DOT_GLYPHS = /[.·•∙⋅．・]/gu;

/** Every dash a word processor or a keyboard layout might have made out of `-`. */
const DASH_GLYPHS = /[-_‐‑‒–—―−﹘﹣－━]/gu;

/** What the input is allowed to be made of before it counts as Morse at all. */
const MORSE_ONLY = /^[\s.·•∙⋅．・\-_‐-―−﹘﹣－━/|]*$/u;

/** True when the text is nothing but dots, dashes, spaces and word separators. */
export function looksLikeMorse(input: string): boolean {
    return input.trim().length > 0 && MORSE_ONLY.test(input);
}

/** Folds every glyph spelling of a dot or a dash to the plain `.` and `-` the table uses. */
export function normalizeGlyphs(input: string): string {
    return input.replace(DOT_GLYPHS, ".").replace(DASH_GLYPHS, "-");
}

/**
 * Morse to text.
 *
 * A word ends at `/`, `|`, or a gap of three or more spaces — the spoken gap
 * between words is seven units and between letters three, so three spaces is the
 * shortest run that can only be a word break. Single and double spaces separate
 * letters. Lines are decoded on their own and kept.
 *
 * A group that matches no character becomes a replacement mark and is reported,
 * so a typo in the middle of a message is visible in the output instead of
 * silently closing up the text.
 */
export function decodeMorse(input: string): Decoded {
    const skipped: string[] = [];
    const seen = new Set<string>();
    let skippedCount = 0;

    function skip(group: string): void {
        skippedCount += 1;

        if (!seen.has(group) && skipped.length < MAX_SKIPPED_LISTED) {
            seen.add(group);
            skipped.push(group);
        }
    }

    const lines = normalizeGlyphs(input)
        .split(/\r\n|\r|\n/u)
        .map((line) => {
            const words = line
                .split(/\s*[/|]\s*|\s{3,}/u)
                .map((word) => word.trim())
                .filter((word) => word.length > 0);

            return words
                .map((word) =>
                    word
                        .split(/\s+/u)
                        .filter((group) => group.length > 0)
                        .map((group) => {
                            const character = characterFor(group);

                            if (character === undefined) {
                                skip(group);

                                return UNKNOWN_CHARACTER;
                            }

                            return character;
                        })
                        .join(""),
                )
                .join(" ");
        });

    return { text: lines.join("\n"), skipped, skippedCount };
}
