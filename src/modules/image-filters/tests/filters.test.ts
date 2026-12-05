import { describe, expect, test } from "bun:test";

import { applyFilter } from "@/modules/image-filters/domain/filters";
import { blurRadius } from "@/modules/image-filters/domain/spatial";
import { FILTER_IDS, type FilterSource } from "@/modules/image-filters/types";

function solid(r: number, g: number, b: number, a = 255, width = 1, height = 1): FilterSource {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let index = 0; index < data.length; index += 4) {
        data.set([r, g, b, a], index);
    }

    return { data, width, height };
}

function firstPixel(data: Uint8ClampedArray): number[] {
    return [...data.slice(0, 4)];
}

/** A small picture with something in every channel, for the whole-set properties. */
function gradient(width = 16, height = 12): FilterSource {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let index = 0; index < width * height; index += 1) {
        data[index * 4] = (index * 7) % 256;
        data[index * 4 + 1] = (index * 13) % 256;
        data[index * 4 + 2] = (index * 29) % 256;
        data[index * 4 + 3] = 255;
    }

    return { data, width, height };
}

describe("applyFilter — properties every look shares", () => {
    test("strength 0 returns the source byte for byte", () => {
        const source = gradient();

        for (const filter of FILTER_IDS) {
            expect([...applyFilter(source, filter, 0)]).toEqual([...source.data]);
        }
    });

    test("none is the source at any strength", () => {
        const source = gradient();

        expect([...applyFilter(source, "none", 100)]).toEqual([...source.data]);
    });

    test("never writes to the source", () => {
        const source = gradient();
        const before = [...source.data];

        for (const filter of FILTER_IDS) {
            applyFilter(source, filter, 100);
        }

        expect([...source.data]).toEqual(before);
    });

    test("leaves alpha exactly as it was", () => {
        const source = solid(200, 100, 50, 77, 4, 4);

        for (const filter of FILTER_IDS) {
            const output = applyFilter(source, filter, 100);

            for (let index = 3; index < output.length; index += 4) {
                expect(output[index]).toBe(77);
            }
        }
    });

    test("is deterministic, grain included", () => {
        const source = gradient();

        for (const filter of FILTER_IDS) {
            expect([...applyFilter(source, filter, 100)]).toEqual([
                ...applyFilter(source, filter, 100),
            ]);
        }
    });

    test("strength blends linearly towards the finished look", () => {
        const full = firstPixel(applyFilter(solid(255, 0, 0), "invert", 100));
        const half = firstPixel(applyFilter(solid(255, 0, 0), "invert", 50));

        expect(full).toEqual([0, 255, 255, 255]);
        // Halfway between 255 and 0 is 127.5; Uint8ClampedArray rounds to even.
        expect(half).toEqual([128, 128, 128, 255]);
    });

    test("an out-of-range strength is clamped, not extrapolated", () => {
        const source = solid(10, 20, 30);

        expect([...applyFilter(source, "invert", 400)]).toEqual([
            ...applyFilter(source, "invert", 100),
        ]);
        // A blend look has no negative side, so below zero is no change.
        expect([...applyFilter(source, "invert", -5)]).toEqual([...source.data]);
        // A two-way look stops at its own ends.
        expect([...applyFilter(source, "brightness", 900)]).toEqual([
            ...applyFilter(source, "brightness", 100),
        ]);
        expect([...applyFilter(source, "brightness", -900)]).toEqual([
            ...applyFilter(source, "brightness", -100),
        ]);
    });

    test("refuses a buffer that does not match its dimensions", () => {
        expect(() =>
            applyFilter({ data: new Uint8ClampedArray(7), width: 1, height: 1 }, "sepia", 100),
        ).toThrow(RangeError);
    });
});

describe("applyFilter — the published matrices", () => {
    // Values below come from the W3C Filter Effects matrices for amount = 1.
    test("grayscale uses Rec. 709 luma", () => {
        expect(firstPixel(applyFilter(solid(255, 0, 0), "grayscale", 100))).toEqual([
            54, 54, 54, 255,
        ]);
        expect(firstPixel(applyFilter(solid(0, 255, 0), "grayscale", 100))).toEqual([
            182, 182, 182, 255,
        ]);
        expect(firstPixel(applyFilter(solid(0, 0, 255), "grayscale", 100))).toEqual([
            18, 18, 18, 255,
        ]);
    });

    test("grayscale leaves a grey pixel alone", () => {
        expect(firstPixel(applyFilter(solid(90, 90, 90), "grayscale", 100))).toEqual([
            90, 90, 90, 255,
        ]);
    });

    test("sepia turns white to the spec's warm cream", () => {
        // 0.393+0.769+0.189 and 0.349+0.686+0.168 both exceed 1 and clamp;
        // 0.272+0.534+0.131 = 0.937 → 239.
        expect(firstPixel(applyFilter(solid(255, 255, 255), "sepia", 100))).toEqual([
            255, 255, 239, 255,
        ]);
    });

    test("sepia leaves black black", () => {
        expect(firstPixel(applyFilter(solid(0, 0, 0), "sepia", 100))).toEqual([0, 0, 0, 255]);
    });
});

