import { describe, expect, test } from "bun:test";

import type { ObjectPieces } from "@/modules/image-to-3d/domain/bars";
import { NO_MARKS, type PhotoMarks } from "@/modules/image-to-3d/domain/photo-fit";
import { standSquare, type SquareView } from "@/modules/image-to-3d/domain/square-view";
import type { ObjectPart, Vector3 } from "@/modules/image-to-3d/types";
import { readObjectPieces } from "@/modules/image-to-3d/validation/object-spec";

import { cutting, isIn, isInCircle } from "./pictures";

/** Every picture here is 400 pixels square, and boxes are given in its pixels. */
const SIZE = 400;

type Rule = (x: number, y: number) => boolean;
type Box = readonly [
    piece: number | readonly number[],
    left: number,
    top: number,
    right: number,
    bottom: number,
];

function described(size: number | Vector3, parts: readonly object[]): ObjectPieces {
    const read = readObjectPieces(
        JSON.stringify({
            name: "thing",
            kind: "built",
            view: "square",
            ...(typeof size === "number" ? { height_cm: size } : { size_cm: size }),
            parts: parts.map((part) => ({ axis: "y", color: "#808080", ...part })),
        }),
    );

    if (!read.ok) {
        throw new Error("the answer was not read");
    }

    return read.object;
}

function marks(boxes: readonly Box[]): PhotoMarks {
    const share = 1000 / SIZE;

    return {
        lines: [],
        boxes: boxes.map(([piece, left, top, right, bottom]) => ({
            pieces: typeof piece === "number" ? [piece] : piece,
            left: left * share,
            top: top * share,
            right: right * share,
            bottom: bottom * share,
        })),
    };
}

function look(object: ObjectPieces, boxes: readonly Box[], isObject: Rule | null): SquareView {
    const view = standSquare(
        object,
        marks(boxes),
        { width: SIZE, height: SIZE },
        isObject === null ? null : cutting(SIZE, SIZE, isObject).object,
    );

    if (view === null) {
        throw new Error("nothing was seen");
    }

    return view;
}

const named = ({ spec }: SquareView, name: string): ObjectPart[] =>
    spec.parts.filter((part) => part.name.startsWith(name));

function expectNear(found: readonly number[], wanted: Vector3, within = 0.6) {
    found.forEach((value, axis) => {
        expect(Math.abs(value - wanted[axis])).toBeLessThan(within);
    });
}

/** A cart 100 cm long, 40 wide and 32 high, drawn from its side at 3 pixels to a centimetre. */
const CART_PARTS = [
    { name: "body", shape: "box", size: [40, 20, 100], position: [0, 22, 0] },
    // On the centre line and inside the body, which is where the model puts them.
    { name: "front wheel", shape: "cylinder", axis: "x", size: [6, 16, 16], position: [0, 8, 30] },
    { name: "back wheel", shape: "cylinder", axis: "x", size: [6, 16, 16], position: [0, 8, -30] },
];
const CART = described(32, CART_PARTS);
const isCart: Rule = (x, y) =>
    isIn(x, y, [50, 150, 350, 210]) ||
    isInCircle(x, y, [110, 222, 24]) ||
    isInCircle(x, y, [290, 222, 24]);
const CART_BOXES: readonly Box[] = [
    [0, 50, 150, 350, 210],
    [1, 86, 198, 134, 246],
    [2, 266, 198, 314, 246],
];

