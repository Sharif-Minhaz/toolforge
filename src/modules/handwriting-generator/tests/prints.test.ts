import { describe, expect, test } from "bun:test";

import { averagePrint, bandsOf, connected, likeness, printOf, trusted } from "../domain/prints";

const WIDTH = 20;

/** The print of a 10 by 12 shape drawn from x = 5. */
function printOfShape(inked: (x: number, y: number) => boolean): Float32Array {
    const pixels = Array.from({ length: 120 }, (_, at) => ({ x: at % 10, y: Math.floor(at / 10) }))
        .filter(({ x, y }) => inked(x, y))
        .map(({ x, y }) => y * WIDTH + x + 5);

    return printOf(
        bandsOf(
            6,
            WIDTH,
            pixels,
            (pixel) => pixel % WIDTH,
            (pixel) => Math.floor(pixel / WIDTH / 2),
        ),
        5,
        15,
    );
}

describe("prints", () => {
    const stem = printOfShape((x) => x < 3);
    const bar = printOfShape((_, y) => y < 3);

    test("the same shape is alike and another is not", () => {
        expect(likeness(stem, stem)).toBeCloseTo(1);
        expect(likeness(stem, bar)).toBeLessThan(0.6);
    });

    test("an average leaves out the copy that disagrees", () => {
        expect(likeness(averagePrint([stem, stem, bar]), stem)).toBeCloseTo(1);
    });
});

describe("connected", () => {
    test("joins corners and parts what does not touch", () => {
        const pieces = connected([0, WIDTH + 1, 5], WIDTH);

        expect(pieces.map((piece) => piece.length).toSorted()).toEqual([1, 2]);
    });
});

describe("trusted", () => {
    test("one bad letter stays its own problem; many mean the names slid", () => {
        expect(trusted([true, false, true])).toEqual([true, false, true]);
        expect(trusted([true, false, false, true])).toEqual([false, false, false, false]);
    });
});
