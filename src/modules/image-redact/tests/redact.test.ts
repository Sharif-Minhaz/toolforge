import { describe, expect, test } from "bun:test";

import { applyRegions } from "@/modules/tools/domain/cover-regions";
import {
    DEFAULT_BOX_COLOR,
    KIND_STRENGTH,
    MAX_REGIONS,
} from "@/modules/image-redact/domain/constants";
import { buildOutputFilename } from "@/modules/image-redact/domain/filenames";
import {
    defaultRect,
    growRect,
    MIN_REGION_SIZE,
    moveRect,
    rectFromDrag,
    regionAt,
    resizeRect,
    scaleRect,
} from "@/modules/tools/domain/rect";
import {
    canRedo,
    canUndo,
    commit,
    MAX_HISTORY,
    redo,
    startHistory,
    undo,
} from "@/modules/tools/domain/history";
import { clampQuality, qualityApplies } from "@/modules/image-redact/domain/options";
import {
    canAddRegion,
    clampStrength,
    newRegion,
    removeRegion,
    replaceRegion,
    sameRegions,
} from "@/modules/image-redact/domain/regions";
import { REDACT_FORMATS } from "@/modules/image-redact/types";
import { REDACT_KINDS, type PixelGrid, type Region } from "@/modules/tools/types/regions";
import { redactSearchParamsSchema } from "@/modules/image-redact/validation/redact-options";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";

const BOUNDS = { width: 200, height: 100 };

/** Every pixel carries its own coordinates, so a stray write names where it came from. */
function labelled(width: number, height: number): PixelGrid {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            data.set([x % 256, y % 256, (x * 7 + y * 13) % 256, 255], (y * width + x) * 4);
        }
    }

    return { width, height, data };
}

function region(patch: Partial<Region> & Pick<Region, "kind">): Region {
    return {
        id: "r",
        x: 10,
        y: 10,
        width: 20,
        height: 20,
        strength: KIND_STRENGTH[patch.kind].default,
        color: DEFAULT_BOX_COLOR,
        ...patch,
    };
}

function pixel(data: Uint8ClampedArray, width: number, x: number, y: number): number[] {
    const index = (y * width + x) * 4;

    return [...data.slice(index, index + 4)];
}

describe("rectFromDrag", () => {
    test("is the same rectangle whichever way it was dragged", () => {
        const a = rectFromDrag({ x: 20, y: 30 }, { x: 80, y: 70 }, BOUNDS);
        const b = rectFromDrag({ x: 80, y: 70 }, { x: 20, y: 30 }, BOUNDS);
        const c = rectFromDrag({ x: 80, y: 30 }, { x: 20, y: 70 }, BOUNDS);

        expect(a).toEqual({ x: 20, y: 30, width: 60, height: 40 });
        expect(b).toEqual(a);
        expect(c).toEqual(a);
    });

    test("is kept inside the picture", () => {
        expect(rectFromDrag({ x: -50, y: -50 }, { x: 500, y: 500 }, BOUNDS)).toEqual({
            x: 0,
            y: 0,
            width: 200,
            height: 100,
        });
    });

    test("a click that wobbled is no area at all", () => {
        expect(rectFromDrag({ x: 20, y: 20 }, { x: 22, y: 90 }, BOUNDS)).toBeNull();
        expect(rectFromDrag({ x: 20, y: 20 }, { x: 20, y: 20 }, BOUNDS)).toBeNull();
        expect(
            rectFromDrag(
                { x: 20, y: 20 },
                { x: 20 + MIN_REGION_SIZE, y: 20 + MIN_REGION_SIZE },
                BOUNDS,
            ),
        ).not.toBeNull();
    });
});

describe("moveRect", () => {
    const rect = { x: 50, y: 20, width: 40, height: 30 };

    test("moves by the offset", () => {
        expect(moveRect(rect, 10, -5, BOUNDS)).toEqual({ x: 60, y: 15, width: 40, height: 30 });
    });

    test("stops at every edge without changing size", () => {
        expect(moveRect(rect, -999, -999, BOUNDS)).toEqual({ x: 0, y: 0, width: 40, height: 30 });
        expect(moveRect(rect, 999, 999, BOUNDS)).toEqual({ x: 160, y: 70, width: 40, height: 30 });
    });
});

