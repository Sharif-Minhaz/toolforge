import { describe, expect, test } from "bun:test";

import { downscalePixels, rescalePixels } from "@/modules/tools/domain/downscale";

/** A canvas that records what it was asked to draw, standing in for the DOM's. */
function fakeCanvasFactory() {
    const created: Array<{ width: number; height: number }> = [];
    const factory = (width: number, height: number) => {
        created.push({ width, height });

        return {
            width,
            height,
            getContext: () => ({
                putImageData: () => undefined,
                drawImage: () => undefined,
                getImageData: (_x: number, _y: number, w: number, h: number) => ({
                    width: w,
                    height: h,
                    data: new Uint8ClampedArray(w * h * 4),
                }),
            }),
        } as unknown as HTMLCanvasElement;
    };

    return { factory, created };
}

function picture(width: number, height: number): ImageData {
    return { width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData;
}

describe("downscalePixels", () => {
    test("hands back the same picture when it already fits, never scaling up", () => {
        const { factory, created } = fakeCanvasFactory();
        const source = picture(100, 50);

        expect(downscalePixels(source, 960, factory)).toBe(source);
        expect(created).toHaveLength(0);
    });

    test("scales the long edge down to the limit, keeping the shape", () => {
        const { factory } = fakeCanvasFactory();
        const result = downscalePixels(picture(4000, 3000), 1000, factory);

        expect(result.width).toBe(1000);
        expect(result.height).toBe(750);
    });

    test("a tall picture is limited on its height", () => {
        const { factory } = fakeCanvasFactory();
        const result = downscalePixels(picture(1000, 4000), 800, factory);

        expect(result.height).toBe(800);
        expect(result.width).toBe(200);
    });

    test("an extreme panorama still has a one-pixel short side", () => {
        const { factory } = fakeCanvasFactory();

        expect(downscalePixels(picture(10000, 2), 100, factory).height).toBe(1);
    });
});

describe("rescalePixels", () => {
    test("enlarges a small picture to the edge asked for", () => {
        const { factory } = fakeCanvasFactory();

        expect(rescalePixels(picture(1000, 500), 2000, 4, factory)).toMatchObject({
            width: 2000,
            height: 1000,
        });
    });

    test("stops at the limit, where more would only be blur", () => {
        const { factory } = fakeCanvasFactory();

        expect(rescalePixels(picture(100, 50), 2000, 4, factory).width).toBe(400);
    });

    test("shrinks a large one like downscalePixels", () => {
        const { factory } = fakeCanvasFactory();

        expect(rescalePixels(picture(4000, 3000), 2000, 4, factory).height).toBe(1500);
    });
});
