import { describe, expect, test } from "bun:test";

import {
    formatColor,
    formatCss,
    readableOn,
    sharesAsPercent,
    toHex,
    toHsl,
    toRgb,
} from "@/modules/color-extractor/domain/format";
import { colorAt } from "@/modules/color-extractor/domain/sample";
import { PALETTE_FORMATS, type ExtractedColor } from "@/modules/color-extractor/types";
import { extractorSearchParamsSchema } from "@/modules/color-extractor/validation/extractor-options";
import { DEFAULT_OPTIONS } from "@/modules/color-extractor/domain/constants";

function color(r: number, g: number, b: number, share = 0.5): ExtractedColor {
    return { r, g, b, share };
}

describe("colour spellings", () => {
    test("hex is lowercase and zero-padded", () => {
        expect(toHex(color(11, 7, 6))).toBe("#0b0706");
        expect(toHex(color(255, 255, 255))).toBe("#ffffff");
        expect(toHex(color(0, 0, 0))).toBe("#000000");
    });

    test("rgb", () => {
        expect(toRgb(color(11, 7, 6))).toBe("rgb(11, 7, 6)");
    });

    // Tailwind's published conversions: blue-500 is hsl(217 91% 60%), blue-600 hsl(221 83% 53%).
    test("hsl matches published conversions", () => {
        expect(toHsl(color(59, 130, 246))).toBe("hsl(217, 91%, 60%)");
        expect(toHsl(color(37, 99, 235))).toBe("hsl(221, 83%, 53%)");
    });

    test("hsl of the primaries, white, black and a grey", () => {
        expect(toHsl(color(255, 0, 0))).toBe("hsl(0, 100%, 50%)");
        expect(toHsl(color(0, 255, 0))).toBe("hsl(120, 100%, 50%)");
        expect(toHsl(color(0, 0, 255))).toBe("hsl(240, 100%, 50%)");
        expect(toHsl(color(255, 255, 255))).toBe("hsl(0, 0%, 100%)");
        expect(toHsl(color(0, 0, 0))).toBe("hsl(0, 0%, 0%)");
        expect(toHsl(color(128, 128, 128))).toBe("hsl(0, 0%, 50%)");
    });

    test("hue wraps below zero instead of going negative", () => {
        // Magenta-leaning red: green below blue puts the raw hue under zero.
        expect(toHsl(color(255, 0, 64))).toBe("hsl(345, 100%, 50%)");
    });

    test("formatColor dispatches on every format", () => {
        for (const format of PALETTE_FORMATS) {
            expect(formatColor(color(1, 2, 3), format).length).toBeGreaterThan(0);
        }
    });
});

describe("formatCss", () => {
    test("numbers the properties from 1, in the order given, in the chosen format", () => {
        expect(formatCss([color(11, 7, 6), color(33, 40, 43)], "hex")).toBe(
            ":root {\n  --color-1: #0b0706;\n  --color-2: #21282b;\n}",
        );
        expect(formatCss([color(255, 0, 0)], "hsl")).toBe(
            ":root {\n  --color-1: hsl(0, 100%, 50%);\n}",
        );
    });

    test("an empty palette is an empty string, not an empty rule", () => {
        expect(formatCss([], "hex")).toBe("");
    });
});

describe("sharesAsPercent", () => {
    test("always adds up to exactly 100", () => {
        const awkward = [
            [1 / 3, 1 / 3, 1 / 3],
            [0.255, 0.255, 0.255, 0.235],
            [0.4, 0.14, 0.12, 0.12, 0.07, 0.05, 0.05, 0.05],
        ];

        for (const shares of awkward) {
            const total = shares.reduce((sum, value) => sum + value, 0);
            const colors = shares.map((value) => color(0, 0, 0, value / total));

            expect(sharesAsPercent(colors).reduce((sum, value) => sum + value, 0)).toBe(100);
        }
    });

    test("an exact split stays exact", () => {
        expect(sharesAsPercent([color(0, 0, 0, 0.75), color(0, 0, 0, 0.25)])).toEqual([75, 25]);
    });

    test("never moves a share by more than one point", () => {
        const colors = [0.333, 0.333, 0.334].map((share) => color(0, 0, 0, share));

        for (const [index, percent] of sharesAsPercent(colors).entries()) {
            expect(Math.abs(percent - colors[index].share * 100)).toBeLessThan(1);
        }
    });

    test("empty in, empty out", () => {
        expect(sharesAsPercent([])).toEqual([]);
    });
});

describe("readableOn", () => {
    test("light text on dark colours and dark text on light ones", () => {
        expect(readableOn(color(11, 7, 6))).toBe("light");
        expect(readableOn(color(255, 255, 255))).toBe("dark");
        expect(readableOn(color(227, 205, 180))).toBe("dark");
        expect(readableOn(color(112, 32, 29))).toBe("light");
    });
});

describe("colorAt", () => {
    // 2 × 2: red, green / blue, transparent.
    const data = new Uint8ClampedArray([
        255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0,
    ]);

    test("maps a fraction of the frame to the pixel under it", () => {
        expect(colorAt(data, 2, 2, 0.1, 0.1)).toEqual({ r: 255, g: 0, b: 0 });
        expect(colorAt(data, 2, 2, 0.9, 0.1)).toEqual({ r: 0, g: 255, b: 0 });
        expect(colorAt(data, 2, 2, 0.1, 0.9)).toEqual({ r: 0, g: 0, b: 255 });
    });

    test("the far edge belongs to the last pixel, not one past it", () => {
        expect(colorAt(data, 2, 2, 1, 0)).toEqual({ r: 0, g: 255, b: 0 });
    });

    test("a point just outside is clamped inside", () => {
        expect(colorAt(data, 2, 2, -0.2, -0.2)).toEqual({ r: 255, g: 0, b: 0 });
        expect(colorAt(data, 2, 2, 1.4, 0.2)).toEqual({ r: 0, g: 255, b: 0 });
    });

    test("a transparent pixel has no colour to copy", () => {
        expect(colorAt(data, 2, 2, 0.9, 0.9)).toBeNull();
    });
});

describe("extractorSearchParamsSchema", () => {
    test("reads a valid link", () => {
        expect(extractorSearchParamsSchema.parse({ count: "6", format: "hsl" })).toEqual({
            count: 6,
            format: "hsl",
        });
    });

    test("one bad field degrades alone", () => {
        expect(extractorSearchParamsSchema.parse({ count: "99", format: "rgb" })).toEqual({
            count: undefined,
            format: "rgb",
        });
    });

    test("the defaults are inside the schema", () => {
        expect(extractorSearchParamsSchema.parse(DEFAULT_OPTIONS)).toEqual(DEFAULT_OPTIONS);
    });
});