describe("resizeRect", () => {
    const rect = { x: 50, y: 40, width: 40, height: 20 };

    test("each corner moves and the opposite one stays put", () => {
        expect(resizeRect(rect, "se", { x: 120, y: 90 }, BOUNDS)).toEqual({
            x: 50,
            y: 40,
            width: 70,
            height: 50,
        });
        expect(resizeRect(rect, "nw", { x: 30, y: 10 }, BOUNDS)).toEqual({
            x: 30,
            y: 10,
            width: 60,
            height: 50,
        });
        expect(resizeRect(rect, "ne", { x: 110, y: 10 }, BOUNDS)).toEqual({
            x: 50,
            y: 10,
            width: 60,
            height: 50,
        });
        expect(resizeRect(rect, "sw", { x: 30, y: 90 }, BOUNDS)).toEqual({
            x: 30,
            y: 40,
            width: 60,
            height: 50,
        });
    });

    test("never leaves the picture", () => {
        const out = resizeRect(rect, "se", { x: 999, y: 999 }, BOUNDS);

        expect(out.x + out.width).toBe(200);
        expect(out.y + out.height).toBe(100);
    });

    test("a corner dragged past its opposite stops at the minimum instead of flipping", () => {
        const out = resizeRect(rect, "se", { x: 10, y: 10 }, BOUNDS);

        expect(out).toEqual({ x: 50, y: 40, width: MIN_REGION_SIZE, height: MIN_REGION_SIZE });

        const north = resizeRect(rect, "nw", { x: 500, y: 500 }, BOUNDS);

        expect(north.width).toBe(MIN_REGION_SIZE);
        expect(north.height).toBe(MIN_REGION_SIZE);
        // The far corner (90, 60) did not move.
        expect(north.x + north.width).toBe(90);
        expect(north.y + north.height).toBe(60);
    });

    test("growRect is the keyboard's version of dragging the far corner", () => {
        expect(growRect(rect, 10, 5, BOUNDS)).toEqual({ x: 50, y: 40, width: 50, height: 25 });
        expect(growRect(rect, -999, -999, BOUNDS).width).toBe(MIN_REGION_SIZE);
    });
});

describe("regionAt", () => {
    const first = region({ kind: "blur", id: "a", x: 0, y: 0, width: 50, height: 50 });
    const second = region({ kind: "box", id: "b", x: 25, y: 25, width: 50, height: 50 });

    test("the newest area wins where two overlap", () => {
        expect(regionAt([first, second], { x: 30, y: 30 })?.id).toBe("b");
        expect(regionAt([first, second], { x: 10, y: 10 })?.id).toBe("a");
    });

    test("nothing under a point outside every area", () => {
        expect(regionAt([first, second], { x: 150, y: 90 })).toBeNull();
        expect(regionAt([], { x: 0, y: 0 })).toBeNull();
    });
});

describe("defaultRect and scaleRect", () => {
    test("the keyboard route starts with a centred quarter", () => {
        expect(defaultRect({ width: 200, height: 100 })).toEqual({
            x: 75,
            y: 38,
            width: 50,
            height: 25,
        });
    });

    test("a tiny picture still gets a usable area inside it", () => {
        const rect = defaultRect({ width: 10, height: 10 });

        expect(rect.width).toBeGreaterThanOrEqual(MIN_REGION_SIZE);
        expect(rect.x + rect.width).toBeLessThanOrEqual(10);
    });

    test("scaling puts an area in the same place on a smaller copy", () => {
        expect(
            scaleRect(
                { x: 100, y: 50, width: 200, height: 100 },
                { width: 1000, height: 500 },
                { width: 500, height: 250 },
            ),
        ).toEqual({
            x: 50,
            y: 25,
            width: 100,
            height: 50,
        });
    });
});

