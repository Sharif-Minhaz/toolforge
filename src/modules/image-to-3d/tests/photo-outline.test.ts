import { describe, expect, test } from "bun:test";

import { buildObjectMesh } from "@/modules/image-to-3d/domain/assemble";
import { placeBar, type Bar, type ReadPiece } from "@/modules/image-to-3d/domain/bars";
import { projectPoint, type PhotoCamera } from "@/modules/image-to-3d/domain/camera";
import {
    mapOutline,
    sharpenBlocks,
    wayBack,
    widenBacks,
} from "@/modules/image-to-3d/domain/photo-outline";
import { skinParts } from "@/modules/image-to-3d/domain/photo-skin";
import type { Vector3 } from "@/modules/image-to-3d/types";

import { signedVolume, unmatchedEdges } from "./geometry";
import { paint, RED } from "./pictures";
import { part, spec } from "./specs";

const SIZE = 400;
const PLAIN = paint(SIZE, SIZE, () => RED);

function mask(isObject: (x: number, y: number) => boolean) {
    const object = Uint8Array.from({ length: SIZE * SIZE }, (_, pixel) =>
        isObject((pixel % SIZE) + 0.5, Math.floor(pixel / SIZE) + 0.5) ? 1 : 0,
    );

    return mapOutline(object, { width: SIZE, height: SIZE });
}

function camera(overrides: Partial<PhotoCamera> = {}): PhotoCamera {
    return { yaw: 0, pitch: 0, nearness: 0, scale: 10, x: 500, y: 500, pivot: 0, ...overrides };
}

describe("mapOutline", () => {
    const disc = mask((x, y) => Math.hypot(x - 200, y - 200) < 100);

    test("leads back to the nearest edge, and nowhere from on the object", () => {
        expect(wayBack(disc, 200, 200)).toEqual([0, 0]);

        const [across, down] = wayBack(disc, 340, 200);

        expect(across).toBeCloseTo(-40, -0.5);
        expect(Math.abs(down)).toBeLessThan(8);
    });

    test("counts a gap inside the object as the object", () => {
        const ring = mask((x, y) => {
            const distance = Math.hypot(x - 200, y - 200);

            return distance < 100 && distance > 50;
        });

        expect(wayBack(ring, 200, 200)).toEqual([0, 0]);
    });
});

describe("sharpenBlocks", () => {
    const from = camera({ yaw: 0.78, pitch: 0.5, scale: 80, pivot: 3 });
    const cube: ReadPiece = {
        bar: null,
        part: part({ name: "cube", shape: "rounded_box", size: [6, 6, 6], position: [0, 3, 0] }),
    };
    /** The outline of a cube whose edges are rounded off by `radius` centimetres. */
    const cubeMask = (radius: number) => {
        const inner = 3 - radius;
        const corners = [-1, 1].flatMap((x) =>
            [-1, 1].flatMap((y) =>
                [-1, 1].map((z) => {
                    const at: Vector3 = [x * inner, 3 + y * inner, z * inner];

                    return projectPoint(from, at).map((value) => (value / 1000) * SIZE);
                }),
            ),
        );
        const round = (radius * from.scale * SIZE) / 1000;

        const sides = Array.from({ length: 72 }, (_, step) => {
            const angle = (step / 72) * Math.PI * 2;
            const [right, below] = [Math.cos(angle), Math.sin(angle)];
            const most = Math.max(...corners.map(([a, b]) => a * right + b * below));

            return { right, below, most: most + round };
        });

        return mask((x, y) =>
            sides.every(({ right, below, most }) => x * right + y * below <= most),
        );
    };

    test("gives a cube its sharp corners when the photo shows them", () => {
        expect(sharpenBlocks([cube], from, cubeMask(0))[0].part.shape).toBe("box");
    });

    test("leaves a cube that is rounded in the photo rounded", () => {
        expect(sharpenBlocks([cube], from, cubeMask(1))[0].part.shape).toBe("rounded_box");
    });
});

