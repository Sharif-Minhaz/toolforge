import { describe, expect, test } from "bun:test";

import {
    DEFAULT_OPTIONS,
    MAX_FILES,
    MAX_OUTPUT_EDGE,
} from "@/modules/image-combiner/domain/constants";
import { buildOutputFilename } from "@/modules/image-combiner/domain/filenames";
import { moveItem, planIntake, removeAt } from "@/modules/image-combiner/domain/list";
import {
    clampQuality,
    isLinear,
    qualityApplies,
    transparencySurvives,
} from "@/modules/image-combiner/domain/options";
import {
    captionFontSize,
    clampTo,
    isOutputAllowed,
    planCombine,
} from "@/modules/image-combiner/domain/plan";
import { fitText, textColorOn } from "@/modules/image-combiner/domain/text";
import {
    COMBINE_FORMATS,
    COMBINE_MODES,
    type CombineOptions,
    type LayoutPlan,
} from "@/modules/image-combiner/types";
import { combineSearchParamsSchema } from "@/modules/image-combiner/validation/combine-options";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";

function options(patch: Partial<CombineOptions>): CombineOptions {
    return { ...DEFAULT_OPTIONS, ...patch };
}

function planOf(
    sizes: { width: number; height: number }[],
    patch: Partial<CombineOptions>,
): LayoutPlan {
    const result = planCombine(sizes, options(patch));

    if (!result.ok) {
        throw new Error(`expected a plan, got ${result.reason}`);
    }

    return result.plan;
}

describe("planCombine — side by side", () => {
    test("matching heights scales every picture to the tallest, keeping its shape", () => {
        const plan = planOf(
            [
                { width: 200, height: 100 },
                { width: 100, height: 200 },
                { width: 300, height: 150 },
            ],
            { mode: "side-by-side", matchSize: true, gap: 10 },
        );

        // Targets 200 high: 200×100 → 400×200, 100×200 stays, 300×150 → 400×200.
        expect(plan.placements.map((p) => [p.x, p.y, p.width, p.height])).toEqual([
            [0, 0, 400, 200],
            [410, 0, 100, 200],
            [520, 0, 400, 200],
        ]);
        expect(plan.canvas).toEqual({ width: 920, height: 200 });
    });

    test("without matching, every picture keeps its own size and the canvas fits the tallest", () => {
        const plan = planOf(
            [
                { width: 200, height: 100 },
                { width: 100, height: 300 },
            ],
            { mode: "side-by-side", matchSize: false, gap: 0, align: "start" },
        );

        expect(plan.placements.map((p) => [p.x, p.y, p.width, p.height])).toEqual([
            [0, 0, 200, 100],
            [200, 0, 100, 300],
        ]);
        expect(plan.canvas).toEqual({ width: 300, height: 300 });
    });

    test("alignment decides where the shorter picture sits", () => {
        const sizes = [
            { width: 100, height: 100 },
            { width: 100, height: 300 },
        ];
        const at = (align: "start" | "center" | "end") =>
            planOf(sizes, { mode: "side-by-side", matchSize: false, gap: 0, align }).placements[0]
                .y;

        expect(at("start")).toBe(0);
        expect(at("center")).toBe(100);
        expect(at("end")).toBe(200);
    });

    test("the gap goes between pictures only, never at the ends", () => {
        const plan = planOf(
            [
                { width: 50, height: 50 },
                { width: 50, height: 50 },
                { width: 50, height: 50 },
            ],
            { mode: "side-by-side", matchSize: false, gap: 7 },
        );

        expect(plan.canvas.width).toBe(150 + 2 * 7);
        expect(plan.placements[0].x).toBe(0);
    });

    test("one picture is just that picture", () => {
        const plan = planOf([{ width: 640, height: 480 }], { mode: "side-by-side" });

        expect(plan.canvas).toEqual({ width: 640, height: 480 });
        expect(plan.placements).toEqual([{ index: 0, x: 0, y: 0, width: 640, height: 480 }]);
    });

    test("keeps each placement's index, so the list order is the drawing order", () => {
        const plan = planOf(
            [
                { width: 10, height: 10 },
                { width: 20, height: 10 },
            ],
            { mode: "side-by-side", matchSize: false },
        );

        expect(plan.placements.map((p) => p.index)).toEqual([0, 1]);
    });
});