describe("which side of it the photo shows", () => {
    test("is the one its parts would look like that from", () => {
        const { camera, facing, isTwoSided } = look(CART, CART_BOXES, isCart);

        expect(facing).toBe(0);
        expect(camera.pitch).toBe(0);
        // The front wheel is at the left, and the front is toward +z.
        expect(camera.yaw).toBeCloseTo(Math.PI / 2, 6);
        expect(isTwoSided).toBe(true);
    });

    test("turns round with the picture", () => {
        const [body, [, ...left], [, ...right]] = CART_BOXES;
        const { camera } = look(CART, [body, [1, ...right], [2, ...left]], isCart);

        expect(camera.yaw).toBeCloseTo(-Math.PI / 2, 6);
    });

    test("goes by where things are when their sizes say the opposite", () => {
        // A helicopter as the model wrote it, drawn from its side. Its windows are as wide
        // as the photo has them and across the wrong axis, and only from the front is that
        // so; but from the front its whole tail is behind it, and in the photo it is not.
        const helicopter = described(60, [
            { name: "fuselage", shape: "rounded_box", size: [80, 50, 100], position: [0, 30, 0] },
            {
                name: "tail boom",
                shape: "bar",
                section: "square",
                from: [0, 35, -40],
                to: [0, 40, -90],
                width: 15,
                thickness: 15,
                taper: 1,
            },
            { name: "tail rotor", shape: "torus", size: [25, 25, 3], position: [0, 40, -95] },
            {
                name: "rotor blade",
                shape: "bar",
                section: "square",
                from: [0, 55, 0],
                to: [0, 55, 0],
                width: 140,
                thickness: 3,
                taper: 1,
            },
            { name: "front window", shape: "box", size: [50, 25, 10], position: [0, 35, 40] },
            { name: "side window", shape: "box", size: [25, 20, 5], position: [0, 35, 10] },
        ]);
        const { facing, camera } = look(
            helicopter,
            [
                [0, 100, 140, 354, 250],
                [1, 271, 170, 354, 215],
                [2, 338, 140, 388, 189],
                [3, 52, 114, 338, 121],
                [4, 105, 154, 166, 197],
                [5, 171, 158, 219, 195],
            ],
            null,
        );

        expect(facing).toBe(0);
        expect(camera.yaw).toBeCloseTo(Math.PI / 2, 6);
    });

    test("can be the top", () => {
        const plane = described(6, [
            {
                name: "fuselage",
                shape: "cylinder",
                axis: "z",
                size: [6, 6, 60],
                position: [0, 3, 0],
            },
            { name: "wings", shape: "box", size: [60, 1, 12], position: [0, 3, 6] },
        ]);
        const { camera, facing } = look(
            plane,
            [
                [0, 185, 50, 215, 350],
                [1, 50, 140, 350, 200],
            ],
            (x, y) => isIn(x, y, [185, 50, 215, 350]) || isIn(x, y, [50, 140, 350, 200]),
        );

        expect(facing).toBe(1);
        expect(camera.pitch).toBeCloseTo(Math.PI / 2, 6);
    });

    test("is nobody's to say when nothing was marked", () => {
        expect(standSquare(CART, NO_MARKS, { width: SIZE, height: SIZE }, null)).toBeNull();
    });
});

