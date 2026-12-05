import { describe, expect, test } from "bun:test";

import { DEFAULT_OPTIONS } from "@/modules/image-filters/domain/constants";
import { buildOutputFilename } from "@/modules/image-filters/domain/filenames";
import {
    DEFAULT_COLORS,
    DEFAULT_HIGHLIGHT_COLOR,
    DEFAULT_SHADOW_COLOR,
    DEFAULT_TINT_COLOR,
    parseHexColor,
    resolveColors,
} from "@/modules/image-filters/domain/colors";
import {
    clampStrength,
    COLOR_INPUTS,
    defaultStrength,
    isBipolar,
    LOOKS,
    strengthApplies,
} from "@/modules/image-filters/domain/looks";
import { clampQuality, qualityApplies } from "@/modules/image-filters/domain/options";
import { filterSearchParamsSchema } from "@/modules/image-filters/validation/filter-options";
import { FILTER_IDS, FILTER_OUTPUT_FORMATS } from "@/modules/image-filters/types";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";

describe("clamps", () => {
    test("a blend look stays within 0–100 and is a whole number", () => {
        expect(clampStrength(-4, "sepia")).toBe(0);
        expect(clampStrength(140, "sepia")).toBe(100);
        expect(clampStrength(33.6, "sepia")).toBe(34);
    });

    test("a two-way look runs from −100 to 100", () => {
        expect(clampStrength(-140, "hue")).toBe(-100);
        expect(clampStrength(-40, "hue")).toBe(-40);
        expect(clampStrength(140, "hue")).toBe(100);
    });

    test("quality stays within 10–100", () => {
        expect(clampQuality(0)).toBe(10);
        expect(clampQuality(500)).toBe(100);
    });
});

describe("looks", () => {
    test("every look has a spec, and its default sits inside its own range", () => {
        for (const filter of FILTER_IDS) {
            const { min, max } = LOOKS[filter];

            expect(defaultStrength(filter)).toBeGreaterThanOrEqual(min);
            expect(defaultStrength(filter)).toBeLessThanOrEqual(max);
            // Zero must be reachable and mean "no change": the one property
            // every look shares.
            expect(min).toBeLessThanOrEqual(0);
        }
    });

    test("exactly the adjustments that go both ways are bipolar", () => {
        expect(FILTER_IDS.filter(isBipolar)).toEqual([
            "gamma",
            "brightness",
            "contrast",
            "hue",
            "temperature",
        ]);
    });

    test("a look picked from the grid starts somewhere that shows something", () => {
        for (const filter of FILTER_IDS) {
            if (filter !== "none") {
                expect(defaultStrength(filter)).not.toBe(0);
            }
        }
    });

    test("only duotone and colorize ask for a colour", () => {
        expect(Object.keys(COLOR_INPUTS).sort()).toEqual(["colorize", "duotone"]);
    });
});

describe("colours", () => {
    test("reads #rrggbb in either case and nothing else", () => {
        expect(parseHexColor("#1b1464")).toEqual([27, 20, 100]);
        expect(parseHexColor("#F9D423")).toEqual([249, 212, 35]);
        expect(parseHexColor(" #2563eb ")).toEqual([37, 99, 235]);
        expect(parseHexColor("#fff")).toBeNull();
        expect(parseHexColor("2563eb")).toBeNull();
        expect(parseHexColor("red")).toBeNull();
        expect(parseHexColor("")).toBeNull();
    });

    test("the default hex strings and default bytes are the same colours", () => {
        expect(parseHexColor(DEFAULT_SHADOW_COLOR)).toEqual(DEFAULT_COLORS.shadow);
        expect(parseHexColor(DEFAULT_HIGHLIGHT_COLOR)).toEqual(DEFAULT_COLORS.highlight);
        expect(parseHexColor(DEFAULT_TINT_COLOR)).toEqual(DEFAULT_COLORS.tint);
    });

    test("a half-typed colour falls back to the default, not to black", () => {
        expect(
            resolveColors({ shadowColor: "#12", highlightColor: "#ffffff", tintColor: "" }),
        ).toEqual({
            shadow: DEFAULT_COLORS.shadow,
            highlight: [255, 255, 255],
            tint: DEFAULT_COLORS.tint,
        });
    });
});

describe("which controls apply", () => {
    test("quality is dead for PNG only", () => {
        expect(qualityApplies("png")).toBe(false);
        expect(qualityApplies("jpeg")).toBe(true);
        expect(qualityApplies("webp")).toBe(true);
    });

    test("strength is dead on the original", () => {
        expect(strengthApplies("none")).toBe(false);
        expect(strengthApplies("sepia")).toBe(true);
    });
});

describe("buildOutputFilename", () => {
    test("names the look the file wears", () => {
        expect(buildOutputFilename("holiday.jpg", "sepia", "png")).toBe("holiday-sepia.png");
    });

    test("an unfiltered export is a copy, not a 'none'", () => {
        expect(buildOutputFilename("holiday.jpg", "none", "webp")).toBe("holiday-copy.webp");
    });

    test("uses each format's own extension", () => {
        for (const format of FILTER_OUTPUT_FORMATS) {
            expect(buildOutputFilename("x.bin", "noir", format)).toBe(
                `x-noir.${RASTER_FORMAT_EXTENSIONS[format]}`,
            );
        }
    });
});

describe("filterSearchParamsSchema", () => {
    test("reads a full, valid link", () => {
        expect(
            filterSearchParamsSchema.parse({
                filter: "sepia",
                strength: "70",
                format: "jpeg",
                quality: "80",
            }),
        ).toEqual({ filter: "sepia", strength: 70, format: "jpeg", quality: 80 });
    });

    test("accepts a negative strength and a colour; the page narrows them per look", () => {
        expect(
            filterSearchParamsSchema.parse({
                filter: "hue",
                strength: "-40",
                shadow: "#1b1464",
                tint: "blue",
            }),
        ).toEqual({
            filter: "hue",
            strength: -40,
            shadow: "#1b1464",
            highlight: undefined,
            tint: undefined,
            format: undefined,
            quality: undefined,
        });
    });

    test("one bad field degrades alone", () => {
        expect(
            filterSearchParamsSchema.parse({ filter: "sepia", strength: "999", format: "bmp" }),
        ).toEqual({ filter: "sepia", strength: undefined, format: undefined, quality: undefined });
    });

    test("an empty query is all defaults", () => {
        expect(filterSearchParamsSchema.parse({})).toEqual({});
    });
});

test("the defaults name a real look and a format the tool writes", () => {
    expect(DEFAULT_OPTIONS.filter).toBe("none");
    expect(FILTER_OUTPUT_FORMATS).toContain(DEFAULT_OPTIONS.format);
});
