/** A stretch of the text a pass has taken: where it starts and how long it is. */
export type Span = { readonly start: number; readonly length: number };

/**
 * Blanks out the stretches already claimed, keeping every other index where it
 * was. A phone number is not also a number, and an email's digits are not either;
 * replacing them with spaces rather than cutting them out is what keeps the
 * offsets of everything after them valid.
 */
export function maskSpans(text: string, spans: readonly Span[]): string {
    if (spans.length === 0) {
        return text;
    }

    // Code units, not code points: the offsets come from regular expressions.
    const units = text.split("");

    for (const span of spans) {
        for (let index = span.start; index < span.start + span.length; index += 1) {
            units[index] = " ";
        }
    }

    return units.join("");
}
