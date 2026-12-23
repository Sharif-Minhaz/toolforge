import { describe, expect, test } from "bun:test";

import {
    crossTopRails,
    faceFront,
    levelArmrests,
    mergePairs,
    placeBar,
    standPanels,
    type Bar,
    type ReadPiece,
} from "@/modules/image-to-3d/domain/bars";
import type { ObjectPart, Vector3 } from "@/modules/image-to-3d/types";

import { part } from "./specs";

/**
 * The habits of the vision model that are put right before anything is built.
 * Each of these came back from a live run on a real photo.
 */

function rail(name: string, from: Vector3, to: Vector3, overrides: Partial<ObjectPart> = {}) {
    const bar: Bar = { from, to, width: 4, thickness: 4 };
    const placed = placeBar(bar);

    if (placed === null) {
        throw new Error("placed nothing");
    }

    return { bar, part: part({ ...placed, name, ...overrides }) } satisfies ReadPiece;
}

function block(name: string, size: Vector3, position: Vector3, overrides = {}): ReadPiece {
    return { bar: null, part: part({ name, size, position, ...overrides }) };
}

describe("faceFront", () => {
    const truck = [
        block("cab", [20, 20, 15], [0, 15, -25]),
        block("rear bed", [20, 12, 40], [0, 12, 15]),
        block("wheel", [4, 8, 8], [10, 4, -25], { mirror: true }),
    ];

    test("turns an object whose front was put at the back", () => {
        const [cab, bed, wheel] = faceFront(truck).map((piece) => piece.part);

        expect(cab.position[2]).toBe(25);
        expect(bed.position[2]).toBe(-15);
        // Half of a pair stays the +x half.
        expect(wheel.position).toEqual([10, 4, 25]);
    });

    test("leaves one that already faces forward, and one with no named ends", () => {
        const right = faceFront(truck);

        expect(faceFront(right)).toEqual(right);

        const plain = [block("lid", [5, 5, 5], [0, 5, -9]), block("base", [5, 5, 5], [0, 5, 9])];

        expect(faceFront(plain)).toEqual(plain);
    });
});

describe("crossTopRails", () => {
    test("runs a top rail between the two back posts it was hung from", () => {
        const [, top] = crossTopRails([
            rail("back posts", [28, 0, -30], [28, 80, -30], { mirror: true }),
            rail("top rail", [28, 80, -30], [28, 80, 20], { mirror: true }),
        ]);

        expect(top.part.mirror).toBe(false);
        expect(top.part.axis).toBe("x");
        expect(top.part.size[0]).toBe(56);
        expect(top.part.position).toEqual([0, 80, -30]);
    });

    test("leaves an armrest, which does run forward", () => {
        const pieces = [
            rail("back posts", [28, 0, -30], [28, 80, -30], { mirror: true }),
            rail("armrests", [28, 60, -30], [28, 60, 20], { mirror: true }),
        ];

        expect(crossTopRails(pieces)).toEqual(pieces);
    });
});

describe("levelArmrests", () => {
    test("levels an arm that runs down into the seat, at its upper end", () => {
        const [arm] = levelArmrests([rail("armrests", [25, 65, 20], [25, 42, -20])]);

        expect(arm.bar?.from[1]).toBe(65);
        expect(arm.bar?.to[1]).toBe(65);
    });

    test("leaves a gentle slope, and anything that is not an armrest", () => {
        const pieces = [
            rail("armrests", [25, 65, 20], [25, 62, -20]),
            rail("brace", [25, 65, 20], [25, 42, -20]),
        ];

        expect(levelArmrests(pieces)).toEqual(pieces);
    });
});

describe("standPanels", () => {
    test("gives a backrest ends, leaning the way a chair's back does", () => {
        const [back] = standPanels([block("backrest", [44, 50, 5], [0, 70, -20])]);

        expect(back.bar?.width).toBe(44);
        expect(back.bar?.thickness).toBe(5);
        expect(back.bar?.to[2]).toBeLessThan(back.bar?.from[2] ?? 0);
    });

    test("makes a standing cushion a cushion", () => {
        const [cushion] = standPanels([block("back cushion", [50, 40, 12], [0, 65, -15])]);

        expect(cushion.part.shape).toBe("cushion");
    });

    test("leaves a seat lying down and a block that is not a back", () => {
        const pieces = [
            block("seat cushion", [50, 12, 50], [0, 45, 0]),
            block("truck body", [44, 50, 5], [0, 70, -20]),
        ];

        expect(standPanels(pieces)).toEqual(pieces);
    });
});

describe("mergePairs", () => {
    const right = rail("leg", [20, 0, 15], [18, 40, 12]);
    const left = rail("leg", [-20, 0, 15], [-18, 40, 12]);

    test("writes two halves as one mirrored piece on the right", () => {
        for (const pair of [
            [right, left],
            [left, right],
        ]) {
            const merged = mergePairs(pair);

            expect(merged).toHaveLength(1);
            expect(merged[0].part.mirror).toBe(true);
            expect(merged[0].part.position[0]).toBeGreaterThan(0);
        }
    });

    test("knows a half written from its other end", () => {
        expect(mergePairs([right, rail("leg", [-18, 40, 12], [-20, 0, 15])])).toHaveLength(1);
    });

    test("does not pair a front leg with a back one, or a middle piece with itself", () => {
        const pieces = [
            right,
            rail("back leg", [-20, 0, -15], [-18, 40, -12]),
            block("seat", [44, 4, 44], [0, 42, 0]),
        ];

        expect(mergePairs(pieces).map((piece) => piece.part.mirror)).toEqual([false, false, false]);
    });
});