describe("planCombine — stacked", () => {
    test("is the same arithmetic with the axes swapped", () => {
        const plan = planOf(
            [
                { width: 100, height: 200 },
                { width: 200, height: 100 },
            ],
            { mode: "stacked", matchSize: true, gap: 10 },
        );

        // Targets 200 wide: 100×200 → 200×400; 200×100 stays.
        expect(plan.placements.map((p) => [p.x, p.y, p.width, p.height])).toEqual([
            [0, 0, 200, 400],
            [0, 410, 200, 100],
        ]);
        expect(plan.canvas).toEqual({ width: 200, height: 510 });
    });

    test("alignment runs left to right", () => {
        const plan = planOf(
            [
                { width: 100, height: 50 },
                { width: 300, height: 50 },
            ],
            { mode: "stacked", matchSize: false, gap: 0, align: "end" },
        );

        expect(plan.placements[0].x).toBe(200);
    });
});

describe("planCombine — contact sheet", () => {
    const sheet = {
        mode: "contact-sheet",
        columns: 2,
        cellSize: 200,
        spacing: 10,
        showNames: false,
        title: "",
    } as const;

    test("lays square cells in rows, with spacing around and between", () => {
        const plan = planOf(
            [
                { width: 200, height: 200 },
                { width: 200, height: 200 },
                { width: 200, height: 200 },
            ],
            sheet,
        );

        // 2 columns, 2 rows: width = 10 + 2·(200+10), height = 10 + 2·(200+10).
        expect(plan.canvas).toEqual({ width: 430, height: 430 });
        expect(plan.placements.map((p) => [p.x, p.y])).toEqual([
            [10, 10],
            [220, 10],
            [10, 220],
        ]);
    });

    test("fits each picture inside its cell and centres it", () => {
        const plan = planOf([{ width: 400, height: 100 }], { ...sheet, columns: 1 });

        // 400×100 into 200×200 → 200×50, centred vertically: (200−50)/2 = 75.
        expect(plan.placements[0]).toEqual({ index: 0, x: 10, y: 85, width: 200, height: 50 });
    });

    test("upscales a small picture to fill its cell", () => {
        const plan = planOf([{ width: 50, height: 50 }], { ...sheet, columns: 1 });

        expect([plan.placements[0].width, plan.placements[0].height]).toEqual([200, 200]);
    });

    test("never has more columns than pictures", () => {
        const plan = planOf([{ width: 10, height: 10 }], { ...sheet, columns: 6 });

        expect(plan.canvas.width).toBe(10 + 1 * (200 + 10));
    });

    test("names add a band under each cell and one caption per picture", () => {
        const plain = planOf([{ width: 10, height: 10 }], { ...sheet, columns: 1 });
        const named = planOf([{ width: 10, height: 10 }], {
            ...sheet,
            columns: 1,
            showNames: true,
        });

        expect(named.captions).toHaveLength(1);
        expect(plain.captions).toHaveLength(0);
        expect(named.canvas.height).toBeGreaterThan(plain.canvas.height);
        expect(named.captions[0].y).toBe(10 + 200);
        expect(named.captions[0].width).toBe(200);
    });

    test("a title adds a band across the top and pushes the cells down", () => {
        const plain = planOf([{ width: 10, height: 10 }], { ...sheet, columns: 1 });
        const titled = planOf([{ width: 10, height: 10 }], {
            ...sheet,
            columns: 1,
            title: "Shoot",
        });

        expect(titled.title).not.toBeNull();
        expect(titled.title?.width).toBe(titled.canvas.width);
        expect(titled.placements[0].y).toBeGreaterThan(plain.placements[0].y);
        expect(plain.title).toBeNull();
    });

    test("a title of only spaces is no title", () => {
        expect(planOf([{ width: 10, height: 10 }], { ...sheet, title: "   " }).title).toBeNull();
    });

    test("caption text scales with the cell inside a legible range", () => {
        expect(captionFontSize(120)).toBe(11);
        expect(captionFontSize(360)).toBe(20);
        expect(captionFontSize(800)).toBe(26);
    });
});

describe("planCombine — limits", () => {
    test("no pictures is a named refusal, not an empty plan", () => {
        expect(planCombine([], DEFAULT_OPTIONS)).toEqual({ ok: false, reason: "no_images" });
    });

    test("an output too wide for a canvas is refused by name", () => {
        const sizes = Array.from({ length: 5 }, () => ({ width: 4000, height: 100 }));

        expect(planCombine(sizes, options({ mode: "side-by-side", matchSize: false }))).toEqual({
            ok: false,
            reason: "output_too_large",
        });
    });

    test("the limit is on the edge and on the pixel count", () => {
        expect(isOutputAllowed({ width: MAX_OUTPUT_EDGE, height: 1 })).toBe(true);
        expect(isOutputAllowed({ width: MAX_OUTPUT_EDGE + 1, height: 1 })).toBe(false);
        expect(isOutputAllowed({ width: 12_000, height: 12_000 })).toBe(false);
        expect(isOutputAllowed({ width: 0, height: 10 })).toBe(false);
    });

    test("matching a tall picture to a very tall one can cross the limit", () => {
        const result = planCombine(
            [
                { width: 100, height: 20_000 },
                { width: 100, height: 100 },
            ],
            options({ mode: "side-by-side", matchSize: true }),
        );

        expect(result.ok).toBe(false);
    });
});

