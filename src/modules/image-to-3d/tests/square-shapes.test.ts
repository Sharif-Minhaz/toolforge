import { describe, expect, test } from "bun:test";

import {
    centreOf,
    fitCircle,
    frameOf,
    mastsOn,
    measureTurned,
    ovalStamp,
    rectStamp,
    rodIn,
    shareOut,
    sizeOf,
    thickest,
    thickness,
    type Claim,
    type Cutting,
    type Rect,
} from "@/modules/image-to-3d/domain/square-shapes";

import { cutting, isIn, isInCircle } from "./pictures";

const box = (left: number, top: number, right: number, bottom: number): Rect => ({
    left,
    top,
    right,
    bottom,
});

describe("fitCircle", () => {
    const WHEEL = [100, 90, 40];
    const drawn = box(63, 56, 145, 130);

    function expectWheel(found: Rect) {
        const [x, y] = centreOf(found);

        expect(Math.abs(x - WHEEL[0])).toBeLessThan(0.7);
        expect(Math.abs(y - WHEEL[1])).toBeLessThan(0.7);
        expect(Math.abs(sizeOf(found)[0] / 2 - WHEEL[2])).toBeLessThan(0.7);
    }

    test("puts a badly drawn box on the wheel that is there", () => {
        expectWheel(
            fitCircle(
                cutting(200, 200, (x, y) => isInCircle(x, y, WHEEL)),
                drawn,
            ),
        );
    });

    test("goes by the arc below the body when the body hides the rest", () => {
        const car = cutting(
            200,
            200,
            (x, y) => isInCircle(x, y, WHEEL) || isIn(x, y, [10, 20, 190, 88]),
        );

        expectWheel(fitCircle(car, drawn));
    });

    test("is not pulled off a wheel by the ground under it and the track beside it", () => {
        const tank = cutting(
            200,
            200,
            (x, y) =>
                isInCircle(x, y, WHEEL) ||
                isIn(x, y, [10, 20, 190, 80]) ||
                isIn(x, y, [10, 129, 190, 134]) ||
                // Down from the front of the body to the foot of the wheel.
                (x < 100 && y >= 60 && Math.abs(y - (78 + (x - 20) * 0.62)) < 4),
        );

        expectWheel(fitCircle(tank, box(61, 52, 141, 132)));
    });

    test("leaves a box alone where there is no circle", () => {
        const wall = cutting(200, 200, (x, y) => isIn(x, y, [10, 10, 190, 190]));

        expect(fitCircle(wall, drawn)).toEqual(drawn);
    });
});

describe("measureTurned", () => {
    test("reads a lampshade's profile from the bottom up", () => {
        const shade = cutting(
            300,
            300,
            (x, y) => y >= 100 && y < 200 && Math.abs(x + 0.5 - 150) < 20 + (y - 100) * 0.3,
        );
        const turned = measureTurned(shade, box(97, 98, 203, 201), true);
        const profile = turned?.profile ?? [];

        // To the pixel, which is all a row of them can say.
        expect(Math.abs((turned?.radius ?? 0) - 49.7)).toBeLessThan(1);
        expect(Math.abs(profile[0][0] - 49.7)).toBeLessThan(1);
        expect(Math.abs(profile[profile.length - 1][0] - 20)).toBeLessThan(1);
        // The lower end first, so distances run up the object as its own height does.
        expect(turned?.from[1]).toBeGreaterThan(turned?.to[1] ?? Infinity);
        expect(profile[profile.length - 1][1]).toBeCloseTo(100, 0);
    });

    test("is as wide behind a handle as it is on the side without one", () => {
        const mug = cutting(
            300,
            300,
            (x, y) =>
                isIn(x, y, [80, 60, 180, 220]) ||
                (isIn(x, y, [180, 90, 230, 190]) && !isIn(x, y, [180, 110, 210, 170])),
        );
        const turned = measureTurned(mug, box(80, 60, 180, 220), true);

        expect(turned?.profile.every(([radius]) => Math.abs(radius - 50) < 1.5)).toBe(true);
    });

    test("goes on past its box to the tip of a knob", () => {
        const knob = cutting(
            400,
            400,
            (x, y) =>
                isIn(x, y, [180, 100, 220, 200]) ||
                (y >= 94 && y < 100 && Math.abs(x + 0.5 - 200) < 20 - (100 - y) * 2),
        );
        const turned = measureTurned(knob, box(180, 100, 220, 200), true);
        const profile = turned?.profile ?? [];

        expect(turned?.rect.top).toBeLessThan(96);
        expect(profile[profile.length - 1][0]).toBeLessThan(12);
    });

    test("follows the middle of one that leans", () => {
        const pole = cutting(
            300,
            300,
            (x, y) => y >= 50 && y < 250 && Math.abs(x + 0.5 - (100 + (y - 50) * 0.3)) < 8,
        );
        const turned = measureTurned(pole, box(92, 50, 168, 250), true);

        expect(turned?.from[0]).toBeCloseTo(160, -1);
        expect(turned?.to[0]).toBeCloseTo(100, -1);
    });

    test("is not the word for a banana", () => {
        const banana = cutting(
            300,
            300,
            (x, y) =>
                y >= 50 &&
                y < 250 &&
                Math.abs(x + 0.5 - (100 + Math.sin(((y - 50) / 200) * Math.PI) * 60)) < 12,
        );

        expect(measureTurned(banana, box(88, 50, 172, 250), true)).toBeNull();
    });
});

