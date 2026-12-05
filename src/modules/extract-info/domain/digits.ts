/**
 * Digit sets that are each one UTF-16 code unit and map straight onto 0–9:
 * Bangla, Devanagari, Arabic-Indic and Extended Arabic-Indic.
 *
 * Length-preserving on purpose. The patterns run over the ASCII-digit copy and
 * the matches are cut back out of the original at the same indices, so a number
 * written `১২৩` is reported as written and normalised as `123` without a single
 * offset needing to be translated.
 */
const DIGIT_BASES = [0x09e6, 0x0966, 0x0660, 0x06f0] as const;

export function toAsciiDigits(text: string): string {
    let converted = "";

    for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index);
        let ascii: number | null = null;

        for (const base of DIGIT_BASES) {
            if (code >= base && code <= base + 9) {
                ascii = 0x30 + (code - base);
                break;
            }
        }

        converted += ascii === null ? text[index] : String.fromCharCode(ascii);
    }

    return converted;
}
