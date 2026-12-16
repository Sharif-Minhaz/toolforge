import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import en from "@/messages/en.json";
import {
    namespacesInSlice,
    namespacesUsedByClientComponents,
} from "@/modules/tools/tests/client-message-slice";
import { DEFAULT_LENS } from "../domain/constants";
import { buildOutputFilename } from "../domain/filenames";
import { bendRadius, fillZoom, halfAngle, planLens, straightenRadius } from "../domain/lens";
import { applyLook, lookOf } from "../domain/looks";
import { renderLens } from "../domain/render";
import { LOOK_IDS, PROJECTIONS, type Lens } from "../types";
import { fisheyeSearchParamsSchema } from "../validation/fisheye-options";

const lens = (patch: Partial<Lens>): Lens => ({ ...DEFAULT_LENS, ...patch });

/** A smooth picture, so a small misplacement is a small colour change. */
function gradient(width: number, height: number, alpha = 255) {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            data.set(
                [(x / width) * 255, (y / height) * 255, ((x + y) / (width + height)) * 255, alpha],
                (y * width + x) * 4,
            );
        }
    }

    return { data, width, height };
}

const radii = [0.05, 0.2, 0.5, 0.8, 1];

describe("the lens rules", () => {
    test("match the angles worked out by hand", () => {
        // Full strength is 80°, and an equidistant lens puts 40° halfway out.
        const half = Math.tan((40 * Math.PI) / 180) / Math.tan((80 * Math.PI) / 180);

        expect(halfAngle(100)).toBeCloseTo(1.396, 3);
        expect(bendRadius(0.5, 100, "equidistant")).toBeCloseTo(half, 12);
        expect(bendRadius(1, 100, "equidistant")).toBeCloseTo(1, 12);
    });

    test("straightening undoes bending, for every lens and strength", () => {
        for (const projection of PROJECTIONS) {
            for (const strength of [1, 30, 60, 100]) {
                for (const radius of radii) {
                    const there = bendRadius(radius, strength, projection);

                    expect(straightenRadius(there, strength, projection)).toBeCloseTo(radius, 9);
                }
            }
        }
    });

    test("no strength changes nothing", () => {
        for (const radius of radii) {
            expect(bendRadius(radius, 0, "equisolid")).toBe(radius);
            expect(straightenRadius(radius, 0, "equisolid")).toBe(radius);
        }

        expect(fillZoom(0.5, 0, "equisolid")).toBe(1);
    });
});

describe("planLens", () => {
    /** Where a result pixel looks in the source. */
    function lookup(size: { width: number; height: number }, value: Lens, x: number, y: number) {
        const plan = planLens(size, value);
        const dx = x - plan.output.x;
        const dy = y - plan.output.y;
        const radius = Math.hypot(dx, dy) / plan.reach;
        const scale = radius === 0 ? 0 : plan.map(radius) / radius;

        return { x: plan.source.x + dx * scale, y: plan.source.y + dy * scale };
    }

    test("no result pixel looks outside the picture, wherever the middle is", () => {
        const size = { width: 900, height: 400 };

        for (const mode of ["add", "remove"] as const) {
            for (const projection of PROJECTIONS) {
                for (const [x, y] of [
                    [0.5, 0.5],
                    [0.1, 0.8],
                    [0, 0.5],
                    [1, 1],
                ]) {
                    const value = lens({ mode, projection, x, y, strength: 90 });

                    for (let step = 0; step <= 40; step += 1) {
                        const edges = [
                            [(step / 40) * 900, 0],
                            [(step / 40) * 900, 400],
                            [0, (step / 40) * 400],
                            [900, (step / 40) * 400],
                        ];

                        for (const [ex, ey] of edges) {
                            const at = lookup(size, value, ex, ey);

                            expect(at.x).toBeGreaterThanOrEqual(-1e-6);
                            expect(at.x).toBeLessThanOrEqual(900 + 1e-6);
                            expect(at.y).toBeGreaterThanOrEqual(-1e-6);
                            expect(at.y).toBeLessThanOrEqual(400 + 1e-6);
                        }
                    }
                }
            }
        }
    });

    test("straightening fills the frame and wastes nothing: one side is reached exactly", () => {
        const size = { width: 900, height: 400 };
        const top = lookup(size, lens({ mode: "remove", strength: 70 }), 450, 0);

        expect(top.y).toBeCloseTo(0, 6);
    });

    test("a disc is square and stays inside the picture", () => {
        const plan = planLens({ width: 900, height: 400 }, lens({ frame: "circle", x: 0, y: 1 }));

        expect([plan.width, plan.height]).toEqual([400, 400]);
        expect(plan.source).toEqual({ x: 200, y: 200 });
    });
});