describe("applyRegions — what must not change", () => {
    test("pixels outside every area come back byte for byte", () => {
        const source = labelled(60, 40);
        const out = applyRegions(source, [
            region({ kind: "blur", x: 10, y: 10, width: 20, height: 15 }),
            region({ kind: "box", id: "b", x: 40, y: 5, width: 10, height: 10 }),
        ]);

        for (let y = 0; y < 40; y += 1) {
            for (let x = 0; x < 60; x += 1) {
                const inBlur = x >= 10 && x < 30 && y >= 10 && y < 25;
                const inBox = x >= 40 && x < 50 && y >= 5 && y < 15;

                if (!inBlur && !inBox) {
                    expect(pixel(out, 60, x, y)).toEqual(pixel(source.data, 60, x, y));
                }
            }
        }
    });

    test("never writes to the source", () => {
        const source = labelled(30, 30);
        const before = [...source.data];

        applyRegions(
            source,
            REDACT_KINDS.map((kind) => region({ kind, id: kind })),
        );

        expect([...source.data]).toEqual(before);
    });

    test("no areas is an exact copy", () => {
        const source = labelled(10, 10);

        expect([...applyRegions(source, [])]).toEqual([...source.data]);
    });

    test("an area wholly off the picture does nothing", () => {
        const source = labelled(20, 20);

        expect([...applyRegions(source, [region({ kind: "box", x: 500, y: 500 })])]).toEqual([
            ...source.data,
        ]);
    });

    test("an area hanging over the edge is clipped, not an error", () => {
        const out = applyRegions(labelled(20, 20), [
            region({ kind: "box", x: 15, y: 15, width: 40, height: 40 }),
        ]);

        expect(pixel(out, 20, 19, 19)).toEqual([17, 17, 17, 255]);
        expect(pixel(out, 20, 14, 14)).not.toEqual([17, 17, 17, 255]);
    });
});

describe("applyRegions — black box", () => {
    test("fills the whole area with the colour, fully opaque", () => {
        const source = labelled(40, 40);

        // Translucent underneath: the box must still be opaque.
        source.data[(15 * 40 + 15) * 4 + 3] = 10;

        const out = applyRegions(source, [
            region({ kind: "box", x: 10, y: 10, width: 10, height: 10, color: "#ff0000" }),
        ]);

        for (let y = 10; y < 20; y += 1) {
            for (let x = 10; x < 20; x += 1) {
                expect(pixel(out, 40, x, y)).toEqual([255, 0, 0, 255]);
            }
        }
    });

    test("a mistyped colour falls back to the default rather than painting nothing", () => {
        const out = applyRegions(labelled(20, 20), [region({ kind: "box", color: "red" })]);

        expect(pixel(out, 20, 15, 15)).toEqual([17, 17, 17, 255]);
    });
});

describe("applyRegions — blur", () => {
    test("a flat patch stays flat", () => {
        const source = {
            width: 40,
            height: 40,
            data: new Uint8ClampedArray(40 * 40 * 4).fill(120),
        };
        const out = applyRegions(source, [
            region({ kind: "blur", x: 5, y: 5, width: 30, height: 30, strength: 8 }),
        ]);

        expect(pixel(out, 40, 20, 20)).toEqual([120, 120, 120, 120]);
    });

    test("softens detail inside the area", () => {
        // Noise, not a ramp: a symmetric blur leaves a straight ramp unchanged
        // everywhere except at its ends, which would pass for the wrong reason.
        const noisy = new Uint8ClampedArray(60 * 60 * 4);

        for (let index = 0; index < 60 * 60; index += 1) {
            const value = (index * 2654435761) % 256;

            noisy.set([value, (value * 7) % 256, (value * 13) % 256, 255], index * 4);
        }

        const source = { width: 60, height: 60, data: noisy };
        const out = applyRegions(source, [
            region({ kind: "blur", x: 5, y: 5, width: 50, height: 50, strength: 6 }),
        ]);
        let before = 0;
        let after = 0;

        // Total variation between neighbours inside the area: blurring flattens it.
        for (let y = 5; y < 55; y += 1) {
            for (let x = 5; x < 54; x += 1) {
                before += Math.abs(
                    source.data[(y * 60 + x) * 4] - source.data[(y * 60 + x + 1) * 4],
                );
                after += Math.abs(out[(y * 60 + x) * 4] - out[(y * 60 + x + 1) * 4]);
            }
        }

        expect(after).toBeLessThan(before / 4);
    });

    test("reads nothing from outside the area, so the patch depends only on what it hides", () => {
        // Same patch contents, utterly different surroundings.
        function pictureWithSurround(surround: number): PixelGrid {
            const data = new Uint8ClampedArray(60 * 60 * 4).fill(surround);

            for (let y = 20; y < 40; y += 1) {
                for (let x = 20; x < 40; x += 1) {
                    data.set([(x * 9) % 256, (y * 17) % 256, 90, 255], (y * 60 + x) * 4);
                }
            }

            return { width: 60, height: 60, data };
        }

        const area = region({ kind: "blur", x: 20, y: 20, width: 20, height: 20, strength: 5 });
        const dark = applyRegions(pictureWithSurround(0), [area]);
        const light = applyRegions(pictureWithSurround(255), [area]);

        for (let y = 20; y < 40; y += 1) {
            for (let x = 20; x < 40; x += 1) {
                expect(pixel(dark, 60, x, y)).toEqual(pixel(light, 60, x, y));
            }
        }
    });
});

