import { describe, expect, test } from "bun:test";

import { buildObjectMesh } from "@/modules/image-to-3d/domain/assemble";
import type { PhotoCamera } from "@/modules/image-to-3d/domain/camera";
import { cutOut } from "@/modules/image-to-3d/domain/cut-out";
import { agreement } from "@/modules/image-to-3d/domain/depth-picture";
import type { PhotoMarks } from "@/modules/image-to-3d/domain/photo-fit";
import {
    finishModel,
    isStraightOn,
    prepareModel,
    type FinishedModel,
    type PreparedModel,
} from "@/modules/image-to-3d/domain/photo-model";
import { MESH_DETAILS, type PhotoPixels, type Vector3 } from "@/modules/image-to-3d/types";
import { readObjectPieces } from "@/modules/image-to-3d/validation/object-spec";

import { colourSeen, signedVolume, unmatchedEdges } from "./geometry";
import { BLUE, cutting, isIn, isInCircle, paint, RED, WHITE, YELLOW } from "./pictures";
import { part, spec } from "./specs";

/**
 * A photo of one side of an object, all the way to a model wearing it.
 *
 * What went wrong here was in plain sight and passed every other test: a bat with streaks
 * down both its edges, and a tank stood on its corner because its photo had to have one.
 */

const SIZE = 400;
const DARK: Vector3 = [40, 40, 44];

type Box = readonly [piece: number, left: number, top: number, right: number, bottom: number];

function prepare(
    height: number,
    parts: readonly object[],
    boxes: readonly Box[],
    photo: PhotoPixels,
    view = "square",
): PreparedModel {
    const read = readObjectPieces(
        JSON.stringify({
            name: "thing",
            kind: "built",
            view,
            height_cm: height,
            parts: parts.map((part) => ({ axis: "y", color: "#808080", ...part })),
        }),
    );

    if (!read.ok) {
        throw new Error("the answer was not read");
    }

    const marks: PhotoMarks = {
        lines: [],
        boxes: boxes.map(([piece, left, top, right, bottom]) => ({
            pieces: [piece],
            left: (left * 1000) / SIZE,
            top: (top * 1000) / SIZE,
            right: (right * 1000) / SIZE,
            bottom: (bottom * 1000) / SIZE,
        })),
    };

    return prepareModel({ object: read.object, marks, photo, outline: cutOut(photo) });
}

function finish(prepared: PreparedModel): FinishedModel {
    const model = finishModel(prepared, "medium");

    if (model === null) {
        throw new Error("nothing was made");
    }

    return model;
}

/** Looking from far off along one of the axes, at a point of the model in millimetres. */
function from(model: FinishedModel, axis: 0 | 1 | 2, sign: 1 | -1, at: Vector3): number[] {
    const eye = at.map((value, index) => (index === axis ? sign * 9000 : value));
    const toward = [0, 1, 2].map((index) => (index === axis ? -sign : 0));
    const seen = colourSeen(model, [eye[0], eye[1], eye[2]], [toward[0], toward[1], toward[2]]);

    if (seen === null) {
        throw new Error("looked past the model");
    }

    return seen;
}

function isLike(seen: readonly number[], colour: Vector3, within = 40): boolean {
    return seen.every((value, channel) => Math.abs(value - colour[channel]) <= within);
}

/** A sign 40 cm wide, 40 high and 20 deep: half red, half blue, a yellow badge in the middle. */
const isSign = (x: number, y: number) => isIn(x, y, [100, 100, 300, 300]);
const SIGN = finish(
    prepare(
        40,
        [{ name: "sign", shape: "box", size: [40, 40, 20], position: [0, 20, 0] }],
        [[0, 100, 100, 300, 300]],
        paint(SIZE, SIZE, (x, y) =>
            isInCircle(x, y, [200, 200, 40])
                ? YELLOW
                : isSign(x, y)
                  ? x < 200
                      ? RED
                      : BLUE
                  : WHITE,
        ),
    ),
);

