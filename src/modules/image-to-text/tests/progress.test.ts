import { describe, expect, test } from "bun:test";

import { fitWithinPixels } from "../domain/recognize";

describe("fitWithinPixels", () => {
    test("leaves a picture under the ceiling alone", () => {
        expect(fitWithinPixels({ width: 1920, height: 1080 }, 8_300_000)).toEqual({
            width: 1920,
            height: 1080,
        });
    });

    test("scales a larger one down to fit, keeping its proportions", () => {
        const fitted = fitWithinPixels({ width: 8000, height: 6000 }, 8_300_000);

        expect(fitted.width * fitted.height).toBeLessThanOrEqual(8_300_000);
        expect(fitted.width / fitted.height).toBeCloseTo(4 / 3, 2);
        expect(fitted.width).toBeGreaterThan(3300);
    });

    test("never collapses an edge to zero", () => {
        expect(fitWithinPixels({ width: 100_000, height: 1 }, 1000).height).toBe(1);
    });
});
