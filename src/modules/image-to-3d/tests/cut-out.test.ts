import { describe, expect, test } from "bun:test";

import {
    bleedObject,
    cutOut,
    OUTLINE_DIRECTIONS,
    outlineReach,
    ownObject,
    strokeColour,
    withoutShadow,
} from "@/modules/image-to-3d/domain/cut-out";
import type { Vector3 } from "@/modules/image-to-3d/types";

import { BLUE, cutting, isIn, paint, RED, WHITE } from "./pictures";

const at = (object: Uint8Array | null, width: number, x: number, y: number) =>
    object?.[y * width + x];

describe("cutOut", () => {
    test("takes the object off a plain backdrop", () => {
        const object = cutOut(
            paint(100, 80, (x, y) => (isIn(x, y, [30, 20, 70, 60]) ? RED : WHITE)),
        );

        const area = object?.reduce((sum, value) => sum + value, 0) ?? 0;

        // All of it but the very tips of its corners.
        expect(area).toBeLessThanOrEqual(40 * 40);
        expect(area).toBeGreaterThan(40 * 40 - 8);
        expect(at(object, 100, 50, 40)).toBe(1);
        expect(at(object, 100, 10, 10)).toBe(0);
    });

    test("leaves a soft shadow with the floor it falls on", () => {
        // Darkens by four a pixel, the way a contact shadow does in a studio.
        const object = cutOut(
            paint(100, 100, (x, y) => {
                if (isIn(x, y, [30, 20, 70, 60])) {
                    return RED;
                }

                const shade = isIn(x, y, [30, 60, 70, 76]) ? 255 - (76 - y) * 4 : 255;

                return [shade, shade, shade];
            }),
        );

        expect(at(object, 100, 50, 68)).toBe(0);
        expect(at(object, 100, 50, 40)).toBe(1);
    });

    test("keeps a pale object whose edge fades into the backdrop", () => {
        // The brain: near-white pink at its top, a step at a time from white.
        const object = cutOut(
            paint(100, 100, (x, y) => {
                const depth = Math.min(20, y - 20);

                return isIn(x, y, [20, 20, 80, 90])
                    ? [255, 247 - depth * 4, 243 - depth * 4]
                    : WHITE;
            }),
        );

        expect(at(object, 100, 50, 26)).toBe(1);
    });

    test("sees the backdrop through a gap in the object", () => {
        const object = cutOut(
            paint(100, 100, (x, y) =>
                isIn(x, y, [20, 20, 80, 80]) && !isIn(x, y, [40, 40, 60, 60]) ? RED : WHITE,
            ),
        );

        expect(at(object, 100, 50, 50)).toBe(0);
        expect(at(object, 100, 30, 30)).toBe(1);
    });

    test("shaves grains of the backdrop off the outline and keeps a thin rail", () => {
        const object = cutOut(
            paint(300, 300, (x, y) => {
                const onGrain = y > 91 && y < 100 && x > 100 && x < 200 && x % 12 < 2;
                const onRail = isIn(x, y, [200, 150, 280, 152]);

                return onGrain
                    ? [170, 172, 168]
                    : onRail || isIn(x, y, [100, 100, 200, 200])
                      ? RED
                      : WHITE;
            }),
        );

        expect(at(object, 300, 108, 95)).toBe(0);
        expect(at(object, 300, 108, 100)).toBe(1);
        expect(at(object, 300, 250, 151)).toBe(1);
    });

    test("keeps a thin bit that holds two pieces together, however short", () => {
        // The ring round a helicopter's tail rotor, thin at its sides and thick above and below.
        const isPiece = (x: number, y: number) =>
            isIn(x, y, [100, 60, 200, 120]) || isIn(x, y, [100, 142, 200, 210]);
        const object = cutOut(
            paint(300, 300, (x, y) =>
                isPiece(x, y) ||
                isIn(x, y, [120, 120, 122, 142]) ||
                isIn(x, y, [160, 210, 162, 232])
                    ? RED
                    : WHITE,
            ),
        );

        expect(at(object, 300, 121, 131)).toBe(1);
        // As long and as thin, and on to nothing.
        expect(at(object, 300, 161, 222)).toBe(0);
    });

    test("gives up on a picture with no backdrop, and on one with nothing in it", () => {
        const busy = paint(60, 60, (x, y) => [(x * 47) % 256, (y * 83) % 256, (x * y * 31) % 256]);

        expect(cutOut(busy)).toBeNull();
        expect(cutOut(paint(60, 60, () => WHITE))).toBeNull();
    });
});

describe("outlineReach", () => {
    test("measures each way in thousandths of the longer side", () => {
        const object = new Uint8Array(200 * 100);

        for (let y = 20; y < 60; y += 1) {
            object.fill(1, y * 200 + 50, y * 200 + 150);
        }

        const reach = outlineReach(object, 200, 100);

        expect(reach).toHaveLength(OUTLINE_DIRECTIONS);
        expect(reach[0]).toBeCloseTo(750, 6);
        expect(reach[OUTLINE_DIRECTIONS / 4]).toBeCloseTo(300, 6);
        expect(reach[OUTLINE_DIRECTIONS / 2]).toBeCloseTo(-250, 6);
        expect(reach[(OUTLINE_DIRECTIONS * 3) / 4]).toBeCloseTo(-100, 6);
    });
});