describe("a thing seen from its front", () => {
    test("wears its photo there", () => {
        expect(isLike(from(SIGN, 2, 1, [0, 200, 0]), YELLOW)).toBe(true);
        expect(isLike(from(SIGN, 2, 1, [-150, 200, 0]), RED)).toBe(true);
        expect(isLike(from(SIGN, 2, 1, [150, 200, 0]), BLUE)).toBe(true);
    });

    test("has sides in the colour of the edge they start from", () => {
        for (const [sign, colour] of [
            [-1, RED],
            [1, BLUE],
        ] as const) {
            const along = [-80, -40, 0, 40, 80].map((z) => from(SIGN, 0, sign, [0, 200, z]));
            const down = [60, 130, 200, 270, 340].map((y) => from(SIGN, 0, sign, [0, y, 0]));

            expect([...along, ...down].every((seen) => isLike(seen, colour))).toBe(true);
        }
    });

    test("has no streaks down its sides for what is printed up to its edge", () => {
        const isStripe = (y: number) => Math.floor(y / 5) % 2 === 0;
        const bat = finish(
            prepare(
                40,
                [{ name: "sign", shape: "box", size: [40, 40, 20], position: [0, 20, 0] }],
                [[0, 100, 100, 300, 300]],
                paint(SIZE, SIZE, (x, y) =>
                    isSign(x, y) ? (isStripe(y) ? [235, 215, 190] : [60, 40, 30]) : WHITE,
                ),
            ),
        );
        /** How much the red of it varies down one side: 0 is all one colour. */
        const contrast = (axis: 0 | 2, at: (y: number) => Vector3) => {
            const reds = Array.from(
                { length: 40 },
                (_, step) => from(bat, axis, 1, at(100 + step * 5))[0],
            );

            return Math.max(...reds) - Math.min(...reds);
        };

        expect(contrast(2, (y) => [150, y, 0])).toBeGreaterThan(150);
        expect(contrast(0, (y) => [0, y, 20])).toBeLessThan(40);
    });

    test("does not have its badge on the back as well", () => {
        const back = from(SIGN, 2, -1, [0, 200, 0]);

        expect(isLike(back, YELLOW, 60)).toBe(false);
        // Nor any of the backdrop, which is what is behind it in the photo.
        expect(Math.min(...back)).toBeLessThan(150);
    });

    test("is closed, and opens the way the photo was taken", () => {
        expect(unmatchedEdges(SIGN.mesh)).toEqual([]);
        expect(signedVolume(SIGN.mesh)).toBeGreaterThan(0);
        expect(SIGN.view).toEqual({ yaw: 0, pitch: 0 });
    });
});

describe("a thing seen from its side", () => {
    /** 100 cm long and 40 wide, with a yellow lamp near its front and two dark wheels. */
    const isBody = (x: number, y: number) => isIn(x, y, [50, 150, 350, 210]);
    const isWheel = (x: number, y: number) =>
        isInCircle(x, y, [110, 222, 24]) || isInCircle(x, y, [290, 222, 24]);
    const prepared = prepare(
        32,
        [
            { name: "body", shape: "box", size: [40, 20, 100], position: [0, 22, 0] },
            {
                name: "front wheel",
                shape: "cylinder",
                axis: "x",
                size: [6, 16, 16],
                position: [0, 8, 30],
            },
            {
                name: "back wheel",
                shape: "cylinder",
                axis: "x",
                size: [6, 16, 16],
                position: [0, 8, -30],
            },
        ],
        [
            [0, 50, 150, 350, 210],
            [1, 86, 198, 134, 246],
            [2, 266, 198, 314, 246],
        ],
        paint(SIZE, SIZE, (x, y) =>
            isWheel(x, y)
                ? DARK
                : isIn(x, y, [60, 160, 90, 185])
                  ? YELLOW
                  : isBody(x, y)
                    ? RED
                    : WHITE,
        ),
    );
    const cart = finish(prepared);

    test("has its lamp at the same end on both sides", () => {
        for (const sign of [1, -1] as const) {
            expect(isLike(from(cart, 0, sign, [0, 250, 415]), YELLOW)).toBe(true);
            expect(isLike(from(cart, 0, sign, [0, 250, -415]), RED)).toBe(true);
        }
    });

    test("has wheels on both sides, and a body between them", () => {
        for (const sign of [1, -1] as const) {
            expect(isLike(from(cart, 0, sign, [0, 60, 300]), DARK)).toBe(true);
        }

        expect(isLike(from(cart, 2, 1, [0, 250, 0]), RED, 70)).toBe(true);
    });

    test("is closed at every smoothness", () => {
        for (const detail of MESH_DETAILS) {
            const made = finishModel(prepared, detail);

            expect(made === null ? ["nothing"] : unmatchedEdges(made.mesh)).toEqual([]);
        }
    });
});