describe("list helpers", () => {
    test("moveItem moves one entry and leaves the others in order", () => {
        expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
        expect(moveItem(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    });

    test("an out-of-range or null move changes nothing, and never mutates", () => {
        const original = ["a", "b", "c"];

        expect(moveItem(original, 1, 1)).toEqual(["a", "b", "c"]);
        expect(moveItem(original, -1, 1)).toEqual(["a", "b", "c"]);
        expect(moveItem(original, 0, 9)).toEqual(["a", "b", "c"]);
        expect(original).toEqual(["a", "b", "c"]);
    });

    test("removeAt drops one entry", () => {
        expect(removeAt(["a", "b", "c"], 1)).toEqual(["a", "c"]);
        expect(removeAt(["a"], 5)).toEqual(["a"]);
    });

    test("planIntake takes what fits and reports the rest", () => {
        expect(planIntake(0, 5)).toEqual({ accepted: 5, skipped: 0 });
        expect(planIntake(MAX_FILES - 2, 5)).toEqual({ accepted: 2, skipped: 3 });
        expect(planIntake(MAX_FILES, 3)).toEqual({ accepted: 0, skipped: 3 });
        expect(planIntake(MAX_FILES + 10, 3)).toEqual({ accepted: 0, skipped: 3 });
        expect(planIntake(0, 0)).toEqual({ accepted: 0, skipped: 0 });
    });
});

describe("fitText", () => {
    // Every character is 10 wide, so the arithmetic is checkable by hand.
    const measure = (text: string) => text.length * 10;

    test("leaves text that fits exactly as it is", () => {
        expect(fitText("hello", 50, measure)).toBe("hello");
        expect(fitText("hello", 100, measure)).toBe("hello");
    });

    test("cuts with an ellipsis so the result fits", () => {
        const out = fitText("a-very-long-file-name.png", 100, measure);

        expect(out.endsWith("…")).toBe(true);
        expect(measure(out)).toBeLessThanOrEqual(100);
        // And it kept as much as fits: nine characters plus the ellipsis.
        expect(out).toBe("a-very-lo…");
    });

    test("always keeps at least the ellipsis", () => {
        expect(fitText("anything", 5, measure)).toBe("…");
    });

    test("never cuts an emoji in half", () => {
        const out = fitText("😀😀😀😀😀😀", 40, (text) => [...text].length * 10);

        expect(out).toBe("😀😀😀…");
    });
});

describe("textColorOn", () => {
    test("dark text on light backgrounds, light on dark, dark when unreadable", () => {
        expect(textColorOn("#ffffff")).toBe("#111111");
        expect(textColorOn("#f4f0e8")).toBe("#111111");
        expect(textColorOn("#000000")).toBe("#f5f5f5");
        expect(textColorOn("#1b1464")).toBe("#f5f5f5");
        expect(textColorOn("nonsense")).toBe("#111111");
    });
});

describe("options and names", () => {
    test("clamps", () => {
        expect(clampTo(-5, 0, 200)).toBe(0);
        expect(clampTo(999, 0, 200)).toBe(200);
        expect(clampQuality(1)).toBe(10);
    });

    test("which controls apply", () => {
        expect(qualityApplies("png")).toBe(false);
        expect(qualityApplies("jpeg")).toBe(true);
        expect(transparencySurvives("jpeg")).toBe(false);
        expect(transparencySurvives("png")).toBe(true);
        expect(transparencySurvives("webp")).toBe(true);
        expect(isLinear("contact-sheet")).toBe(false);
        expect(isLinear("stacked")).toBe(true);
    });

    test("names the result for what it is", () => {
        expect(buildOutputFilename("side-by-side", "png")).toBe("combined.png");
        expect(buildOutputFilename("contact-sheet", "jpeg")).toBe("contact-sheet.jpg");

        for (const mode of COMBINE_MODES) {
            for (const format of COMBINE_FORMATS) {
                expect(
                    buildOutputFilename(mode, format).endsWith(
                        `.${RASTER_FORMAT_EXTENSIONS[format]}`,
                    ),
                ).toBe(true);
            }
        }
    });

    test("search params degrade one field at a time", () => {
        expect(
            combineSearchParamsSchema.parse({ mode: "contact-sheet", columns: "99", cell: "300" }),
        ).toEqual({
            mode: "contact-sheet",
            columns: undefined,
            cell: 300,
            align: undefined,
            gap: undefined,
            spacing: undefined,
            format: undefined,
            quality: undefined,
        });
        expect(combineSearchParamsSchema.parse({})).toEqual({});
    });
});
