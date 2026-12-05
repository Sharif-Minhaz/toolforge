import type { FilterColors, FilterOptions, Rgb } from "../types";

/**
 * Raw hex literals, deliberately: these are the reader's output pixels, not
 * surfaces the theme paints — the same exception `background-remover`'s swatches
 * make. Indigo shadows into amber highlights is the classic duotone.
 */
export const DEFAULT_SHADOW_COLOR = "#1b1464";
export const DEFAULT_HIGHLIGHT_COLOR = "#f9d423";
export const DEFAULT_TINT_COLOR = "#2563eb";

/** The same three colours as bytes; a test holds the two spellings together. */
export const DEFAULT_COLORS: FilterColors = {
    shadow: [27, 20, 100],
    highlight: [249, 212, 35],
    tint: [37, 99, 235],
};

const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** `#rrggbb` to bytes, or `null` for anything else — shorthand and names included. */
export function parseHexColor(input: string): Rgb | null {
    const match = HEX_COLOR.exec(input.trim());

    if (match === null) {
        return null;
    }

    return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
}

/**
 * The colours a render will use. A half-typed hex (`#12`) falls back to the
 * default rather than to black, so the preview does not flash through nonsense
 * while somebody is typing.
 */
export function resolveColors(
    options: Pick<FilterOptions, "shadowColor" | "highlightColor" | "tintColor">,
): FilterColors {
    return {
        shadow: parseHexColor(options.shadowColor) ?? DEFAULT_COLORS.shadow,
        highlight: parseHexColor(options.highlightColor) ?? DEFAULT_COLORS.highlight,
        tint: parseHexColor(options.tintColor) ?? DEFAULT_COLORS.tint,
    };
}