describe("renderLens", () => {
    test("no strength returns the picture, pixel for pixel", () => {
        const picture = gradient(61, 40);

        expect([...renderLens(picture, lens({ strength: 0 })).data]).toEqual([...picture.data]);
    });

    test("a bent picture straightened again is the picture it started from", () => {
        const picture = gradient(240, 160);
        const bent = renderLens(picture, lens({ strength: 60 }));
        const plan = planLens(bent, lens({ mode: "remove", strength: 60 }));
        const back = renderLens(bent, lens({ mode: "remove", strength: 60 }));
        // Straightening enlarges to hide its blank edges; that is a plain zoom.
        const enlarge = 1 / bendRadius(straightenRadius(0.5, 60, "equidistant"), 60, "equidistant");
        const zoom = 0.5 * enlarge;

        expect(zoom).toBeCloseTo(1, 9);

        const factor = (radius: number) => bendRadius(plan.map(radius), 60, "equidistant") / radius;
        const scale = factor(0.4);

        // The same enlargement everywhere is what makes it a zoom and not a bend.
        expect(factor(0.1)).toBeCloseTo(scale, 9);
        expect(factor(0.9)).toBeCloseTo(scale, 9);

        for (const [x, y] of [
            [120, 80],
            [60, 40],
            [200, 120],
        ]) {
            const at = (y * 240 + x) * 4;
            const sourceX = 120 + (x + 0.5 - 120) * scale;
            const sourceY = 80 + (y + 0.5 - 80) * scale;

            expect(Math.abs(back.data[at] - ((sourceX - 0.5) / 240) * 255)).toBeLessThan(2.5);
            expect(Math.abs(back.data[at + 1] - ((sourceY - 0.5) / 160) * 255)).toBeLessThan(2.5);
        }
    });

    test("outside the disc is the surround, and inside is the picture", () => {
        const picture = gradient(80, 60);
        const corner = (surround: Lens["surround"]) => [
            ...renderLens(picture, lens({ frame: "circle", surround })).data.slice(0, 4),
        ];

        expect(corner("black")).toEqual([0, 0, 0, 255]);
        expect(corner("white")).toEqual([255, 255, 255, 255]);
        expect(corner("transparent")).toEqual([0, 0, 0, 0]);

        const disc = renderLens(picture, lens({ frame: "circle", surround: "transparent" }));

        expect(disc.data[(30 * 60 + 30) * 4 + 3]).toBe(255);
    });

    test("see-through pixels lend no colour to their neighbours", () => {
        const picture = gradient(40, 40, 0);

        // Hidden white beside visible black must not turn the edge grey.
        for (let index = 0; index < 40 * 40; index += 1) {
            const black = index % 40 < 20;

            picture.data.set(black ? [0, 0, 0, 255] : [255, 255, 255, 0], index * 4);
        }

        const { data } = renderLens(picture, lens({ strength: 80 }));

        for (let index = 0; index < data.length; index += 4) {
            expect(data[index]).toBe(0);
        }
    });

    test("a vignette darkens the corner and leaves the middle", () => {
        const picture = {
            data: new Uint8ClampedArray(50 * 50 * 4).fill(255),
            width: 50,
            height: 50,
        };
        const { data } = renderLens(picture, lens({ vignette: 100 }));

        expect(data[0]).toBeLessThan(20);
        expect(data[(25 * 50 + 25) * 4]).toBe(255);
    });

    test("a fringe moves red and blue apart and leaves green", () => {
        const picture = gradient(200, 100);
        const plain = renderLens(picture, lens({}));
        const fringed = renderLens(picture, lens({ fringe: 100 }));
        const at = (50 * 200 + 190) * 4;

        expect(fringed.data[at + 1]).toBe(plain.data[at + 1]);
        expect(fringed.data[at]).toBeLessThan(plain.data[at]);
    });
});

describe("looks, names and links", () => {
    test("a look keeps the middle the reader chose, and is recognised until it is changed", () => {
        for (const id of LOOK_IDS) {
            const worn = applyLook(lens({ x: 0.2, y: 0.9, mode: "remove" }), id);

            expect([worn.x, worn.y, worn.mode]).toEqual([0.2, 0.9, "add"]);
            expect(lookOf(worn)).toBe(id);
            expect(lookOf({ ...worn, strength: worn.strength - 1 })).toBeNull();
            expect(lookOf({ ...worn, mode: "remove" })).toBeNull();
        }
    });

    test("the file says which way it went", () => {
        expect(buildOutputFilename("IMG 12.heic.png", "add", "jpeg")).toEndWith("-fisheye.jpg");
        expect(buildOutputFilename("a.png", "remove", "webp")).toBe("a-straight.webp");
    });

    test("each link field degrades on its own", () => {
        expect(fisheyeSearchParamsSchema.parse({ mode: "remove", strength: "400" })).toEqual({
            mode: "remove",
            strength: undefined,
            format: undefined,
            quality: undefined,
        });
    });
});

describe("the client message slice", () => {
    test("carries every namespace a client component asks for", () => {
        const used = namespacesUsedByClientComponents(
            join(import.meta.dir, "..", "components"),
            "fisheye",
        );
        const shipped = namespacesInSlice("fisheye");

        expect(used.length).toBeGreaterThan(1);
        expect(used.filter((name) => !shipped.includes(name))).toEqual([]);
        expect(shipped.filter((name) => !Object.keys(en.fisheye).includes(name))).toEqual([]);
    });
});