describe("rodIn", () => {
    const down: Cutting = cutting(200, 200, (x, y) => Math.abs(x - y) < 6);

    test("runs along a box no wider than it is, from its first end to its second", () => {
        expect(rodIn(null, box(0, 0, 100, 10), 10, [1, 0])).toEqual([
            [0, 5],
            [100, 5],
        ]);
        expect(rodIn(null, box(0, 0, 100, 10), 10, [-1, 0])).toEqual([
            [100, 5],
            [0, 5],
        ]);
    });

    test("takes the diagonal the photo has, whichever was described", () => {
        const [from, to] = rodIn(down, box(20, 20, 180, 180), 8, [1, -1]) ?? [];

        expect(from?.[0]).toBeCloseTo(from?.[1] ?? NaN, 5);
        expect(to?.[0]).toBeCloseTo(to?.[1] ?? NaN, 5);
        // And keeps the end that was described as the lower one the lower one.
        expect(from?.[1]).toBeGreaterThan(to?.[1] ?? Infinity);
    });

    test("is nowhere in a box with nothing from corner to corner", () => {
        const frame = cutting(200, 200, (x, y) => x < 30 || y > 170);

        expect(rodIn(frame, box(20, 20, 180, 180), 8, [1, 1])).toBeNull();
    });
});

describe("how thick a handle is", () => {
    const isHandle = (x: number, y: number) =>
        isInCircle(x, y, [100, 100, 60]) && !isInCircle(x, y, [100, 100, 48]);

    test("is what it is along most of it, not where a shadow fills its corner", () => {
        const { object } = cutting(
            200,
            200,
            (x, y) => isHandle(x, y) || isInCircle(x, y, [135, 135, 18]),
        );

        expect(thickness(object, 200)).toBeGreaterThan(9);
        expect(thickness(object, 200)).toBeLessThan(15);
        expect(thickest(object, 200)).toBeGreaterThan(25);
    });
});

