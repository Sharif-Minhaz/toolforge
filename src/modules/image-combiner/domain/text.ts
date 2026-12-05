/**
 * Shortens a string with an ellipsis until it fits a width, measured by a
 * function the caller supplies — `ctx.measureText` in the browser, a fixed
 * width per character in a test.
 *
 * Counts characters by code point, so an emoji is never cut in half, and always
 * keeps at least the ellipsis: a caption that cannot fit anything still shows
 * that it was there.
 */
export function fitText(
    text: string,
    maxWidth: number,
    measure: (candidate: string) => number,
): string {
    if (measure(text) <= maxWidth) {
        return text;
    }

    const characters = [...text];
    let low = 0;
    let high = characters.length;

    while (low < high) {
        const middle = Math.ceil((low + high) / 2);

        if (measure(`${characters.slice(0, middle).join("").trimEnd()}…`) <= maxWidth) {
            low = middle;
        } else {
            high = middle - 1;
        }
    }

    return `${characters.slice(0, low).join("").trimEnd()}…`;
}

/** Text colour for a background, by Rec. 709 luma of `#rrggbb`; dark text on light, light on dark. */
export function textColorOn(hex: string): "#111111" | "#f5f5f5" {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());

    if (match === null) {
        return "#111111";
    }

    const [r, g, b] = [match[1], match[2], match[3]].map((part) => parseInt(part, 16));

    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? "#111111" : "#f5f5f5";
}
