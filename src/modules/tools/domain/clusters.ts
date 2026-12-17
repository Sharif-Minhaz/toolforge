/**
 * Splits a word into the units a reader sees as one letter.
 *
 * Not `Intl.Segmenter`: newer engines keep a Bengali conjunct (ক্ষ) whole and
 * older ones cut it at the hasanta, so the server and the browser could put the
 * focus colour on different letters and hydration would break. These rules are
 * fixed, and they are the whole of what a word needs: marks stay on their
 * letter, a virama holds the next consonant, and joined emoji stay joined.
 */

const MARK = /[\p{M}\p{Emoji_Modifier}‌‍]/u;

/** Viramas of the Indic scripts; the letter after one belongs to the same conjunct. */
const VIRAMA = /[्্੍્୍்్್്]/u;

const ZERO_WIDTH_JOINER = "‍";

const REGIONAL_INDICATOR = /\p{Regional_Indicator}/u;

export function splitClusters(word: string): string[] {
    const clusters: string[] = [];
    let flagOpen = false;

    for (const character of word) {
        const last = clusters.at(-1);
        const previous = last === undefined ? "" : ([...last].at(-1) ?? "");
        const isFlagPart = REGIONAL_INDICATOR.test(character);
        const closesFlag: boolean = isFlagPart && flagOpen;

        const joins =
            last !== undefined &&
            (MARK.test(character) ||
                previous === ZERO_WIDTH_JOINER ||
                (VIRAMA.test(previous) && /\p{L}/u.test(character)) ||
                closesFlag);

        if (joins) {
            clusters[clusters.length - 1] = last + character;
        } else {
            clusters.push(character);
        }

        flagOpen = isFlagPart && !closesFlag;
    }

    return clusters;
}