describe("applyFilter — tonal looks", () => {
    test("invert is its own inverse", () => {
        const source = gradient();
        const twice = applyFilter(
            { ...source, data: applyFilter(source, "invert", 100) },
            "invert",
            100,
        );

        expect([...twice]).toEqual([...source.data]);
    });

    test("threshold writes only black and white", () => {
        const output = applyFilter(gradient(), "threshold", 100);

        for (let index = 0; index < output.length; index += 4) {
            expect([0, 255]).toContain(output[index]);
            expect(output[index]).toBe(output[index + 1]);
            expect(output[index]).toBe(output[index + 2]);
        }
    });

    test("threshold splits at luma 128", () => {
        expect(firstPixel(applyFilter(solid(128, 128, 128), "threshold", 100))[0]).toBe(255);
        expect(firstPixel(applyFilter(solid(127, 127, 127), "threshold", 100))[0]).toBe(0);
    });

    test("posterize leaves four levels per channel", () => {
        const output = applyFilter(gradient(), "posterize", 100);
        const levels = new Set<number>();

        for (let index = 0; index < output.length; index += 4) {
            levels.add(output[index]);
            levels.add(output[index + 1]);
            levels.add(output[index + 2]);
        }

        expect([...levels].sort((a, b) => a - b)).toEqual([0, 85, 170, 255]);
    });

    test("solarize flips only the bright half", () => {
        expect(firstPixel(applyFilter(solid(100, 200, 128), "solarize", 100))).toEqual([
            100, 55, 127, 255,
        ]);
    });
});

describe("applyFilter — positional looks", () => {
    test("vignette leaves the centre alone and darkens the corners", () => {
        // Odd dimensions put one pixel exactly at the centre.
        const source = solid(200, 200, 200, 255, 41, 41);
        const output = applyFilter(source, "vignette", 100);
        const at = (x: number, y: number) => output[(y * 41 + x) * 4];

        expect(at(20, 20)).toBe(200);
        expect(at(0, 0)).toBeLessThan(80);
        expect(at(0, 0)).toBeLessThan(at(10, 10));
        expect(at(10, 10)).toBeLessThanOrEqual(at(20, 20));
    });

    test("vignette is symmetric", () => {
        const output = applyFilter(solid(200, 200, 200, 255, 41, 41), "vignette", 100);
        const at = (x: number, y: number) => output[(y * 41 + x) * 4];

        expect(at(0, 0)).toBe(at(40, 40));
        expect(at(0, 40)).toBe(at(40, 0));
    });

    test("grain adds the same offset to all three channels", () => {
        const output = applyFilter(solid(128, 128, 128, 255, 8, 8), "grain", 100);
        let varied = false;

        for (let index = 0; index < output.length; index += 4) {
            expect(output[index]).toBe(output[index + 1]);
            expect(output[index]).toBe(output[index + 2]);
            varied ||= output[index] !== 128;
        }

        expect(varied).toBe(true);
    });

    test("grain does not shift the picture's average brightness", () => {
        const output = applyFilter(solid(128, 128, 128, 255, 64, 64), "grain", 100);
        let total = 0;

        for (let index = 0; index < output.length; index += 4) {
            total += output[index];
        }

        expect(Math.abs(total / (64 * 64) - 128)).toBeLessThan(2);
    });
});

describe("applyFilter — film looks", () => {
    test("fade lifts black off zero and pulls white off 255", () => {
        const black = firstPixel(applyFilter(solid(0, 0, 0), "fade", 100));
        const white = firstPixel(applyFilter(solid(255, 255, 255), "fade", 100));

        expect(black[0]).toBeGreaterThan(30);
        expect(white[0]).toBeLessThan(255);
    });

    test("noir has no colour left", () => {
        const output = applyFilter(gradient(), "noir", 100);

        for (let index = 0; index < output.length; index += 4) {
            expect(output[index]).toBe(output[index + 1]);
            expect(output[index]).toBe(output[index + 2]);
        }
    });

    test("cinematic tints highlights warm and shadows cool", () => {
        const [br, , bb] = applyFilter(solid(220, 220, 220), "cinematic", 100);
        const [dr, , db] = applyFilter(solid(40, 40, 40), "cinematic", 100);

        expect(br).toBeGreaterThan(bb);
        expect(db).toBeGreaterThan(dr);
    });

    test("vintage warms a neutral grey", () => {
        const [r, , b] = applyFilter(solid(128, 128, 128, 255, 41, 41), "vintage", 100);

        expect(r).toBeGreaterThan(b);
    });
});