describe("a photo said to be of a corner", () => {
    /** A lamp from straight in front, which has no corner to stand at. */
    const isShade = (x: number, y: number) =>
        y >= 60 && y < 180 && Math.abs(x + 0.5 - 200) < 50 + (y - 60) * 0.4;
    const LAMP = [
        { name: "shade", shape: "cone", size: [40, 24, 40], position: [0, 56, 0], taper: 0.5 },
        { name: "pole", shape: "cylinder", size: [3, 40, 3], position: [0, 24, 0] },
        { name: "foot plate", shape: "box", size: [26, 4, 26], position: [0, 2, 0] },
    ];
    const photo = paint(SIZE, SIZE, (x, y) =>
        isShade(x, y)
            ? YELLOW
            : isIn(x, y, [193, 180, 207, 340])
              ? DARK
              : isIn(x, y, [135, 340, 265, 360])
                ? BLUE
                : WHITE,
    );
    const boxes: readonly Box[] = [
        [0, 102, 60, 298, 180],
        [1, 193, 180, 207, 340],
        [2, 135, 340, 265, 360],
    ];

    test("is taken straight on when no corner explains it", () => {
        const prepared = prepare(60, LAMP, boxes, photo, "corner");
        const { spec: built, way } = prepared;

        expect(built.measured).toBe(true);
        expect(isStraightOn(prepared)).toBe(true);
        expect(typeof way === "string" ? way : [way.facing, way.camera.pitch]).toEqual([2, 0]);
    });

    test("is not when its parts would be nowhere near where they are", () => {
        // The pole up beside the shade, and the plate over it.
        const { spec: built } = prepare(
            60,
            LAMP,
            [
                [0, 102, 240, 298, 360],
                [1, 20, 60, 34, 220],
                [2, 260, 20, 390, 40],
            ],
            photo,
            "corner",
        );

        expect(built.measured ?? false).toBe(false);
    });
});

describe("agreement", () => {
    const camera: PhotoCamera = {
        yaw: 0,
        pitch: 0,
        nearness: 0,
        scale: 25,
        x: 500,
        y: 750,
        pivot: 0,
    };
    const block = buildObjectMesh(
        spec([part({ size: [20, 20, 10], position: [0, 10, 0] })]),
        "low",
    );
    const against = (left: number, top: number, right: number, bottom: number) => {
        const photo = cutting(SIZE, SIZE, (x, y) => isIn(x, y, [left, top, right, bottom]));

        return block === null ? NaN : agreement(block, camera, photo, photo.object);
    };

    test("is whole for a model that covers its photo, give or take a pixel", () => {
        expect(against(100, 100, 300, 300)).toBeGreaterThan(0.99);
        expect(against(103, 98, 303, 300)).toBeGreaterThan(0.99);
    });

    test("falls with what sticks out and with what is not covered", () => {
        expect(against(160, 100, 360, 300)).toBeLessThan(0.8);
        expect(against(100, 100, 300, 180)).toBeLessThan(0.75);
        expect(against(0, 0, 60, 60)).toBe(0);
    });
});
