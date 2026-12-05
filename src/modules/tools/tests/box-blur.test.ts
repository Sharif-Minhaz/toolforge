import { describe, expect, test } from "bun:test";

import { boxBlur } from "@/modules/tools/domain/box-blur";

function solid(r: number, g: number, b: number, a: number, width: number, height: number) {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let index = 0; index < data.length; index += 4) {
        data.set([r, g, b, a], index);
    }

    return data;
}

describe("boxBlur", () => {
    test("a radius under one is an exact copy, not the same array", () => {
        const data = solid(10, 20, 30, 255, 4, 4);
        const out = boxBlur(data, 4, 4, 0);

        expect([...out]).toEqual([...data]);
        expect(out).not.toBe(data);
    });

    test("leaves a flat picture flat", () => {
        const out = boxBlur(solid(90, 120, 150, 255, 20, 20), 20, 20, 3);

        for (let index = 0; index < out.length; index += 4) {
            expect([out[index], out[index + 1], out[index + 2]]).toEqual([90, 120, 150]);
        }
    });

    test("spreads a single bright pixel and keeps the total brightness", () => {
        const data = solid(0, 0, 0, 255, 21, 21);
        const centre = (10 * 21 + 10) * 4;

        data[centre] = 255;

        const out = boxBlur(data, 21, 21, 2);

        expect(out[centre]).toBeLessThan(255);
        expect(out[centre + 4]).toBeGreaterThan(0);

        let total = 0;

        for (let index = 0; index < out.length; index += 4) {
            total += out[index];
        }

        // 255 of red in, give or take the rounding of three passes in two directions.
        expect(Math.abs(total - 255)).toBeLessThan(30);
    });

    test("copies alpha across untouched", () => {
        const data = solid(200, 100, 50, 77, 6, 6);
        data[3] = 255;

        const out = boxBlur(data, 6, 6, 2);

        expect(out[3]).toBe(255);
        expect(out[7]).toBe(77);
    });

    test("never writes to its input", () => {
        const data = solid(1, 2, 3, 255, 8, 8);
        data[0] = 200;

        const before = [...data];

        boxBlur(data, 8, 8, 2);

        expect([...data]).toEqual(before);
    });
});
