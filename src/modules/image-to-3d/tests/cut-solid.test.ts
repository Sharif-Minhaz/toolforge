import { describe, expect, test } from "bun:test";

import { buildObjectMesh } from "@/modules/image-to-3d/domain/assemble";
import { cutSolid } from "@/modules/image-to-3d/domain/cut-solid";
import { traceRegion, type Point } from "@/modules/image-to-3d/domain/trace";
import {
    MESH_DETAILS,
    type Mesh,
    type MeshDetail,
    type PartOutline,
} from "@/modules/image-to-3d/types";

import { directedEdgeCounts, signedVolume, unmatchedEdges } from "./geometry";
import { part, spec } from "./specs";

/** Pixels a side, ten to the centimetre, so every outline is 20 cm across at most. */
const SIZE = 200;
const GRAIN = 0.1;

function outlined(isInside: (x: number, y: number) => boolean, edge = 0): PartOutline {
    const inside = Uint8Array.from({ length: SIZE * SIZE }, (_, pixel) =>
        isInside((pixel % SIZE) + 0.5, Math.floor(pixel / SIZE) + 0.5) ? 1 : 0,
    );
    const faces = traceRegion({ width: SIZE, height: SIZE, inside }, 0.4).map((rings) =>
        rings.map((ring) =>
            ring
                .map(([x, y]): Point => [(x - SIZE / 2) * GRAIN, (SIZE / 2 - y) * GRAIN])
                .toReversed(),
        ),
    );

    return { faces, across: [1, 0, 0], up: [0, 1, 0], edge, grain: GRAIN };
}

const away = (x: number, y: number) => Math.hypot(x - 100, y - 100);
const SHAPES: Record<string, (x: number, y: number) => boolean> = {
    "an L": (x, y) => x > 30 && x < 170 && y > 30 && y < 170 && (x < 80 || y > 120),
    "a ring": (x, y) => away(x, y) < 80 && away(x, y) > 60,
    "a star": (x, y) => away(x, y) < 45 + 35 * Math.cos(5 * Math.atan2(y - 100, x - 100)),
    "two pieces": (x, y) => y > 60 && y < 140 && (x < 80 || x > 120),
    "a comb": (x, y) => x > 20 && x < 180 && y > 40 && y < 160 && (y < 70 || x % 20 < 9),
};

function build(outline: PartOutline, detail: MeshDetail, depth = 6, taper = 1): Mesh {
    const built = buildObjectMesh(
        spec([part({ size: [16, 16, depth], position: [0, 10, 0], taper, outline })]),
        detail,
    );

    if (built === null) {
        throw new Error("nothing was built");
    }

    return built.mesh;
}

describe("a part cut along its outline", () => {
    for (const [name, isInside] of Object.entries(SHAPES)) {
        for (const detail of MESH_DETAILS) {
            test(`${name}, ${detail}: closed and facing out, sawn, eased or turned right over`, () => {
                for (const edge of [0, 0.6, Infinity]) {
                    const mesh = build(outlined(isInside, edge), detail);

                    expect(mesh.groups.map(({ shape }) => shape)).toEqual(["cut"]);
                    expect(unmatchedEdges(mesh)).toEqual([]);
                    expect(Math.max(...directedEdgeCounts(mesh).values())).toBe(1);
                    expect(signedVolume(mesh)).toBeGreaterThan(0);
                }
            });
        }
    }

    test("is as large as its outline and as deep as it was described", () => {
        const pixels = Math.PI * (80 ** 2 - 60 ** 2);
        const mesh = build(outlined(SHAPES["a ring"]), "high");
        const depths = mesh.positions.filter((_, index) => index % 3 === 2);

        // Cubic millimetres, from square pixels of a millimetre and 60 of depth.
        expect(Math.abs(signedVolume(mesh) / (pixels * 60) - 1)).toBeLessThan(0.02);
        expect(Math.max(...depths) - Math.min(...depths)).toBeCloseTo(60, 3);
    });

    test("loses its corners to a rounded edge, and all of its flat to a round one", () => {
        const [sawn, eased, round] = [0, 0.6, Infinity].map((edge) =>
            signedVolume(build(outlined(SHAPES["a ring"], edge), "high", 2)),
        );

        expect(eased).toBeLessThan(sawn * 0.99);
        // A round rod is π/4 of the square one round it.
        expect(Math.abs(round / sawn - Math.PI / 4)).toBeLessThan(0.05);
    });

    test("narrows toward its top from front to back, never across what the photo shows", () => {
        const mesh = build(
            outlined((x, y) => x > 40 && x < 160 && y > 20 && y < 180),
            "low",
            6,
            0.5,
        );
        const reach = (axis: number, low: number, high: number) =>
            Math.max(
                ...Array.from({ length: mesh.positions.length / 3 }, (_, vertex) => vertex)
                    .filter(
                        (vertex) =>
                            mesh.positions[vertex * 3 + 1] >= low &&
                            mesh.positions[vertex * 3 + 1] <= high,
                    )
                    .map((vertex) => Math.abs(mesh.positions[vertex * 3 + axis])),
            );
        const top = Math.max(...mesh.positions.filter((_, index) => index % 3 === 1));

        expect(reach(2, 0, 1)).toBeCloseTo(30, 0);
        expect(reach(2, top - 1, top)).toBeCloseTo(15, 0);
        expect(reach(0, top - 3, top)).toBeCloseTo(reach(0, 0, 3), 0);
    });
});

describe("an outline that cannot be cut", () => {
    /** Crosses itself, which nothing traced from a photo does. */
    const crossed: PartOutline = {
        faces: [
            [
                [
                    [-5, -5],
                    [5, 5],
                    [5, -5],
                    [-5, 5],
                ],
            ],
        ],
        across: [1, 0, 0],
        up: [0, 1, 0],
        edge: 0,
        grain: GRAIN,
    };

    test("is refused, and the part is the shape it was described as", () => {
        expect(cutSolid(crossed, 4, 1, "medium")).toBeNull();
        expect(build(crossed, "medium").groups.map(({ shape }) => shape)).toEqual(["box"]);
    });
});
