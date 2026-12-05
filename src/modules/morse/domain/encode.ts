import { MAX_SKIPPED_LISTED, WORD_SEPARATOR } from "./constants";
import { patternFor } from "./alphabet";

export type Encoded = {
    readonly text: string;
    readonly skipped: readonly string[];
    readonly skippedCount: number;
};

/**
 * Accents fold to their base letter first: Morse has no `é` of its own in the
 * everyday table, and `CAFE` is what an operator would send. Decomposed, then
 * the combining marks dropped, so `é`, `ñ` and `ü` all land on a letter Morse
 * has. Anything that still has no code afterwards is skipped and reported.
 */
function fold(character: string): string {
    return character.normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * Text to Morse.
 *
 * Each line is encoded on its own and the line breaks are kept, so a pasted
 * list of words stays a list. Within a line, letters are separated by a space
 * and words by ` / `. A character Morse has no code for is skipped, not guessed
 * at, and a word that is left with nothing disappears rather than leaving an
 * empty gap in the code — `Hello ✓ World` is `Hello / World`, not
 * `Hello /  / World`.
 */
export function encodeMorse(input: string): Encoded {
    const skipped: string[] = [];
    const seen = new Set<string>();
    let skippedCount = 0;

    function skip(character: string): void {
        skippedCount += 1;

        if (!seen.has(character) && skipped.length < MAX_SKIPPED_LISTED) {
            seen.add(character);
            skipped.push(character);
        }
    }

    const lines = input.split(/\r\n|\r|\n/u).map((line) => {
        const words = line.split(/\s+/u).filter((word) => word.length > 0);
        const encodedWords: string[] = [];

        for (const word of words) {
            const letters: string[] = [];

            for (const original of word) {
                const folded = fold(original).toUpperCase();
                // A character can fold to several (a ligature), or to none (a bare
                // combining mark); each part is looked up on its own.
                let found = false;

                for (const part of folded) {
                    const pattern = patternFor(part);

                    if (pattern === undefined) {
                        skip(original);
                    } else {
                        letters.push(pattern);
                        found = true;
                    }
                }

                if (folded.length === 0 && !found) {
                    skip(original);
                }
            }

            if (letters.length > 0) {
                encodedWords.push(letters.join(" "));
            }
        }

        return encodedWords.join(WORD_SEPARATOR);
    });

    return { text: lines.join("\n"), skipped, skippedCount };
}
