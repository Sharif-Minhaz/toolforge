import { describe, expect, test } from "bun:test";

import {
    drawNet,
    FIT_SIDE,
    fitSculptCamera,
    intoFrame,
    overlap,
    uprightTilt,
} from "@/modules/image-to-3d/domain/sculpt-camera";
import {
    FRAME_PIXELS,
    frameObject,
    framePhoto,
    seenInFrame,
} from "@/modules/image-to-3d/domain/sculpt-frame";
import {
    finishSculpture,
    sculpt,
    sculptRequest,
    sculptSubject,
} from "@/modules/image-to-3d/domain/sculpture";
import { surfaceNet } from "@/modules/image-to-3d/domain/surface-net";
import type { SculptCamera, Sculpture, Vector3 } from "@/modules/image-to-3d/types";

import { colourSeen, signedVolume, unmatchedEdges } from "./geometry";
import { cutting, isIn, paint, RED, WHITE } from "./pictures";
import { ball, block, both, gridOf, leaning, reachOf, volumeOf } from "./solids";

/** A body with a mast at its right, so that nothing about it is the same both ways. */
const BOAT = both(block([1, 0.4, 0.5], [0, -0.2, 0]), block([0.16, 0.6, 0.16], [0.3, 0.2, 0]));

/** What a camera sees of a net, as a square of bits. */
function viewOf(net: Parameters<typeof drawNet>[0], camera: SculptCamera): Uint8Array {
    const seen = new Uint8Array(FIT_SIDE * FIT_SIDE);

    drawNet(net, camera, FIT_SIDE, (place) => {
        seen[place] = 1;
    });

    return seen;
}

describe("the photo made ready for the model", () => {
    const isObject = (x: number, y: number) => isIn(x, y, [100, 50, 300, 150]);
    const { object } = cutting(400, 200, isObject);
    const photo = paint(400, 200, (x, y) => (isObject(x, y) ? RED : WHITE));

    test("has the object across 0.85 of a square, in the middle", () => {
        const frame = frameObject(object, photo);

        expect(frame?.side).toBeCloseTo(200 / 0.85, 6);
        expect((frame?.left ?? 0) + (frame?.side ?? 0) / 2).toBeCloseTo(200, 6);
        expect((frame?.top ?? 0) + (frame?.side ?? 0) / 2).toBeCloseTo(100, 6);
    });

    test("is that object on grey", () => {
        const frame = frameObject(object, photo);

        if (frame === null) {
            throw new Error("nothing was framed");
        }

        const { width, height, data } = framePhoto(photo, object, frame);
        const at = (x: number, y: number) => {
            const from = (y * FRAME_PIXELS + x) * 4;

            return [...data.subarray(from, from + 4)];
        };

        expect([width, height]).toEqual([FRAME_PIXELS, FRAME_PIXELS]);
        expect(at(256, 256)).toEqual([...RED, 255]);
        expect(at(256, 60)).toEqual([128, 128, 128, 255]);
        // The frame is taller than the photo, and there is only grey past its edge.
        expect(at(2, 2)).toEqual([128, 128, 128, 255]);

        const seen = seenInFrame(object, photo, frame, 10);

        expect(seen.reduce((sum, bit) => sum + bit, 0)).toBe(8 * 4);
    });

    test("is nothing without an object", () => {
        expect(frameObject(new Uint8Array(80_000), photo)).toBeNull();
        expect(sculptSubject(photo, null)).toBeNull();
    });
});

describe("where the photo was taken from", () => {
    test("is found from the outline alone", () => {
        const net = surfaceNet(gridOf(BOAT, 33));
        const taken: SculptCamera = { distance: 1.5, zoom: 1.9, right: 0.05, up: -0.04 };
        const seen = viewOf(net, taken);
        const found = fitSculptCamera(net, seen);

        expect(overlap(net, seen, found)).toBeGreaterThan(0.97);
        // The mast's top, which is what a wrong scale or a wrong shift moves most.
        intoFrame(found, 0.3, 0.5, 0).forEach((share, axis) => {
            if (axis < 2) {
                expect(Math.abs(share - intoFrame(taken, 0.3, 0.5, 0)[axis])).toBeLessThan(0.02);
            }
        });
    });

    test("is above something that leans back, by as much as it leans", () => {
        const tiltOf = (degrees: number) => {
            const crate = leaning(block([0.7, 0.5, 0.4]), degrees);
            const net = surfaceNet(gridOf(crate, 49));

            return (uprightTilt(net) * 180) / Math.PI;
        };

        expect(tiltOf(0)).toBe(0);
        expect(Math.abs(tiltOf(25) - 25)).toBeLessThanOrEqual(2);
    });

    test("is level when no way of standing is better than another", () => {
        expect(uprightTilt(surfaceNet(gridOf(ball(0.5), 33)))).toBe(0);
    });
});