describe("where its parts are", () => {
    test("is where the photo has them, at the size the object was said to be", () => {
        const view = look(CART, CART_BOXES, isCart);
        const [body] = named(view, "body");

        expect(view.spec.heightCm).toBe(32);
        expect(view.spec.measured).toBe(true);
        expectNear(body.position, [0, 22, 0]);
        expectNear(body.size, [40, 20, 100], 1.5);
    });

    test("puts wheels at both sides of the body they were described inside", () => {
        const view = look(CART, CART_BOXES, isCart);

        for (const [name, z] of [
            ["front wheel", 30],
            ["back wheel", -30],
        ] as const) {
            const [wheel, ...more] = named(view, name);

            expect(more).toEqual([]);
            expect(wheel.mirror).toBe(true);
            expect(wheel.axis).toBe("x");
            expectNear([Math.abs(wheel.position[0]), ...wheel.position.slice(1)], [20, 8, z]);
        }
    });

    test("cuts a part along its own outline, and builds a wheel round", () => {
        const view = look(CART, CART_BOXES, isCart);

        expect(named(view, "body")[0].outline?.faces).toHaveLength(1);
        expect(named(view, "front wheel")[0].outline).toBeUndefined();
        expect(named(view, "front wheel")[0].shape).toBe("cylinder");
    });

    test("goes by the boxes alone when the object could not be cut out", () => {
        const view = look(CART, CART_BOXES, null);
        const [body] = named(view, "body");

        expect(view.object).toBeNull();
        expect(view.spec.parts).toHaveLength(3);
        expect(body.outline).toBeUndefined();
        expectNear(body.size, [40, 20, 100]);
    });

    test("leaves out what is only painted on", () => {
        const cart = described(32, [
            { name: "body", shape: "box", size: [40, 20, 100], position: [0, 22, 0] },
            { name: "door", shape: "box", size: [1, 14, 10], position: [0, 22, 0] },
            {
                name: "keyhole",
                shape: "cylinder",
                axis: "x",
                size: [2, 2, 2],
                position: [0, 22, 3],
            },
        ]);
        const view = look(
            cart,
            [
                [0, 50, 150, 350, 210],
                [1, 185, 159, 215, 201],
                [2, 188, 177, 194, 183],
            ],
            (x, y) => isIn(x, y, [50, 150, 350, 210]),
        );

        expect(view.spec.parts.map(({ name }) => name)).toEqual(["body"]);
    });

    test("calls the two halves of a pair by one name", () => {
        const plane = described(6, [
            { name: "body", shape: "box", size: [8, 6, 60], position: [0, 3, 0] },
            {
                name: "left wing",
                shape: "box",
                size: [26, 1, 12],
                position: [17, 3, 6],
                mirror: true,
            },
        ]);
        const view = look(
            plane,
            [
                [0, 180, 50, 220, 350],
                [1, 50, 140, 180, 200],
                [1, 220, 140, 350, 200],
            ],
            (x, y) => isIn(x, y, [180, 50, 220, 350]) || isIn(x, y, [50, 140, 350, 200]),
        );

        expect(view.spec.parts.map(({ name }) => name)).toEqual(["body", "wing 1", "wing 2"]);
    });
});