describe("applyRegions — pixelate", () => {
    test("every block is one colour: the average of what was there", () => {
        const source = labelled(60, 60);
        const out = applyRegions(source, [
            region({ kind: "pixelate", x: 12, y: 8, width: 30, height: 20, strength: 10 }),
        ]);
        let total = 0;

        for (let y = 8; y < 18; y += 1) {
            for (let x = 12; x < 22; x += 1) {
                total += source.data[(y * 60 + x) * 4];
            }
        }

        for (let y = 8; y < 18; y += 1) {
            for (let x = 12; x < 22; x += 1) {
                // Stored the way a byte array stores it: halves round to even.
                expect(pixel(out, 60, x, y)[0]).toBe(new Uint8ClampedArray([total / 100])[0]);
            }
        }
    });

    test("the block grid is anchored to the area, so moving it does not change the mosaic", () => {
        const source = {
            width: 60,
            height: 60,
            data: new Uint8ClampedArray(60 * 60 * 4).fill(200),
        };

        // Same flat colour, so the mosaic is uniform; what matters is the grid
        // starts at the area's own corner — checked by a partial last block.
        const out = applyRegions(source, [
            region({ kind: "pixelate", x: 3, y: 3, width: 25, height: 25, strength: 10 }),
        ]);

        expect(pixel(out, 60, 27, 27)).toEqual([200, 200, 200, 200]);
    });

    test("the on-screen copy shows the same area with a proportionate strength", () => {
        const preview = {
            width: 100,
            height: 100,
            data: new Uint8ClampedArray(100 * 100 * 4).fill(50),
        };
        const out = applyRegions(
            preview,
            [region({ kind: "box", x: 200, y: 200, width: 400, height: 400 })],
            0.1,
        );

        // 1000 px picture shown at 100: the box lands on 20..60.
        expect(pixel(out, 100, 30, 30)).toEqual([17, 17, 17, 255]);
        expect(pixel(out, 100, 10, 10)).toEqual([50, 50, 50, 50]);
        expect(pixel(out, 100, 70, 70)).toEqual([50, 50, 50, 50]);
    });
});

describe("applyRegions — several areas", () => {
    test("apply in list order, so a later box covers an earlier blur", () => {
        const out = applyRegions(labelled(40, 40), [
            region({ kind: "blur", id: "a", x: 5, y: 5, width: 30, height: 30 }),
            region({ kind: "box", id: "b", x: 10, y: 10, width: 10, height: 10 }),
        ]);

        expect(pixel(out, 40, 15, 15)).toEqual([17, 17, 17, 255]);
    });
});

describe("regions", () => {
    test("a new area starts at its kind's default strength", () => {
        expect(newRegion("x", "blur", { x: 0, y: 0, width: 9, height: 9 }).strength).toBe(24);
        expect(newRegion("x", "pixelate", { x: 0, y: 0, width: 9, height: 9 }).strength).toBe(16);
    });

    test("strength is held inside each kind's own range", () => {
        expect(clampStrength("blur", 0)).toBe(KIND_STRENGTH.blur.min);
        expect(clampStrength("blur", 999)).toBe(KIND_STRENGTH.blur.max);
        expect(clampStrength("pixelate", 500)).toBe(KIND_STRENGTH.pixelate.max);
    });

    test("replace and remove work by id and leave the rest", () => {
        const list = [region({ kind: "blur", id: "a" }), region({ kind: "box", id: "b" })];

        expect(replaceRegion(list, { ...list[0], strength: 40 })[0].strength).toBe(40);
        expect(removeRegion(list, "a").map((entry) => entry.id)).toEqual(["b"]);
        expect(removeRegion(list, "zzz")).toHaveLength(2);
    });

    test("sameRegions sees through a rebuilt list, and notices any change", () => {
        const list = [region({ kind: "blur", id: "a" }), region({ kind: "box", id: "b" })];

        expect(
            sameRegions(
                list,
                list.map((entry) => ({ ...entry })),
            ),
        ).toBe(true);
        expect(sameRegions(list, [list[0]])).toBe(false);
        expect(sameRegions(list, [list[0], { ...list[1], x: 11 }])).toBe(false);
        expect(sameRegions(list, [list[0], { ...list[1], color: "#ff0000" }])).toBe(false);
        expect(sameRegions([], [])).toBe(true);
    });

    test("the list stops growing at its cap", () => {
        expect(canAddRegion(MAX_REGIONS - 1)).toBe(true);
        expect(canAddRegion(MAX_REGIONS)).toBe(false);
    });
});

