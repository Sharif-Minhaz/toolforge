import { describe, expect, test } from "bun:test";

import { MAX_COMBINE_IMAGES, planCombine, type CombineOptions } from "../src/core/combine-plan";

const row: CombineOptions = { direction: "horizontal", columns: 2, gap: 0 };
const wide = { width: 400, height: 200 };
const tall = { width: 100, height: 300 };

describe("combine plan", () => {
    test("a row is as tall as the shortest picture and never scales anything up", () => {
        const plan = planCombine([wide, tall], row);

        expect(plan.ok).toBe(true);

        if (plan.ok) {
            expect(plan.height).toBe(200);
            expect(plan.placements[0]).toEqual({ x: 0, y: 0, width: 400, height: 200 });
            // 100 × 300 scaled to 200 tall is 67 wide.
            expect(plan.placements[1]).toEqual({ x: 400, y: 0, width: 67, height: 200 });
            expect(plan.width).toBe(467);
        }
    });

    test("a column is as wide as the narrowest picture", () => {
        const plan = planCombine([wide, tall], { ...row, direction: "vertical" });

        expect(plan.ok && plan.width).toBe(100);
        expect(plan.ok && plan.placements[0]).toEqual({ x: 0, y: 0, width: 100, height: 50 });
        expect(plan.ok && plan.height).toBe(350);
    });

    test("the gap goes between pictures and not at the ends", () => {
        const plan = planCombine([wide, wide, wide], { ...row, gap: 10 });

        expect(plan.ok && plan.width).toBe(1220);
        expect(plan.ok && plan.placements.map((place) => place.x)).toEqual([0, 410, 820]);
    });

    test("a grid centres each picture in an equal cell", () => {
        const plan = planCombine([wide, tall, wide, tall], {
            direction: "grid",
            columns: 2,
            gap: 4,
        });

        expect(plan.ok).toBe(true);

        if (plan.ok) {
            // Cells are the smallest width by the smallest height: 100 × 200.
            expect(plan.width).toBe(204);
            expect(plan.height).toBe(404);
            expect(plan.placements).toHaveLength(4);
        }
    });

    test("more columns than pictures is one row", () => {
        const plan = planCombine([wide, wide], { direction: "grid", columns: 8, gap: 0 });

        expect(plan.ok && plan.height).toBe(200);
    });

    test("every refusal keeps its own name", () => {
        expect(planCombine([], row)).toEqual({ ok: false, refusal: "no_images" });
        expect(
            planCombine(
                Array.from({ length: MAX_COMBINE_IMAGES + 1 }, () => wide),
                row,
            ),
        ).toEqual({
            ok: false,
            refusal: "too_many_images",
        });
        expect(planCombine([wide], { ...row, gap: -1 })).toEqual({
            ok: false,
            refusal: "bad_size",
        });
        expect(planCombine([wide], { ...row, gap: 1.5 })).toEqual({
            ok: false,
            refusal: "bad_size",
        });
        expect(planCombine([{ width: 0, height: 10 }], row)).toEqual({
            ok: false,
            refusal: "bad_size",
        });
        expect(
            planCombine(
                [
                    { width: 20_000, height: 20_000 },
                    { width: 20_000, height: 20_000 },
                ],
                row,
            ),
        ).toEqual({ ok: false, refusal: "too_many_pixels" });
    });
});