describe("a rounded block", () => {
    test("is still a block: its corners are cut by a twentieth of it, not a fifth", () => {
        const built = buildObjectMesh(
            spec([part({ shape: "rounded_box", size: [6, 6, 6], position: [0, 3, 0] })]),
            "medium",
        );
        const { positions } = built?.mesh ?? { positions: new Float32Array() };
        const flat = positions.filter(
            (value, index) => index % 3 === 0 && Math.abs(positions[index + 2] - 30) < 0.01,
        );

        expect(Math.max(...flat)).toBeGreaterThan(26);
    });
});

/** A chair's back 40 wide and 50 tall over a seat, seen square from the front. */
const BACK_BAR: Bar = { from: [0, 40, -20], to: [0, 90, -20], width: 40, thickness: 4 };
const BACK: ReadPiece = {
    bar: BACK_BAR,
    part: part({ ...(placeBar(BACK_BAR) ?? {}), name: "backrest", shape: "box" }),
};
const SEAT: ReadPiece = {
    bar: null,
    part: part({ name: "seat", size: [60, 4, 50], position: [0, 40, 0] }),
};
const FRONT = camera({ pivot: 50 });
/** In pixels: x 200 is the middle, 4 px a centimetre, y 200 is 50 cm up. */
const ARCH = mask((x, y) => {
    const [across, up] = [(x - 200) / 4, 50 - (y - 200) / 4];

    return up > 0 && (up < 70 ? Math.abs(across) < 30 : Math.hypot(across, up - 70) < 30);
});

describe("widenBacks", () => {
    test("takes a back out to the sides and the top of the outline", () => {
        const [, { bar }] = widenBacks([SEAT, BACK], FRONT, ARCH);

        expect(bar?.width).toBeGreaterThan(54);
        expect(bar?.width).toBeLessThanOrEqual(60);
        expect(bar?.to[1]).toBeGreaterThan(97);
        expect(bar?.from[1]).toBe(40);
    });

    test("leaves a back that stands between posts", () => {
        const bar: Bar = { from: [28, 0, -20], to: [28, 95, -20], width: 4, thickness: 4 };
        const post: ReadPiece = { bar, part: part({ ...(placeBar(bar) ?? {}), mirror: true }) };

        expect(widenBacks([SEAT, BACK, post], FRONT, ARCH)[1]).toEqual(BACK);
    });
});

describe("a panel cut to the photo's outline", () => {
    const panel = spec([part({ name: "back", size: [60, 100, 4], position: [0, 50, 0] })]);
    const built = buildObjectMesh(panel, "medium");

    if (built === null) {
        throw new Error("nothing was built");
    }

    const { mesh } = skinParts(
        built,
        { camera: FRONT, edge: ARCH, facing: null, isTwoSided: true, ink: null },
        PLAIN,
        "medium",
    );
    const across = (low: number, high: number) =>
        Math.max(
            ...Array.from({ length: mesh.positions.length / 3 }, (_, vertex) =>
                mesh.positions[vertex * 3 + 1] >= low && mesh.positions[vertex * 3 + 1] <= high
                    ? Math.abs(mesh.positions[vertex * 3])
                    : 0,
            ),
        );

    test("has the arch's round top and its own straight sides", () => {
        expect(across(0, 600)).toBeGreaterThan(290);
        // The corner of the rectangle is 300 out at 1000 up; the arch there is not.
        expect(across(960, 1000)).toBeLessThan(180);
    });

    test("is still one closed solid, as thick as it was", () => {
        const depths = mesh.positions.filter((_, index) => index % 3 === 2);

        expect(unmatchedEdges(mesh)).toEqual([]);
        expect(signedVolume(mesh)).toBeGreaterThan(0);
        expect(Math.max(...depths) - Math.min(...depths)).toBeCloseTo(40, 3);
    });
});
