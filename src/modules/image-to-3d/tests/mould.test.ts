import { describe, expect, test } from "bun:test";

import { mouldObject } from "@/modules/image-to-3d/domain/mould";
import { skinMould } from "@/modules/image-to-3d/domain/photo-skin";
import type { Mesh, PhotoPixels } from "@/modules/image-to-3d/types";

import { signedVolume, unmatchedEdges } from "./geometry";
import { BLUE, isIn, paint, RED, WHITE } from "./pictures";
import { part, spec } from "./specs";

const SIZE = 200;

function outlineOf(photo: PhotoPixels): Uint8Array {
    return Uint8Array.from({ length: photo.width * photo.height }, (_, pixel) =>
        photo.data[pixel * 4 + 1] === 255 ? 0 : 1,
    );
}

function reach(mesh: Mesh, axis: number): [number, number] {
    const values = mesh.positions.filter((_, index) => index % 3 === axis);

    return [Math.min(...values), Math.max(...values)];
}

const BALL = paint(SIZE, SIZE, (x, y) => (Math.hypot(x - 100, y - 100) < 70 ? RED : WHITE));
const BALL_SPEC = {
    ...spec([part({ shape: "sphere", size: [14, 14, 14] })], "ball"),
    heightCm: 14,
};

function mould(photo: PhotoPixels, of = BALL_SPEC, relief = false) {
    const made = mouldObject({
        spec: of,
        photo,
        object: outlineOf(photo),
        detail: "medium",
        relief,
    });

    if (made === null) {
        throw new Error("nothing was moulded");
    }

    return made;
}

describe("mouldObject", () => {
    test("rounds a disc into a ball standing on the ground, at the described height", () => {
        const { mesh } = mould(BALL);
        const [low, high] = reach(mesh, 1);
        const [back, front] = reach(mesh, 2);

        expect(low).toBeCloseTo(0, 5);
        expect(high).toBeGreaterThan(136);
        expect(high).toBeLessThan(144);
        expect(front - back).toBeGreaterThan(130);
        expect(front - back).toBeLessThan(150);
    });

    test("is one closed solid facing outward, holes and all", () => {
        const ring = paint(SIZE, SIZE, (x, y) => {
            const distance = Math.hypot(x - 100, y - 100);

            return distance < 80 && distance > 35 ? RED : WHITE;
        });

        for (const photo of [BALL, ring]) {
            const { mesh } = mould(photo, BALL_SPEC, true);

            expect(unmatchedEdges(mesh)).toEqual([]);
            expect(signedVolume(mesh)).toBeGreaterThan(0);
        }
    });

    test("is as deep as the object was described, not as its outline suggests", () => {
        const flat = {
            ...spec([part({ shape: "box", size: [14, 14, 7] })], "loaf"),
            heightCm: 14,
        };
        const [back, front] = reach(mould(BALL, flat).mesh, 2);

        expect(front - back).toBeGreaterThan(62);
        expect(front - back).toBeLessThan(78);
    });

    test("still has a size when the model gave no height", () => {
        const [, high] = reach(mould(BALL, { ...BALL_SPEC, heightCm: 0 }).mesh, 1);

        expect(high).toBeGreaterThan(130);
    });
});

describe("skinMould", () => {
    // Red above, blue below, and an eye's worth of white in the red: a fiftieth of
    // the picture across, which is what one takes up in a photo of a whole person.
    const photo = paint(SIZE, SIZE, (x, y) => {
        if (Math.hypot(x - 100, y - 100) >= 70) {
            return WHITE;
        }

        return isIn(x, y, [98, 64, 102, 68]) ? [250, 250, 250] : y < 100 ? RED : BLUE;
    });
    const made = mould(photo);
    const brightest = (faced: boolean, onBack: boolean) => {
        const { mesh } = skinMould(made, photo, faced);

        return Math.max(
            ...Array.from(made.back.keys())
                .filter((vertex) => (made.back[vertex] === 1) === onBack)
                // Away from the outline, where this test's picture is still white.
                .filter((vertex) => Math.abs(mesh.positions[vertex * 3 + 2]) > 45)
                .map((vertex) => mesh.colors[vertex * 3 + 1]),
        );
    };

    test("puts the photo on the front and, for a thing without a face, on the back", () => {
        expect(brightest(false, false)).toBeGreaterThan(200);
        expect(brightest(false, true)).toBeGreaterThan(200);
    });

    test("does not put a face on the back of a head", () => {
        expect(brightest(true, false)).toBeGreaterThan(200);
        expect(brightest(true, true)).toBeLessThan(140);
    });
});
