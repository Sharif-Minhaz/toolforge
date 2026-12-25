import { describe, expect, test } from "bun:test";

import { VOLUME_REACH, type HeightGrid } from "@/modules/image-to-3d/domain/height-grid";
import { colorsAt, readVolume } from "@/modules/image-to-3d/domain/sculpt-volume";
import { inModelAxes, surfaceNet } from "@/modules/image-to-3d/domain/surface-net";

import { ball, volumeOf } from "./solids";

const SOLID = ball(0.5, [0.1, -0.05, 0.2]);
/** Redder to the right, greener going up and bluer toward the camera. */
const VOLUME = readVolume(
    volumeOf(SOLID, (x, y, z) => [128 + 100 * x, 128 + 100 * y, 128 + 100 * z]),
);

if (VOLUME === null) {
    throw new Error("the volume was not read");
}

describe("the sculptor's answer", () => {
    test("has the surface where it was before it was packed into bytes", () => {
        /** How far the worst vertex is from the ball itself, in cells. */
        const missBy = (grid: HeightGrid) => {
            const { positions } = surfaceNet(grid);
            let most = 0;

            for (let index = 0; index < positions.length; index += 3) {
                const [x, y, z] = positions.subarray(index, index + 3);

                most = Math.max(most, Math.abs(SOLID(x, y, z)));
            }

            return (most / (2 * VOLUME_REACH)) * (grid.side - 1);
        };

        expect(missBy(VOLUME.medium)).toBeLessThan(0.15);
        expect(missBy(VOLUME.fine)).toBeLessThan(0.15);
    });

    test("has the colour of any place on the surface, in the model's axes", () => {
        // The ball's right side, given as the model counts: toward the camera, right, up.
        const [red, green, blue] = colorsAt(VOLUME, Float32Array.of(0.2, 0.6, -0.05));

        expect(Math.abs(red - (128 + 60))).toBeLessThanOrEqual(3);
        expect(Math.abs(green - (128 - 5))).toBeLessThanOrEqual(3);
        expect(Math.abs(blue - (128 + 20))).toBeLessThanOrEqual(3);
    });

    test("is one colour all over when the object is, though it pales with depth", () => {
        // Red inside and pale outside, as the teapot was.
        const volume = readVolume(
            volumeOf(SOLID, (x, y, z) => (SOLID(x, y, z) > 0 ? [200, 40, 30] : [230, 200, 200])),
        );

        if (volume === null) {
            throw new Error("the volume was not read");
        }

        const colors = colorsAt(volume, inModelAxes(surfaceNet(volume.medium).positions));
        const greens = colors.filter((_, index) => index % 3 === 1);
        const [least, most] = [
            greens.reduce((a, b) => Math.min(a, b)),
            greens.reduce((a, b) => Math.max(a, b)),
        ];

        // Of the 160 between the two. Rings were most of it.
        expect(most - least).toBeLessThan(25);
        expect(most).toBeLessThan(80);
    });

    test("has grey where the sculptor said nothing", () => {
        expect([...colorsAt(VOLUME, Float32Array.of(-2, -2, -2))]).toEqual([128, 128, 128]);
    });

    test("is no answer at any other length", () => {
        expect(readVolume(new Uint8Array(1_000))).toBeNull();
    });
});
