import type { ExtractedColor, PaletteFormat } from "../types";

function hexPair(value: number): string {
    return value.toString(16).padStart(2, "0");
}

/** `#rrggbb`, lowercase, as a CSS author would type it. */
export function toHex(color: Pick<ExtractedColor, "r" | "g" | "b">): string {
    return `#${hexPair(color.r)}${hexPair(color.g)}${hexPair(color.b)}`;
}

export function toRgb(color: Pick<ExtractedColor, "r" | "g" | "b">): string {
    return `rgb(${color.r}, ${color.g}, ${color.b})`;
}

/** Whole-number hue, saturation and lightness, the way CSS and design tools show them. */
export function toHslParts(color: Pick<ExtractedColor, "r" | "g" | "b">): [number, number, number] {
    const r = color.r / 255;
    const g = color.g / 255;
    const b = color.b / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lightness = (max + min) / 2;
    const delta = max - min;

    if (delta === 0) {
        return [0, 0, Math.round(lightness * 100)];
    }

    const saturation = delta / (1 - Math.abs(2 * lightness - 1));
    let hue: number;

    if (max === r) {
        hue = ((g - b) / delta) % 6;
    } else if (max === g) {
        hue = (b - r) / delta + 2;
    } else {
        hue = (r - g) / delta + 4;
    }

    return [
        Math.round((((hue * 60) % 360) + 360) % 360) % 360,
        Math.round(saturation * 100),
        Math.round(lightness * 100),
    ];
}

export function toHsl(color: Pick<ExtractedColor, "r" | "g" | "b">): string {
    const [h, s, l] = toHslParts(color);

    return `hsl(${h}, ${s}%, ${l}%)`;
}

export function formatColor(
    color: Pick<ExtractedColor, "r" | "g" | "b">,
    format: PaletteFormat,
): string {
    switch (format) {
        case "hex":
            return toHex(color);
        case "rgb":
            return toRgb(color);
        case "hsl":
            return toHsl(color);
    }
}

/**
 * A `:root` block of custom properties, in the format the reader chose. Numbered
 * from 1 in share order, so `--color-1` is always the dominant colour.
 */
export function formatCss(colors: readonly ExtractedColor[], format: PaletteFormat): string {
    if (colors.length === 0) {
        return "";
    }

    const lines = colors.map(
        (color, index) => `  --color-${index + 1}: ${formatColor(color, format)};`,
    );

    return [":root {", ...lines, "}"].join("\n");
}

/**
 * Shares as whole percentages that add up to exactly 100.
 *
 * Rounding each independently can give 99 or 101, and a palette that does not
 * add up reads as a bug. The largest-remainder method floors every share and
 * hands the leftover points to the entries that lost the most in flooring.
 */
export function sharesAsPercent(colors: readonly ExtractedColor[]): number[] {
    if (colors.length === 0) {
        return [];
    }

    const exact = colors.map((color) => color.share * 100);
    const floors = exact.map((value) => Math.floor(value));
    let remaining = 100 - floors.reduce((total, value) => total + value, 0);

    const byRemainder = exact
        .map((value, index) => ({ index, remainder: value - floors[index] }))
        .sort((a, b) => b.remainder - a.remainder || a.index - b.index);

    for (const { index } of byRemainder) {
        if (remaining <= 0) {
            break;
        }

        floors[index] += 1;
        remaining -= 1;
    }

    return floors;
}

/**
 * Whether text on this colour should be light or dark, by Rec. 709 luma. The
 * labels on a swatch sit on the reader's picture colours, not on a theme
 * surface, so a theme token cannot be right for them.
 */
export function readableOn(color: Pick<ExtractedColor, "r" | "g" | "b">): "light" | "dark" {
    return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b > 150 ? "dark" : "light";
}