describe("bleedObject", () => {
    const paintBar = (thick: number) =>
        paint(300, 100, (x, y): Vector3 => {
            if (!isIn(x, y, [40, 40, 260, 40 + thick])) {
                return WHITE;
            }

            // The outline's own pixels are half backdrop, as a camera leaves them.
            return y === 40 || y === 39 + thick ? [230, 170, 165] : BLUE;
        });
    const masked = (thick: number) => {
        const object = new Uint8Array(300 * 100);

        for (let y = 40; y < 40 + thick; y += 1) {
            object.fill(1, y * 300 + 40, y * 300 + 260);
        }

        return object;
    };

    test("paints the backdrop and the fringe in the object's own colour", () => {
        const { data } = bleedObject(paintBar(20), masked(20));
        const colour = (x: number, y: number) => [...data.subarray((y * 300 + x) * 4).slice(0, 3)];

        expect(colour(150, 30)).toEqual([...BLUE]);
        expect(colour(150, 40)).toEqual([...BLUE]);
        expect(colour(150, 50)).toEqual([...BLUE]);
    });

    test("does not lose a rail thinner than the fringe", () => {
        const { data } = bleedObject(paintBar(3), masked(3));

        expect([...data.subarray((41 * 300 + 150) * 4).slice(0, 3)]).toEqual([...BLUE]);
    });
});

describe("ownObject", () => {
    const box = { left: 20, top: 20, right: 120, bottom: 180 };
    const isOne = (x: number, y: number) => isIn(x, y, [30, 30, 110, 170]);

    test("lets go of a second thing the size of the first that nobody marked", () => {
        const both = cutting(300, 200, (x, y) => isOne(x, y) || isIn(x, y, [190, 30, 260, 170]));
        const own = ownObject(both.object, both, [box]);

        expect(at(own, 300, 70, 100)).toBe(1);
        expect(at(own, 300, 220, 100)).toBe(0);
    });

    test("keeps a small piece apart from the rest, marked or not", () => {
        const both = cutting(300, 200, (x, y) => isOne(x, y) || isIn(x, y, [190, 30, 220, 60]));

        expect(at(ownObject(both.object, both, [box]), 300, 200, 45)).toBe(1);
    });

    test("leaves the object alone when nothing was marked on it", () => {
        const both = cutting(300, 200, (x, y) => isOne(x, y) || isIn(x, y, [190, 30, 260, 170]));

        expect(ownObject(both.object, both, [])).toBe(both.object);
    });
});

describe("withoutShadow", () => {
    const FLOOR: Vector3 = [230, 215, 200];
    const CASE = { left: 100, top: 60, right: 300, bottom: 250 };
    const LEG = { left: 270, top: 250, right: 300, bottom: 300 };
    const isCase = (x: number, y: number) => isIn(x, y, [100, 60, 300, 250]);
    const isLeg = (x: number, y: number) => isIn(x, y, [288, 250, 296, 300]);
    const isUnder = (x: number, y: number) => isIn(x, y, [130, 250, 288, 298]);
    const stand = (under: Vector3) => {
        const photo = paint(400, 400, (x, y) =>
            isCase(x, y) || isLeg(x, y) ? RED : isUnder(x, y) ? under : FLOOR,
        );
        const { object } = cutting(
            400,
            400,
            (x, y) => isCase(x, y) || isLeg(x, y) || isUnder(x, y),
        );

        return withoutShadow(object, photo, [CASE, LEG]);
    };

    test("takes a hard shadow off the floor, and out of the box of the leg beside it", () => {
        const object = stand([180, 168, 156]);

        expect(at(object, 400, 200, 275)).toBe(0);
        expect(at(object, 400, 278, 275)).toBe(0);
        expect(at(object, 400, 292, 275)).toBe(1);
        expect(at(object, 400, 200, 200)).toBe(1);
    });

    test("keeps what lies there in a colour of its own", () => {
        expect(at(stand(BLUE), 400, 200, 275)).toBe(1);
        // Too dark to be the floor with less light on it.
        expect(at(stand([70, 64, 60]), 400, 200, 275)).toBe(1);
    });
});

describe("strokeColour", () => {
    const INK: Vector3 = [50, 20, 60];
    const isBody = (x: number, y: number) => isIn(x, y, [60, 60, 240, 240]);
    const { object } = cutting(300, 300, isBody);

    test("is the line round a drawing", () => {
        const drawing = paint(300, 300, (x, y) =>
            isIn(x, y, [64, 64, 236, 236]) ? [150, 150, 160] : isBody(x, y) ? INK : WHITE,
        );

        expect(strokeColour(drawing, object)).toEqual(INK);
    });

    test("is nothing for an object that is one colour all through", () => {
        expect(
            strokeColour(
                paint(300, 300, (x, y) => (isBody(x, y) ? RED : WHITE)),
                object,
            ),
        ).toBeNull();
    });
});
