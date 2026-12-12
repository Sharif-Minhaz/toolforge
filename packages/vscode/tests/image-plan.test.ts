import { describe, expect, test } from "bun:test";

import {
    MAX_INPUT_BYTES,
    planImage,
    resolveFormat,
    savingPercent,
    targetSize,
    type ImageOptions,
    type ImageSource,
} from "../src/core/image-plan";

const photo: ImageSource = {
    name: "Holiday Photo.JPG",
    type: "image/jpeg",
    size: 500_000,
    width: 4000,
    height: 3000,
};
const plain: ImageOptions = {
    format: "same",
    quality: 80,
    width: null,
    height: null,
    keepAspect: true,
};

describe("image plan", () => {
    test("compress keeps the size and the format, and says so in the name", () => {
        const plan = planImage("compress", photo, plain);

        expect(plan).toMatchObject({
            ok: true,
            width: 4000,
            height: 3000,
            format: "jpeg",
            extension: "jpg",
        });
        expect(plan.ok && plan.filename).toBe("Holiday-Photo-compressed.jpg");
    });

    test('convert never means "same": it falls to PNG', () => {
        const plan = planImage("convert", photo, plain);

        expect(plan.ok && plan.format).toBe("png");
    });

    test("an unwritable source format falls back to lossless PNG", () => {
        expect(resolveFormat("same", "image/gif")).toBe("png");
        expect(resolveFormat("same", "image/svg+xml")).toBe("png");
        expect(resolveFormat("same", "image/jpg")).toBe("jpeg");
        expect(resolveFormat("webp", "image/png")).toBe("webp");
    });

    test("JPEG is filled white and PNG has no quality", () => {
        const jpeg = planImage("convert", photo, { ...plain, format: "jpeg" });
        const png = planImage("convert", photo, { ...plain, format: "png" });

        expect(jpeg.ok && jpeg.fillWhite).toBe(true);
        expect(png.ok && png.quality).toBeNull();
        expect(png.ok && png.fillWhite).toBe(false);
    });

    test("quality is held inside what the encoder accepts", () => {
        const low = planImage("compress", photo, { ...plain, quality: -5 });
        const high = planImage("compress", photo, { ...plain, quality: 900 });

        expect(low.ok && low.quality).toBe(0.01);
        expect(high.ok && high.quality).toBe(1);
    });
});

describe("resize arithmetic", () => {
    const size = (width: number | null, height: number | null, keepAspect: boolean) =>
        targetSize("resize", photo, { width, height, keepAspect });

    test("a width alone scales the height with it", () => {
        expect(size(2000, null, true)).toEqual({ width: 2000, height: 1500 });
    });

    test("a height alone scales the width with it", () => {
        expect(size(null, 600, true)).toEqual({ width: 800, height: 600 });
    });

    test("both with proportions kept fit inside the box", () => {
        expect(size(1000, 1000, true)).toEqual({ width: 1000, height: 750 });
    });

    test("both without proportions are taken as they are", () => {
        expect(size(1000, 1000, false)).toEqual({ width: 1000, height: 1000 });
    });

    test("neither is the original size", () => {
        expect(size(null, null, true)).toEqual({ width: 4000, height: 3000 });
    });

    test("a fraction or zero is refused, not rounded", () => {
        expect(size(10.5, null, true)).toBeNull();
        expect(size(0, null, true)).toBeNull();
        expect(size(-4, 5, true)).toBeNull();
    });

    test("a very thin picture never rounds to nothing", () => {
        const thin = targetSize(
            "resize",
            { width: 4000, height: 1 },
            { width: 10, height: null, keepAspect: true },
        );

        expect(thin?.height).toBe(1);
    });

    test("compress and convert ignore the size boxes", () => {
        expect(targetSize("compress", photo, { width: 5, height: 5, keepAspect: false })).toEqual({
            width: 4000,
            height: 3000,
        });
    });

    test("the file name carries the new size", () => {
        const plan = planImage("resize", photo, { ...plain, width: 800 });

        expect(plan.ok && plan.filename).toBe("Holiday-Photo-800x600.jpg");
    });
});

describe("what is refused", () => {
    test("each refusal keeps its own name", () => {
        expect(planImage("compress", { ...photo, size: 0 }, plain)).toEqual({
            ok: false,
            refusal: "empty_file",
        });
        expect(planImage("compress", { ...photo, type: "application/pdf" }, plain)).toEqual({
            ok: false,
            refusal: "not_an_image",
        });
        expect(planImage("compress", { ...photo, size: MAX_INPUT_BYTES + 1 }, plain)).toEqual({
            ok: false,
            refusal: "too_large",
        });
        expect(planImage("resize", photo, { ...plain, width: 20_000 })).toEqual({
            ok: false,
            refusal: "bad_size",
        });
        expect(
            planImage("resize", photo, {
                ...plain,
                width: 16_000,
                height: 16_000,
                keepAspect: false,
            }),
        ).toEqual({
            ok: false,
            refusal: "too_many_pixels",
        });
    });

    test("an unreadable size box refuses rather than being ignored", () => {
        expect(planImage("resize", photo, { ...plain, width: 0 })).toEqual({
            ok: false,
            refusal: "bad_size",
        });
    });
});

describe("savings", () => {
    test("a smaller file is positive, a larger one negative, an empty original is zero", () => {
        expect(savingPercent(1000, 250)).toBe(75);
        expect(savingPercent(1000, 1200)).toBe(-20);
        expect(savingPercent(0, 10)).toBe(0);
    });
});