describe("what a flat picture says about depth", () => {
    /** A clock 40 cm across, seen from the front at 6 pixels to a centimetre. */
    const isDial: Rule = (x, y) => isInCircle(x, y, [200, 200, 120]);
    const DIAL_BOX: Box = [0, 80, 80, 320, 320];

    test("a rod said to stand out of a dial, and seen along it, lies on the dial", () => {
        const clock = described(40, [
            {
                name: "dial",
                shape: "cylinder",
                axis: "z",
                size: [40, 40, 6],
                position: [0, 20, 0],
            },
            {
                name: "hand",
                shape: "cylinder",
                axis: "z",
                size: [1.5, 1.5, 14],
                position: [0, 27, 10],
            },
        ]);
        const [hand] = named(look(clock, [DIAL_BOX, [1, 195, 110, 204, 194]], isDial), "hand");

        expect(hand.size[2]).toBeLessThan(3);
        expect(hand.size[1]).toBeGreaterThan(12);
        expect(hand.position[2]).toBeLessThan(5);
    });

    test("a case that is only a circle one way round is seen that way round", () => {
        const [body] = named(
            look(
                described(40, [
                    { name: "case", shape: "cylinder", size: [40, 40, 18], position: [0, 20, 0] },
                ]),
                [DIAL_BOX],
                isDial,
            ),
            "case",
        );

        expect(body.axis).toBe("z");
        expectNear(body.size, [40, 40, 18], 1.5);
    });

    test("two feet in a line under something deep are four", () => {
        const box = described(35, [
            { name: "case", shape: "box", size: [40, 30, 30], position: [0, 20, 0] },
            { name: "foot", shape: "box", size: [5, 5, 5], position: [15, 2.5, 0], mirror: true },
        ]);
        const feet = named(
            look(
                box,
                [
                    [0, 80, 100, 320, 280],
                    [1, 95, 280, 125, 310],
                    [1, 275, 280, 305, 310],
                ],
                (x, y) =>
                    isIn(x, y, [80, 100, 320, 280]) ||
                    isIn(x, y, [95, 280, 125, 310]) ||
                    isIn(x, y, [275, 280, 305, 310]),
            ),
            "foot",
        );
        const depths = feet
            .map(({ position }) => Math.round(position[2]))
            .toSorted((a, b) => a - b);

        expect(feet).toHaveLength(4);
        expect(depths[0]).toBe(-depths[3]);
        expect(depths[3]).toBeGreaterThan(8);
        expect(depths[3]).toBeLessThan(15);
    });

    test("what is joined in the picture is joined", () => {
        const sign = described(60, [
            { name: "post", shape: "box", size: [4, 40, 4], position: [0, 20, 0] },
            { name: "board", shape: "box", size: [30, 20, 2], position: [0, 50, 8] },
        ]);
        const view = look(
            sign,
            [
                [0, 190, 160, 210, 360],
                [1, 125, 60, 275, 160],
            ],
            (x, y) => isIn(x, y, [190, 160, 210, 360]) || isIn(x, y, [125, 60, 275, 160]),
        );
        const [[post], [board]] = [named(view, "post"), named(view, "board")];

        expect(Math.abs(board.position[2] - post.position[2])).toBeLessThan(
            (board.size[2] + post.size[2]) / 2,
        );
    });

    test("a mast on a cabin is not as deep as the cabin", () => {
        const cabin = described(40, [
            { name: "cabin", shape: "box", size: [50, 40, 50], position: [0, 20, 0] },
        ]);
        const view = look(
            cabin,
            [[0, 75, 100, 325, 300]],
            (x, y) => isIn(x, y, [75, 140, 325, 300]) || isIn(x, y, [194, 100, 206, 140]),
        );
        const [mast] = named(view, "thing");

        expect(view.spec.parts).toHaveLength(2);
        expect(mast.size[2]).toBeLessThan(5);
        expect(mast.size[1]).toBeGreaterThan(6);
    });
});

describe("how deep the whole of it was said to be", () => {
    /** Of the body, because the wheels go on the outside of it afterwards. */
    const depthOf = (size: number | Vector3) => {
        const [body] = named(look(described(size, CART_PARTS), CART_BOXES, isCart), "body");

        return body.size[0];
    };

    test("is as deep as its parts may be", () => {
        expect(Math.abs(depthOf(32) - 40)).toBeLessThan(1);
        expect(Math.abs(depthOf([20, 32, 100]) - 20)).toBeLessThan(1);
    });

    test("is found when it was put on the other axis than the parts were", () => {
        expect(depthOf([100, 32, 20])).toBeCloseTo(depthOf([20, 32, 100]), 6);
    });

    test("is measured against its length in the photo, not in remembered centimetres", () => {
        // Said to be half as long as its height in the photo makes it, so that everything
        // said about its length and depth is doubled.
        expect(Math.abs(depthOf([15, 32, 50]) - 30)).toBeLessThan(1);
    });

    test("does not make it deeper, nor touch what is near enough", () => {
        expect(depthOf([90, 32, 100])).toBeCloseTo(depthOf(32), 6);
        expect(depthOf([38, 32, 100])).toBeCloseTo(depthOf(32), 6);
    });

    test("cannot make a sheet of paper of it", () => {
        expect(depthOf([1, 32, 100])).toBeGreaterThan(10);
    });

    test("leaves a wheel round, and brings it in with the body", () => {
        const wheels = (size: number | Vector3) =>
            named(look(described(size, CART_PARTS), CART_BOXES, isCart), "front wheel");
        const [before, after] = [wheels(32), wheels([20, 32, 100])];

        expect(after).toHaveLength(before.length);
        after.forEach(({ size, position }, index) => {
            expect(Math.abs(size[1] - size[2])).toBeLessThan(0.6);
            expect(size[1]).toBeCloseTo(before[index].size[1], 6);
            expect(Math.abs(position[0])).toBeLessThan(Math.abs(before[index].position[0]));
        });
    });
});