describe("shareOut", () => {
    const WIDTH = 400;
    const claim = (rect: Rect, overrides: Partial<Claim> = {}): Claim => ({
        rect,
        stamp: rectStamp(rect),
        isBlock: true,
        isHandle: false,
        isBacked: false,
        back: -10,
        front: 10,
        ...overrides,
    });
    const has = (bits: Uint8Array | null | undefined, x: number, y: number) =>
        bits?.[y * WIDTH + x] === 1;
    const share = (isObject: (x: number, y: number) => boolean, claims: readonly Claim[]) =>
        shareOut(cutting(WIDTH, 300, isObject), claims, 0.5);

    test("takes a funnel out of the body it stands on, and leaves a window in its door", () => {
        const [body] = share(
            (x, y) => isIn(x, y, [80, 120, 320, 220]) || isIn(x, y, [110, 60, 140, 120]),
            [
                // One box round the whole of it, as the model draws them.
                claim(box(80, 60, 320, 220)),
                claim(box(110, 60, 140, 125), { isBlock: false }),
                claim(box(200, 140, 260, 180), { isBlock: false }),
            ],
        ).blocks;

        expect(has(body, 125, 80)).toBe(false);
        expect(has(body, 230, 160)).toBe(true);
        expect(has(body, 125, 150)).toBe(true);
    });

    test("gives what is in nobody's box to the block it is joined to", () => {
        const { blocks, loose } = share(
            (x, y) => isIn(x, y, [80, 120, 320, 200]) || isIn(x, y, [120, 200, 280, 230]),
            [claim(box(80, 120, 320, 200))],
        );

        expect(has(blocks[0], 200, 220)).toBe(true);
        expect(loose).toEqual([]);
    });

    test("makes a part of its own from what is joined to nothing", () => {
        const { loose } = share(
            (x, y) => isIn(x, y, [80, 60, 240, 200]) || isIn(x, y, [300, 100, 360, 180]),
            [claim(box(80, 60, 240, 200))],
        );

        expect(loose.map((bits) => frameOf(bits, WIDTH))).toEqual([box(300, 100, 360, 180)]);
    });

    test("leaves the line a drawing stands on to the ground", () => {
        const [hull] = share(
            (x, y) =>
                isIn(x, y, [100, 150, 300, 180]) ||
                isInCircle(x, y, [140, 180, 30]) ||
                isInCircle(x, y, [260, 180, 30]) ||
                // Its tracks, down to the ground between the wheels.
                isIn(x, y, [140, 180, 260, 210]) ||
                // A line that runs on under the wheels, and not only between them.
                isIn(x, y, [30, 208, 370, 214]),
            [
                claim(box(100, 150, 300, 180)),
                ...[box(110, 150, 170, 210), box(230, 150, 290, 210)].map((wheel) =>
                    claim(wheel, { isBlock: false, stamp: ovalStamp(wheel) }),
                ),
            ],
        ).blocks;

        expect(has(hull, 200, 195)).toBe(true);
        expect(has(hull, 60, 211)).toBe(false);
        expect(has(hull, 340, 211)).toBe(false);
    });

    test("ends a handle where its jug begins, and leaves no slot in the jug", () => {
        const [jug, handle] = share(
            (x, y) =>
                isIn(x, y, [100, 60, 240, 260]) ||
                (isIn(x, y, [240, 90, 310, 220]) && !isIn(x, y, [240, 110, 290, 200])),
            [claim(box(100, 60, 240, 260)), claim(box(228, 90, 310, 220), { isHandle: true })],
        ).blocks;

        expect(has(jug, 234, 100)).toBe(true);
        expect(has(jug, 280, 100)).toBe(false);
        expect(has(handle, 300, 150)).toBe(true);
        expect(has(handle, 220, 100)).toBe(false);
    });

    test("does not glue a tail to its cabin for a scrap past the end of it", () => {
        const [cabin] = share(
            (x, y) =>
                isIn(x, y, [40, 80, 220, 220]) ||
                isIn(x, y, [220, 130, 360, 150]) ||
                isIn(x, y, [360, 125, 372, 155]),
            [claim(box(40, 80, 372, 220)), claim(box(215, 126, 360, 154), { isBlock: false })],
        ).blocks;

        expect(has(cabin, 130, 150)).toBe(true);
        expect(has(cabin, 300, 140)).toBe(false);
    });
});

describe("mastsOn", () => {
    const masts = (isObject: (x: number, y: number) => boolean) => {
        const picture = cutting(400, 300, isObject);

        return mastsOn(picture.object, picture, 100).map((bits) => frameOf(bits, 400));
    };
    const isCabin = (x: number, y: number) => isIn(x, y, [100, 120, 300, 220]);

    test("finds a mast standing on a cabin", () => {
        const [mast, ...more] = masts((x, y) => isCabin(x, y) || isIn(x, y, [190, 80, 202, 120]));

        expect(more).toEqual([]);
        expect(mast).toEqual(box(190, 80, 202, 120));
    });

    test("does not take a bumper for one, nor an upper deck", () => {
        expect(masts((x, y) => isCabin(x, y) || isIn(x, y, [300, 170, 330, 182]))).toEqual([]);
        expect(masts((x, y) => isCabin(x, y) || isIn(x, y, [140, 80, 240, 120]))).toEqual([]);
    });
});
