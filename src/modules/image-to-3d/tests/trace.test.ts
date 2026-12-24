import { describe, expect, test } from "bun:test";

import {
    signedArea,
    simplify,
    traceRegion,
    type Point,
    type Region,
} from "@/modules/image-to-3d/domain/trace";

const SIZE = 120;

function region(isInside: (x: number, y: number) => boolean): Region {
    return {
        width: SIZE,
        height: SIZE,
        inside: Uint8Array.from({ length: SIZE * SIZE }, (_, pixel) =>
            isInside((pixel % SIZE) + 0.5, Math.floor(pixel / SIZE) + 0.5) ? 1 : 0,
        ),
    };
}

function pixelsOf({ inside }: Region): number {
    return inside.reduce((sum, value) => sum + value, 0);
}

/** The area inside the outer edges and outside the holes, which run the other way. */
function areaOf(faces: readonly (readonly (readonly Point[])[])[]): number {
    return faces.flat().reduce((sum, ring) => sum + signedArea(ring), 0);
}

const awayFrom = (x: number, y: number) => Math.hypot(x - 60, y - 60);

describe("traceRegion", () => {
    test("runs along a slanted edge as a line and not as stairs", () => {
        const slope = region((x, y) => x > 20 && y < 100 && y > x);
        const [[ring]] = traceRegion(slope, 0.8);

        expect(ring.length).toBeLessThanOrEqual(8);
        // The two sharp points of it are blunted a little, and nothing else is.
        expect(Math.abs(areaOf([[ring]]) / pixelsOf(slope) - 1)).toBeLessThan(0.04);
    });

    test("keeps a hole as an edge of its own, running the other way", () => {
        const washer = region((x, y) => awayFrom(x, y) < 50 && awayFrom(x, y) > 20);
        const faces = traceRegion(washer, 0.4);

        expect(faces).toHaveLength(1);
        expect(faces[0].map((ring) => signedArea(ring) > 0)).toEqual([true, false]);
        expect(Math.abs(areaOf(faces) / pixelsOf(washer) - 1)).toBeLessThan(0.02);
    });

    test("tells apart what does not touch, and an island from the hole it lies in", () => {
        const apart = region((x, y) => y > 30 && y < 90 && (x < 40 || x > 80));
        const target = region((x, y) => {
            const away = awayFrom(x, y);

            return away < 15 || (away > 30 && away < 50);
        });

        expect(traceRegion(apart, 0.4).map((rings) => rings.length)).toEqual([1, 1]);
        expect(
            traceRegion(target, 0.4)
                .map((rings) => rings.length)
                .toSorted(),
        ).toEqual([1, 2]);
    });

    test("follows an object out of the picture's own edge, and finds nothing in nothing", () => {
        const cropped = region((x) => x > 60);

        expect(Math.abs(areaOf(traceRegion(cropped, 0.4)) / pixelsOf(cropped) - 1)).toBeLessThan(
            0.02,
        );
        expect(
            traceRegion(
                region(() => false),
                0.4,
            ),
        ).toEqual([]);
    });
});

describe("simplify", () => {
    test("drops what a straight line says as well, and nothing further out than that", () => {
        const wavy: Point[] = Array.from({ length: 200 }, (_, index) => {
            const angle = (index / 200) * Math.PI * 2;
            const radius = 50 + Math.sin(angle * 40) * 0.3;

            return [Math.cos(angle) * radius, Math.sin(angle) * radius];
        });
        const plain = simplify(wavy, 1);

        expect(plain.length).toBeLessThan(30);
        expect(Math.abs(signedArea(plain) / signedArea(wavy) - 1)).toBeLessThan(0.04);
    });
});