describe("what was marked and is not there, and what is there and was not marked", () => {
    const WHEEL = described(40, [
        { name: "wheel", shape: "cylinder", axis: "z", size: [40, 40, 3], position: [0, 20, 0] },
        {
            name: "spoke",
            shape: "bar",
            section: "round",
            from: [0, 20, 6],
            to: [18, 38, 6],
            width: 0.5,
            thickness: 0.5,
            taper: 1,
        },
    ]);

    test("a spoke whose box holds only bits of its wheel is the wheel's", () => {
        const { spec } = look(
            WHEEL,
            [
                [0, 80, 80, 320, 320],
                [1, 200, 90, 310, 200],
            ],
            // A rim, a hub, and two spokes that run up and across and not corner to corner.
            (x, y) =>
                (isInCircle(x, y, [200, 200, 120]) && !isInCircle(x, y, [200, 200, 100])) ||
                isInCircle(x, y, [200, 200, 12]) ||
                (isInCircle(x, y, [200, 200, 110]) &&
                    (Math.abs(x - 200) < 3 || Math.abs(y - 200) < 3)),
        );

        expect(spec.parts.map(({ name }) => name)).toEqual(["wheel"]);
    });

    test("a pale patch in a dial is not a hole in it", () => {
        const isPatch: Rule = (x, y) => isIn(x, y, [230, 230, 260, 250]);
        const [dial] = [
            described(40, [
                {
                    name: "dial",
                    shape: "cylinder",
                    axis: "z",
                    size: [40, 40, 6],
                    position: [0, 20, 0],
                },
            ]),
        ];
        const { object } = look(
            dial,
            [[0, 80, 80, 320, 320]],
            (x, y) => isInCircle(x, y, [200, 200, 120]) && !isPatch(x, y),
        );

        expect(object?.[240 * SIZE + 245]).toBe(1);
        expect(object?.[20 * SIZE + 20]).toBe(0);
    });
});