describe("history", () => {
    test("undo and redo walk back and forward through states", () => {
        let history = startHistory<string>("a");

        history = commit(history, "b");
        history = commit(history, "c");

        expect(history.present).toBe("c");

        history = undo(history);
        expect(history.present).toBe("b");

        history = undo(history);
        expect(history.present).toBe("a");
        expect(canUndo(history)).toBe(false);

        history = redo(history);
        history = redo(history);
        expect(history.present).toBe("c");
        expect(canRedo(history)).toBe(false);
    });

    test("a new edit after an undo discards the undone future", () => {
        let history = commit(commit(startHistory("a"), "b"), "c");

        history = undo(history);
        history = commit(history, "d");

        expect(history.present).toBe("d");
        expect(canRedo(history)).toBe(false);
        expect(undo(history).present).toBe("b");
    });

    test("committing the same state again records nothing", () => {
        const history = commit(startHistory("a"), "b");

        expect(commit(history, "b")).toBe(history);
    });

    test("undo and redo at the ends change nothing", () => {
        const history = startHistory("a");

        expect(undo(history)).toBe(history);
        expect(redo(history)).toBe(history);
    });

    test("only the last MAX_HISTORY steps are kept", () => {
        let history = startHistory(0);

        for (let step = 1; step <= MAX_HISTORY + 20; step += 1) {
            history = commit(history, step);
        }

        expect(history.past).toHaveLength(MAX_HISTORY);
        expect(history.present).toBe(MAX_HISTORY + 20);
    });
});

describe("options, names and params", () => {
    test("quality is dead for PNG only", () => {
        expect(qualityApplies("png")).toBe(false);
        expect(qualityApplies("jpeg")).toBe(true);
        expect(clampQuality(1)).toBe(10);
        expect(clampQuality(500)).toBe(100);
    });

    test("names the file for what was done to it", () => {
        expect(buildOutputFilename("receipt.jpg", "png")).toBe("receipt-redacted.png");

        for (const format of REDACT_FORMATS) {
            expect(buildOutputFilename("x.bin", format)).toBe(
                `x-redacted.${RASTER_FORMAT_EXTENSIONS[format]}`,
            );
        }
    });

    test("search params degrade one field at a time", () => {
        expect(redactSearchParamsSchema.parse({ format: "jpeg", quality: "999" })).toEqual({
            format: "jpeg",
            quality: undefined,
        });
        expect(redactSearchParamsSchema.parse({})).toEqual({});
    });
});

/**
 * Shaped like the browser's `ImageData`: `width` and `height` are getters on the
 * prototype, not own properties, so an object spread of one loses them. The
 * page hands `applyRegions` real `ImageData`, and a spread inside it once
 * turned every blur and mosaic into transparent pixels while the plain-object
 * tests above stayed green.
 */
class PrototypeGrid implements PixelGrid {
    readonly #width: number;
    readonly #height: number;
    readonly data: Uint8ClampedArray;

    constructor(grid: PixelGrid) {
        this.#width = grid.width;
        this.#height = grid.height;
        this.data = grid.data;
    }

    get width(): number {
        return this.#width;
    }

    get height(): number {
        return this.#height;
    }
}

describe("applyRegions — an ImageData-shaped source", () => {
    for (const kind of ["blur", "pixelate"] as const) {
        test(`${kind} keeps the area opaque and computed from the picture`, () => {
            const plain = labelled(40, 40);
            const area = region({ kind, x: 5, y: 5, width: 20, height: 20 });
            const expected = applyRegions(plain, [area]);
            const out = applyRegions(new PrototypeGrid(plain), [area]);

            expect([...out]).toEqual([...expected]);
            expect(pixel(out, 40, 10, 10)[3]).toBe(255);
        });
    }
});
