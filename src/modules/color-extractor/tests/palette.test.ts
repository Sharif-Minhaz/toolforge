import { describe, expect, test } from "bun:test";

import {
    BIN_COUNT,
    binIndex,
    buildHistogram,
    sampleStep,
} from "@/modules/color-extractor/domain/histogram";
import { clampCount, extractPalette } from "@/modules/color-extractor/domain/palette";
import { MAX_COUNT, MIN_COUNT } from "@/modules/color-extractor/domain/constants";

type Block = {
    readonly rgb: readonly [number, number, number];
    readonly pixels: number;
    readonly alpha?: number;
};

/** A picture made of runs of colour, in order, one pixel tall. */
function strip(blocks: readonly Block[]): {
    data: Uint8ClampedArray;
    width: number;
    height: number;
} {
    const width = blocks.reduce((total, block) => total + block.pixels, 0);
    const data = new Uint8ClampedArray(width * 4);
    let at = 0;

    for (const block of blocks) {
        for (let pixel = 0; pixel < block.pixels; pixel += 1) {
            data.set([...block.rgb, block.alpha ?? 255], at * 4);
            at += 1;
        }
    }

    return { data, width, height: 1 };
}

function paletteOf(blocks: readonly Block[], count: number) {
    const { data, width, height } = strip(blocks);

    return extractPalette(buildHistogram(data, width, height), count);
}

describe("buildHistogram", () => {
    test("counts every opaque pixel of a small picture", () => {
        const { data, width, height } = strip([{ rgb: [10, 20, 30], pixels: 7 }]);

        expect(buildHistogram(data, width, height).total).toBe(7);
    });

    test("leaves transparent pixels out, and keeps the opaque ones", () => {
        const { data, width, height } = strip([
            { rgb: [255, 0, 0], pixels: 3 },
            { rgb: [0, 255, 0], pixels: 9, alpha: 0 },
            { rgb: [0, 0, 255], pixels: 1, alpha: 127 },
        ]);

        expect(buildHistogram(data, width, height).total).toBe(3);
    });

    test("a picture with nothing opaque has an empty histogram, and an empty palette", () => {
        const { data, width, height } = strip([{ rgb: [1, 2, 3], pixels: 4, alpha: 0 }]);
        const histogram = buildHistogram(data, width, height);

        expect(histogram.total).toBe(0);
        expect(extractPalette(histogram, 8)).toEqual([]);
    });

    test("remembers the true sum of a bin, not its centre", () => {
        // 10 and 13 share a 5-bit bin (both >> 3 === 1).
        const { data, width, height } = strip([
            { rgb: [10, 10, 10], pixels: 1 },
            { rgb: [13, 13, 13], pixels: 1 },
        ]);
        const histogram = buildHistogram(data, width, height);
        const bin = binIndex(10, 10, 10);

        expect(bin).toBe(binIndex(13, 13, 13));
        expect(histogram.counts[bin]).toBe(2);
        expect(histogram.sumR[bin]).toBe(23);
    });

    test("bins are packed into a table the size they claim", () => {
        expect(binIndex(255, 255, 255)).toBe(BIN_COUNT - 1);
        expect(binIndex(0, 0, 0)).toBe(0);
    });

    test("a big picture is sampled on a grid, deterministically", () => {
        expect(sampleStep(100, 100)).toBe(1);
        expect(sampleStep(4000, 3000)).toBe(9);

        const width = 800;
        const height = 400;
        const data = new Uint8ClampedArray(width * height * 4).fill(255);

        expect(buildHistogram(data, width, height).total).toBe(
            buildHistogram(data, width, height).total,
        );
        expect(buildHistogram(data, width, height).total).toBeLessThanOrEqual(160_000);
    });
});

describe("extractPalette", () => {
    test("two colours in a 3 : 1 ratio come back with exactly those shares and values", () => {
        const palette = paletteOf(
            [
                { rgb: [200, 30, 30], pixels: 75 },
                { rgb: [20, 40, 220], pixels: 25 },
            ],
            2,
        );

        expect(palette).toEqual([
            { r: 200, g: 30, b: 30, share: 0.75 },
            { r: 20, g: 40, b: 220, share: 0.25 },
        ]);
    });

    test("asking for more colours than the picture has returns only the ones it has", () => {
        const palette = paletteOf(
            [
                { rgb: [255, 255, 255], pixels: 10 },
                { rgb: [0, 0, 0], pixels: 10 },
            ],
            8,
        );

        expect(palette).toHaveLength(2);
    });

    test("never returns more than were asked for", () => {
        const blocks: Block[] = [];

        for (let step = 0; step < 32; step += 1) {
            blocks.push({ rgb: [step * 8, 255 - step * 8, (step * 37) % 256], pixels: 5 });
        }

        for (const count of [2, 3, 5, 8, 16]) {
            expect(paletteOf(blocks, count).length).toBeLessThanOrEqual(count);
        }
    });

    test("shares add up to one", () => {
        const palette = paletteOf(
            [
                { rgb: [11, 7, 6], pixels: 40 },
                { rgb: [33, 40, 43], pixels: 14 },
                { rgb: [112, 32, 29], pixels: 12 },
                { rgb: [217, 124, 61], pixels: 12 },
                { rgb: [60, 85, 104], pixels: 7 },
                { rgb: [227, 205, 180], pixels: 5 },
                { rgb: [122, 134, 149], pixels: 5 },
                { rgb: [215, 13, 6], pixels: 5 },
            ],
            8,
        );

        expect(palette.reduce((total, color) => total + color.share, 0)).toBeCloseTo(1, 10);
    });

    test("is sorted by share, largest first", () => {
        const palette = paletteOf(
            [
                { rgb: [0, 0, 0], pixels: 5 },
                { rgb: [255, 0, 0], pixels: 60 },
                { rgb: [0, 255, 0], pixels: 35 },
            ],
            3,
        );

        expect(palette.map((color) => color.share)).toEqual([0.6, 0.35, 0.05]);
    });

    test("a small vivid accent survives next to a big dark background", () => {
        const palette = paletteOf(
            [
                { rgb: [10, 8, 8], pixels: 700 },
                { rgb: [14, 10, 10], pixels: 200 },
                { rgb: [215, 13, 6], pixels: 50 },
            ],
            3,
        );

        expect(palette.some((color) => color.r > 200 && color.g < 30)).toBe(true);
    });

    test("is deterministic", () => {
        const blocks: Block[] = [
            { rgb: [12, 99, 200], pixels: 30 },
            { rgb: [200, 99, 12], pixels: 30 },
            { rgb: [99, 200, 12], pixels: 30 },
        ];

        expect(paletteOf(blocks, 3)).toEqual(paletteOf(blocks, 3));
    });

    test("more colours never merge two that fewer kept apart", () => {
        const blocks: Block[] = [
            { rgb: [250, 20, 20], pixels: 40 },
            { rgb: [20, 250, 20], pixels: 30 },
            { rgb: [20, 20, 250], pixels: 20 },
            { rgb: [128, 128, 128], pixels: 10 },
        ];

        expect(paletteOf(blocks, 4)).toHaveLength(4);
        expect(paletteOf(blocks, 3)).toHaveLength(3);
        expect(paletteOf(blocks, 2)).toHaveLength(2);
    });
});

describe("clampCount", () => {
    test("stays in range and whole", () => {
        expect(clampCount(0)).toBe(MIN_COUNT);
        expect(clampCount(99)).toBe(MAX_COUNT);
        expect(clampCount(6.4)).toBe(6);
    });
});