describe("a row of the same thing", () => {
    /** Five wheels in their tracks, under a hull 180 cm long. */
    const WHEELS = [90, 145, 200, 255, 310];
    const tank: Rule = (x, y) => isIn(x, y, [60, 150, 340, 300]);
    const HULL = {
        name: "hull",
        shape: "box",
        size: [120, 50, 180],
        position: [0, 65, 0],
    };
    const wheel = { axis: "x", size: [15, 35, 35] };
    const row = { ...wheel, name: "wheel row", shape: "row", of: "cylinder", count: 5 };

    /**
     * Every wheel asked about at once, as `locateItems` does. The boxes are as unsteady as the
     * model's: the end ones drawn low and the middle one large.
     */
    function seen(parts: readonly object[]): SquareView {
        const object = described(90, [HULL, ...parts]);
        const wheels = [...object.pieces.keys()].slice(1);

        return look(
            object,
            [
                [0, 60, 150, 340, 232],
                ...WHEELS.map((x): Box => {
                    const y = x === 90 || x === 310 ? 277 : 271;
                    const half = x === 200 ? 31 : 28;

                    return [wheels, x - half, y - half, x + half, y + half];
                }),
            ],
            tank,
        );
    }

    const SAID: readonly (readonly [string, readonly object[]])[] = [
        ["along it", [{ ...row, first: [52, 18, 70], last: [52, 18, -70], mirror: true }]],
        [
            "along it, and counted as seven",
            [{ ...row, count: 7, first: [52, 18, 88], last: [52, 18, -88], mirror: true }],
        ],
        [
            "across it, and counted as eleven",
            [{ ...row, count: 11, first: [-66, 18, 70], last: [66, 18, 70], mirror: true }],
        ],
        ["across it", [{ ...row, first: [-66, 18, 70], last: [66, 18, 70], mirror: true }]],
        [
            "along it, after a pair at the front of it",
            [
                {
                    ...wheel,
                    name: "wheels",
                    shape: "cylinder",
                    position: [52, 18, 70],
                    mirror: true,
                },
                { ...row, first: [52, 18, 70], last: [52, 18, -70], mirror: true },
            ],
        ],
    ];

    for (const [way, parts] of SAID) {
        test(`is one wheel for each that shows, in line, when said to run ${way}`, () => {
            const view = seen(parts);
            const wheels = named(view, "wheel");
            const [first] = wheels;
            const along = wheels.map(({ position }) => position[2]).toSorted((a, b) => a - b);

            expect(wheels).toHaveLength(WHEELS.length);

            wheels.forEach(({ position, size, mirror }) => {
                expect(mirror).toBe(true);
                expect(position[0]).toBeCloseTo(first.position[0], 6);
                expect(position[1]).toBeCloseTo(first.position[1], 6);
                expect(size).toEqual(first.size);
            });
            // 90 cm from the top of the hull to the foot of the lowest wheel.
            const perCentimetre = (305 - 150) / 90;

            // To half a pixel, which is what a circle's edge is good for.
            along.slice(1).forEach((z, index) => {
                expect(Math.abs(z - along[index] - 55 / perCentimetre)).toBeLessThan(0.3);
            });
            // Level with the three that were boxed where they are.
            expect(first.position[1]).toBeCloseTo((305 - 271) / perCentimetre, 3);
        });
    }

    /** How many lamps there are on a board, asked about at once and marked in four places. */
    function lit(bulbs: readonly Vector3[]): number {
        const object = described(60, [
            { name: "board", shape: "box", size: [120, 60, 4], position: [0, 30, 0] },
            ...bulbs.map((position, index) => ({
                name: `bulb ${index + 1}`,
                shape: "sphere",
                size: [9, 9, 9],
                position,
            })),
        ]);
        // Fewer than there are bulbs, as a left and a right one are read as one mirrored.
        const lamps = [...object.pieces.keys()].slice(1);
        const view = look(
            object,
            [
                [0, 50, 100, 350, 250],
                ...[90, 160, 230, 300].map((x): Box => [lamps, x - 12, 163, x + 12, 187]),
            ],
            null,
        );

        return named(view, "bulb").length;
    }

    test("has one in each box when it was said to run toward the camera", () => {
        expect(lit([4, 14, 24].map((z): Vector3 => [-45, 30, z]))).toBe(4);
    });

    test("has one in each box when more were counted than are there", () => {
        expect(lit([-45, -30, -15, 0, 15, 30, 45].map((x): Vector3 => [x, 30, 6]))).toBe(4);
    });

    test("of dials side by side is on its panel, and not on each other", () => {
        const view = look(
            described(60, [
                { name: "panel", shape: "box", size: [120, 60, 10], position: [0, 30, 0] },
                // Each on the face of it, and so as far out as its neighbour.
                ...[-20, 0, 20].map((x, index) => ({
                    name: `dial ${index + 1}`,
                    shape: "cylinder",
                    axis: "z",
                    size: [20, 20, 4],
                    position: [x, 30, 5],
                })),
            ]),
            [
                [0, 50, 100, 350, 250],
                [1, 124, 149, 176, 201],
                [2, 174, 149, 226, 201],
                [3, 224, 149, 276, 201],
            ],
            (x, y) => isIn(x, y, [50, 100, 350, 250]),
        );
        const depths = named(view, "dial").map(({ position }) => position[2]);

        expect(depths).toHaveLength(3);
        depths.forEach((depth) => expect(depth).toBeCloseTo(5, 1));
    });
});