describe("applyFilter — adjustments that go both ways", () => {
    test("brightness shifts every channel by strength × 1.28", () => {
        expect(firstPixel(applyFilter(solid(100, 100, 100), "brightness", 50))).toEqual([
            164, 164, 164, 255,
        ]);
        expect(firstPixel(applyFilter(solid(100, 100, 100), "brightness", -100))[0]).toBe(0);
    });

    test("contrast pushes away from mid grey, and −100 flattens to it", () => {
        expect(firstPixel(applyFilter(solid(150, 150, 150), "contrast", 100))[0]).toBe(194);
        expect(firstPixel(applyFilter(solid(150, 150, 150), "contrast", -100))[0]).toBe(128);
        expect(firstPixel(applyFilter(solid(128, 128, 128), "contrast", 100))[0]).toBe(128);
    });

    test("gamma +50 lifts the midtones and −50 sinks them, leaving black and white", () => {
        // γ = 2: 255 · (64/255)^(1/2) = 127.7
        expect(firstPixel(applyFilter(solid(64, 64, 64), "gamma", 50))[0]).toBe(128);
        expect(firstPixel(applyFilter(solid(128, 128, 128), "gamma", -50))[0]).toBeLessThan(128);
        expect(firstPixel(applyFilter(solid(0, 0, 0), "gamma", 100))[0]).toBe(0);
        expect(firstPixel(applyFilter(solid(255, 255, 255), "gamma", -100))[0]).toBe(255);
    });

    test("hue shift of half a turn matches the CSS hue-rotate(180deg) matrix", () => {
        // 0.213 − 0.787 clamps to 0; 0.213 + 0.213 = 0.426 → 108.6 → 109.
        expect(firstPixel(applyFilter(solid(255, 0, 0), "hue", 100))).toEqual([0, 109, 109, 255]);
    });

    test("hue shift leaves greys alone in either direction", () => {
        expect(firstPixel(applyFilter(solid(90, 90, 90), "hue", 60))).toEqual([90, 90, 90, 255]);
        expect(firstPixel(applyFilter(solid(90, 90, 90), "hue", -60))).toEqual([90, 90, 90, 255]);
    });

    test("warm / cool: positive pushes red up and blue down; negative the reverse", () => {
        expect(firstPixel(applyFilter(solid(100, 100, 100), "temperature", 100))).toEqual([
            118, 102, 82, 255,
        ]);
        expect(firstPixel(applyFilter(solid(100, 100, 100), "temperature", -100))).toEqual([
            82, 98, 118, 255,
        ]);
    });
});

describe("applyFilter — colour looks", () => {
    const colors = {
        shadow: [10, 20, 30],
        highlight: [240, 230, 220],
        tint: [200, 40, 40],
    } as const;

    test("duotone maps black to the shadow colour and white to the highlight", () => {
        expect(firstPixel(applyFilter(solid(0, 0, 0), "duotone", 100, colors))).toEqual([
            10, 20, 30, 255,
        ]);
        expect(firstPixel(applyFilter(solid(255, 255, 255), "duotone", 100, colors))).toEqual([
            240, 230, 220, 255,
        ]);
    });

    test("duotone ignores the picture's own colour, keeping only its brightness", () => {
        // Pure red has luma 54.2, so it lands within a rounding step of the
        // grey that has luma 54 — not exactly on it.
        const red = firstPixel(applyFilter(solid(255, 0, 0), "duotone", 100, colors));
        const grey = firstPixel(applyFilter(solid(54, 54, 54), "duotone", 100, colors));

        for (let channel = 0; channel < 3; channel += 1) {
            expect(Math.abs(red[channel] - grey[channel])).toBeLessThanOrEqual(1);
        }
    });

    test("colorize keeps black and white and tints the middle", () => {
        expect(firstPixel(applyFilter(solid(0, 0, 0), "colorize", 100, colors))).toEqual([
            0, 0, 0, 255,
        ]);
        expect(firstPixel(applyFilter(solid(255, 255, 255), "colorize", 100, colors))).toEqual([
            255, 255, 255, 255,
        ]);

        const [r, g, b] = applyFilter(solid(128, 128, 128), "colorize", 100, colors);

        expect(Math.abs(r - 200)).toBeLessThan(4);
        expect(Math.abs(g - 40)).toBeLessThan(4);
        expect(Math.abs(b - 40)).toBeLessThan(4);
    });
});

/** A 100 × 100 picture, left half dark and right half light, for the edge-seeking looks. */
function split(left: number, right: number, size = 100): FilterSource {
    const data = new Uint8ClampedArray(size * size * 4);

    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const value = x < size / 2 ? left : right;

            data.set([value, value, value, 255], (y * size + x) * 4);
        }
    }

    return { data, width: size, height: size };
}