/** A crate photographed from straight ahead: red, with a white badge, on a white floor. */
const SIZE = 300;
const isCrate = (x: number, y: number) => isIn(x, y, [60, 100, 240, 220]);
const isBadge = (x: number, y: number) => isIn(x, y, [143, 152, 157, 164]);
const PHOTO = paint(SIZE, SIZE, (x, y) => (isCrate(x, y) && !isBadge(x, y) ? RED : WHITE));
const OUTLINE = cutting(SIZE, SIZE, (x, y) => isCrate(x, y) && !isBadge(x, y)).object;
/** The model thinks it is a pale green all over, and paler behind. */
const PALE: Vector3 = [153, 191, 153];

function sculptCrate() {
    const subject = sculptSubject(PHOTO, OUTLINE);

    if (subject === null) {
        throw new Error("the crate was not cut out");
    }

    // As wide as 0.85 of what the camera the model assumes would see.
    const solid = block([1.05, 0.7, 0.6]);
    const sculpture = sculpt(
        volumeOf(solid, () => PALE),
        sculptRequest(subject).seen,
    );

    if (sculpture === null) {
        throw new Error("nothing was sculpted");
    }

    return { subject, sculpture };
}

const CRATE = sculptCrate();
const finish = (sculpture: Sculpture, detail: "low" | "medium" = "low") =>
    finishSculpture(sculpture, CRATE.subject, { detail, name: "crate", heightMm: 350 });

describe("a sculpted model", () => {
    const model = finish(CRATE.sculpture);

    test("is one closed solid, the right way out", () => {
        expect(unmatchedEdges(model.mesh)).toEqual([]);
        expect(signedVolume(model.mesh)).toBeGreaterThan(0);
        expect(model.mesh.groups).toHaveLength(1);
        expect(model.mesh.groups[0]).toMatchObject({ name: "crate", shape: "sculpted" });
        expect(model.mesh.groups[0].indexCount).toBe(model.mesh.indices.length);
    });

    test("stands on the floor, as high as it was said to be", () => {
        const heights = model.mesh.positions.filter((_, index) => index % 3 === 1);

        expect(heights.reduce((a, b) => Math.min(a, b))).toBeCloseTo(0, 3);
        expect(heights.reduce((a, b) => Math.max(a, b))).toBeCloseTo(350, 1);
        expect(reachOf(model.mesh.positions)[0] / 350).toBeCloseTo(1.05 / 0.7, 1);
    });

    test("wears the photo in front, white print and all", () => {
        const seen = colourSeen(model, [0, 90, 5_000], [0, 0, -1]) ?? [];

        expect(Math.hypot(...seen.map((value, channel) => value - RED[channel]))).toBeLessThan(12);

        // The badge is as white as the floor, and still on the crate.
        const badge = colourSeen(model, [0, 178, 5_000], [0, 0, -1]) ?? [];

        expect(Math.min(...badge)).toBeGreaterThan(200);
    });

    test("wears the model's colour behind, as light as the photo is in front", () => {
        const behind = colourSeen(model, [0, 175, -5_000], [0, 0, 1]) ?? [];
        const lightness = behind[0] * 0.299 + behind[1] * 0.587 + behind[2] * 0.114;

        // Green, which the photo is nowhere, and no longer pale.
        expect(behind[1]).toBeGreaterThan(behind[0]);
        expect(
            Math.abs(lightness - (RED[0] * 0.299 + RED[1] * 0.587 + RED[2] * 0.114)),
        ).toBeLessThan(20);
    });

    test("has every corner of every face inside its picture", () => {
        expect(model.mesh.uvs?.length).toBe((model.mesh.positions.length / 3) * 2);
        expect(model.mesh.uvs?.every((share) => share >= 0 && share <= 1)).toBe(true);
    });

    test("has more to it when it is to be smoother", () => {
        expect(finish(CRATE.sculpture, "medium").stats.triangles).toBeGreaterThan(
            model.stats.triangles * 2,
        );
    });

    test("is stood up when the photo looked down on it, and shown from where it was taken", () => {
        const tilt = (20 * Math.PI) / 180;
        const tipped = finish({ ...CRATE.sculpture, tilt });

        expect(tipped.view).toEqual({ yaw: 0, pitch: tilt });
        expect(unmatchedEdges(tipped.mesh)).toEqual([]);
        // A crate 0.7 high and 0.6 deep, tipped by twenty degrees.
        expect(reachOf(tipped.mesh.positions)[2] / 350).toBeCloseTo(
            (0.6 * Math.cos(tilt) + 0.7 * Math.sin(tilt)) /
                (0.7 * Math.cos(tilt) + 0.6 * Math.sin(tilt)),
            1,
        );
    });

    test("is nothing when the sculptor's answer is", () => {
        const { seen } = sculptRequest(CRATE.subject);

        expect(
            sculpt(
                volumeOf(() => -1),
                seen,
            ),
        ).toBeNull();
        expect(sculpt(new Uint8Array(100), seen)).toBeNull();
    });
});
