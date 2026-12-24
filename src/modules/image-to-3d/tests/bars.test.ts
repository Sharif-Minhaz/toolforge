import { describe, expect, test } from "bun:test";

import { buildObjectMesh } from "@/modules/image-to-3d/domain/assemble";
import {
    alongWidth,
    joinBars,
    narrowRails,
    numbered,
    placeBar,
    sharedName,
    type Bar,
} from "@/modules/image-to-3d/domain/bars";
import type { ObjectPart, Vector3 } from "@/modules/image-to-3d/types";
import { parseObjectSpec } from "@/modules/image-to-3d/validation/object-spec";

import { signedVolume, unmatchedEdges } from "./geometry";
import { part, spec } from "./specs";

function bar(from: Vector3, to: Vector3, overrides: Partial<Bar> = {}): Bar {
    return { from, to, width: 2, thickness: 2, ...overrides };
}

function placed(source: Bar, overrides: Partial<ObjectPart> = {}): ObjectPart {
    const placement = placeBar(source);

    if (placement === null) {
        throw new Error("placed nothing");
    }

    return part({ ...placement, ...overrides });
}

function piece(source: Bar, overrides: Partial<ObjectPart> = {}) {
    return { bar: source, part: placed(source, overrides) };
}

/** The middle of the built bar's two end faces, in the coordinates it was given in. */
function builtEnds(source: Bar): Vector3[] {
    // A marker on the ground at the origin would move the model's centre, so the
    // comparison is of the span between the ends, which grounding cannot change.
    const built = buildObjectMesh(spec([placed(source, { taper: 0.5 })]), "low");

    if (built === null) {
        throw new Error("built nothing");
    }

    const { positions } = built.mesh;
    const corners = Array.from({ length: positions.length / 3 }, (_, index) => [
        positions[index * 3] / 10,
        positions[index * 3 + 1] / 10,
        positions[index * 3 + 2] / 10,
    ]);
    // The box writes its faces in a fixed order: the third is the far end, the
    // fourth the near one.
    const middle = (first: number): Vector3 => {
        const face = corners.slice(first, first + 4);
        const mean = (axis: number) => face.reduce((sum, corner) => sum + corner[axis], 0) / 4;

        return [mean(0), mean(1), mean(2)];
    };

    return [middle(12), middle(8)];
}

describe("placeBar", () => {
    test("leaves a bar along an axis untilted, sized the way it was described", () => {
        const across = { width: 6, thickness: 4 };

        expect(placeBar(bar([25, 60, -20], [25, 60, 20], across))).toEqual({
            axis: "z",
            size: [6, 4, 40],
            position: [25, 60, 0],
            tilt: [0, 0, 0],
        });
        expect(placeBar(bar([3, 0, 3], [3, 40, 3], across))?.size).toEqual([6, 40, 4]);
        expect(placeBar(bar([-20, 5, 0], [20, 5, 0], across))?.size).toEqual([40, 4, 6]);
    });

    test("runs from the first end to the second, in every direction", () => {
        const directions: Vector3[] = [];

        for (const x of [-1, -0.3, 0, 0.4, 1]) {
            for (const y of [-1, -0.2, 0, 0.5, 1]) {
                for (const z of [-1, -0.6, 0, 0.1, 1]) {
                    if (x !== 0 || y !== 0 || z !== 0) {
                        directions.push([x * 20, y * 20, z * 20]);
                    }
                }
            }
        }

        for (const to of directions) {
            const [near, far] = builtEnds(bar([0, 0, 0], to));

            for (let axis = 0; axis < 3; axis += 1) {
                expect(far[axis] - near[axis]).toBeCloseTo(to[axis], 3);
            }
        }
    });

    test("stays closed and facing out at any lean", () => {
        for (const to of [
            [9, 24, 0],
            [-9, -24, 5],
            [20, 6, -8],
        ] as const) {
            const built = buildObjectMesh(spec([placed(bar([0, 0, 0], to))]), "low");

            expect(built && unmatchedEdges(built.mesh)).toEqual([]);
            expect(built && signedVolume(built.mesh)).toBeGreaterThan(0);
        }
    });

    test("has nothing to place when both ends are one place", () => {
        expect(placeBar(bar([1, 2, 3], [1, 2, 3]))).toBeNull();
    });
});

describe("narrowRails", () => {
    const seat = {
        bar: null,
        part: part({ shape: "rounded_box", size: [56, 10, 56], position: [0, 45, 0] }),
    };

    test("makes a rail of a side whose width is its length written twice", () => {
        const rail = piece(bar([-26, 40, 26], [26, 40, 26], { width: 56, thickness: 6 }));
        const [, narrowed] = narrowRails([seat, rail]);

        expect(narrowed.part.size).toEqual([52, 6, 6]);
        expect(narrowed.bar?.width).toBe(6);
    });

    test("leaves a slab that lies over the middle as wide as it was", () => {
        const top = piece(bar([-26, 40, 0], [26, 40, 0], { width: 56, thickness: 6 }));

        expect(narrowRails([seat, top])[1]).toEqual(top);
        // And a slab on its own, which hangs over by the same on both sides.
        expect(narrowRails([top])[0]).toEqual(top);
    });
});