function at(output: Uint8ClampedArray, x: number, y: number, size = 100): number {
    return output[(y * size + x) * 4];
}

describe("applyFilter — looks that read neighbours", () => {
    test("blur radius is a fraction of the long edge, so a preview matches its export", () => {
        expect(blurRadius(1000, 600, 100)).toBe(12);
        expect(blurRadius(2000, 1200, 100)).toBe(24);
        expect(blurRadius(1000, 600, 50)).toBe(6);
    });

    test("blur leaves a flat picture flat", () => {
        const output = applyFilter(solid(90, 120, 150, 255, 100, 100), "blur", 100);

        for (let index = 0; index < output.length; index += 4) {
            expect([output[index], output[index + 1], output[index + 2]]).toEqual([90, 120, 150]);
        }
    });

    test("blur softens a step and keeps the average brightness", () => {
        const source = split(40, 200);
        const output = applyFilter(source, "blur", 100);

        // Next to the edge the dark side lightens and the light side darkens.
        expect(at(output, 48, 50)).toBeGreaterThan(40);
        expect(at(output, 51, 50)).toBeLessThan(200);

        let before = 0;
        let after = 0;

        for (let index = 0; index < output.length; index += 4) {
            before += source.data[index];
            after += output[index];
        }

        expect(Math.abs(after - before) / (output.length / 4)).toBeLessThan(2);
    });

    test("a blur too small to reach a whole pixel changes nothing", () => {
        const source = gradient(8, 8);

        expect([...applyFilter(source, "blur", 100)]).toEqual([...source.data]);
    });

    test("sharpen overshoots on both sides of an edge", () => {
        const output = applyFilter(split(80, 180), "sharpen", 100);

        expect(at(output, 49, 50)).toBeLessThan(80);
        expect(at(output, 50, 50)).toBeGreaterThan(180);
        // Far from the edge nothing moves.
        expect(at(output, 5, 50)).toBe(80);
        expect(at(output, 95, 50)).toBe(180);
    });

    test("pixelate makes every block one colour: the average of what was there", () => {
        const source = gradient(100, 100);
        const output = applyFilter(source, "pixelate", 100);
        // 6% of a 100-pixel edge.
        const block = 6;
        let expected = 0;

        for (let y = 0; y < block; y += 1) {
            for (let x = 0; x < block; x += 1) {
                expected += source.data[(y * 100 + x) * 4];
            }
        }

        for (let y = 0; y < block; y += 1) {
            for (let x = 0; x < block; x += 1) {
                expect(at(output, x, y)).toBe(Math.round(expected / (block * block)));
            }
        }
    });

    test("emboss turns a flat area to exactly mid grey and lights an edge", () => {
        const flat = applyFilter(solid(30, 200, 90, 255, 20, 20), "emboss", 100);

        expect(at(flat, 10, 10, 20)).toBe(128);

        const edge = applyFilter(split(40, 200), "emboss", 100);

        expect(at(edge, 10, 50)).toBe(128);
        expect(Math.abs(at(edge, 50, 50) - 128)).toBeGreaterThan(40);
    });

    test("edges are black on a flat area and bright along a step", () => {
        expect(at(applyFilter(solid(120, 120, 120, 255, 20, 20), "edges", 100), 10, 10, 20)).toBe(
            0,
        );

        const output = applyFilter(split(40, 200), "edges", 100);

        expect(at(output, 10, 50)).toBe(0);
        expect(at(output, 49, 50)).toBeGreaterThan(200);
        expect(at(output, 90, 50)).toBe(0);
    });

    test("sketch turns a flat area white and leaves a line at a step", () => {
        expect(at(applyFilter(solid(60, 60, 60, 255, 40, 40), "sketch", 100), 20, 20, 40)).toBe(
            255,
        );

        const output = applyFilter(split(40, 200), "sketch", 100);

        expect(at(output, 49, 50)).toBeLessThan(200);
    });

    test("halftone is black dots on white and a white picture has none", () => {
        const white = applyFilter(solid(255, 255, 255, 255, 60, 60), "halftone", 100);

        for (let index = 0; index < white.length; index += 4) {
            expect(white[index]).toBe(255);
        }

        const black = applyFilter(solid(0, 0, 0, 255, 60, 60), "halftone", 100);
        let total = 0;

        for (let index = 0; index < black.length; index += 4) {
            total += black[index];
        }

        expect(total / (60 * 60)).toBeLessThan(25);
    });

    test("the four that search for edges or dots return grey", () => {
        for (const filter of ["emboss", "edges", "sketch", "halftone"] as const) {
            const output = applyFilter(gradient(40, 30), filter, 100);

            for (let index = 0; index < output.length; index += 4) {
                expect(output[index]).toBe(output[index + 1]);
                expect(output[index]).toBe(output[index + 2]);
            }
        }
    });
});