describe("joinBars", () => {
    test("grows a leg up to the armrest that floats over it, and runs the armrest back to its post", () => {
        // An armchair as a live run described it: legs that stop at the seat,
        // and armrests that touch neither them nor the backrest.
        const [leg, , armrest] = joinBars([
            piece(bar([25, 0, 25], [25, 40, 25], { width: 4, thickness: 4 }), { mirror: true }),
            piece(bar([25, 0, -25], [25, 85, -25], { width: 4, thickness: 4 }), { mirror: true }),
            piece(bar([28, 58, 25], [28, 58, -15], { width: 5, thickness: 4 }), { mirror: true }),
        ]);

        // Into the armrest, which spans 56 to 60, and still standing on the ground.
        expect(leg.position[1] + leg.size[1] / 2).toBeGreaterThan(56.5);
        expect(leg.position[1] + leg.size[1] / 2).toBeLessThanOrEqual(60);
        expect(leg.position[1] - leg.size[1] / 2).toBeCloseTo(0, 5);
        expect(armrest.position[2] - armrest.size[2] / 2).toBeLessThan(-22);
        // Flush with the front of the leg, which is 4 deep, and level on top.
        expect(armrest.position[2] + armrest.size[2] / 2).toBeCloseTo(27, 5);
        expect(leg.position[1] + leg.size[1] / 2).toBeCloseTo(60, 5);
    });

    test("does not let a cushion hold an armrest up", () => {
        const [, , armrest] = joinBars([
            {
                bar: null,
                part: part({ shape: "cushion", size: [50, 45, 10], position: [0, 65, -20] }),
            },
            piece(bar([25, 0, -25], [25, 85, -25])),
            piece(bar([25, 55, 25], [25, 55, -15])),
        ]);

        expect(armrest.position[2] - armrest.size[2] / 2).toBeLessThan(-23);
    });

    test("does not let a bar be held up by its own other half written twice", () => {
        // Both armrests listed and both marked mirrored, so each has a copy
        // lying exactly along it.
        const armrest = bar([25, 55, 25], [25, 55, -15]);
        const opposite = bar([-25, 55, 25], [-25, 55, -15]);
        const [, built] = joinBars([
            piece(bar([25, 0, -25], [25, 85, -25]), { mirror: true }),
            piece(armrest, { mirror: true }),
            piece(opposite, { mirror: true }),
        ]);

        expect(built.position[2] - built.size[2] / 2).toBeLessThan(-23);
    });

    test("mirrors the leg a rung reaches for on the far side", () => {
        const [leg] = joinBars([
            piece(bar([15, 70, 15], [18, 0, 18], { width: 3, thickness: 3 })),
            piece(bar([17, 20, 17], [-17, 20, 17])),
        ]);

        expect(leg.mirror).toBe(true);
    });

    test("leaves an end alone when nothing is near it, and a joint alone when it is made", () => {
        const stem = bar([0, 0, 0], [0, 30, 0]);
        const arm = bar([0, 30, 0], [20, 40, 0]);

        expect(joinBars([piece(stem), piece(arm)])).toEqual([placed(stem), placed(arm)]);
    });
});

describe("a bar in the model's answer", () => {
    const answer = (parts: unknown[]) => JSON.stringify({ name: "x", height_cm: 1, parts });
    const raw = {
        name: "back cushion",
        shape: "bar",
        section: "soft",
        from: [0, 45, -10],
        to: [0, 85, -20],
        width: 48,
        thickness: 12,
        taper: 1,
        color: "#d8cfc4",
        mirror: false,
    };

    test("becomes the shape its section names, leaning the way its ends say", () => {
        const result = parseObjectSpec(answer([raw]));
        const cushion = result.ok ? result.spec.parts[0] : null;

        expect(cushion?.shape).toBe("cushion");
        expect(cushion?.position).toEqual([0, 65, -15]);
        // The top further back than the bottom is a negative turn about x.
        expect(cushion?.tilt[0]).toBeCloseTo((-Math.atan2(10, 40) * 180) / Math.PI, 5);
    });

    test("is dropped, and only it, when it has no length", () => {
        const result = parseObjectSpec(answer([{ ...raw, to: raw.from }, raw]));

        expect(result.ok && result.spec.parts).toHaveLength(1);
    });
});

describe("several of one thing", () => {
    test("are numbered in the singular", () => {
        expect(
            ["road wheels", "torches", "feet", "Shelves", "glass", "leg"].map((name) =>
                numbered(name, 2),
            ),
        ).toEqual(["road wheel 2", "torch 2", "foot 2", "shelf 2", "glass 2", "leg 2"]);
    });

    test("share the name without the number", () => {
        expect(sharedName("road wheel 12")).toBe("road wheel");
        expect(sharedName("type 2 tail")).toBe("type 2 tail");
    });
});

describe("alongWidth", () => {
    test("lays a blade with no length along its width", () => {
        const blade = alongWidth(bar([0, 55, 0], [0, 55, 0], { width: 140, thickness: 3 }));

        expect(blade.from).toEqual([-70, 55, 0]);
        expect(blade.to).toEqual([70, 55, 0]);
        expect(blade.width).toBe(3);
    });

    test("leaves alone a bar with a length, and a cushion without one", () => {
        const wide = bar([0, 0, 0], [0, 10, 0], { width: 140, thickness: 3 });
        const cushion = bar([0, 45, 0], [0, 45, 0], { width: 48, thickness: 12 });

        expect(alongWidth(wide)).toBe(wide);
        expect(alongWidth(cushion)).toBe(cushion);
    });
});
