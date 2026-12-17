import { describe, expect, test } from "bun:test";

import { cropPixels } from "@/modules/image-resizer/domain/compose";
import { applyEdit, hasHandCrop, replayEdits } from "@/modules/image-resizer/domain/edits";
import {
    flipPixels,
    rotatePixels,
    rotateQuarterTurns,
} from "@/modules/image-resizer/domain/orient";
import type { PictureEdit, RgbaImage } from "@/modules/image-resizer/types";

/** Every pixel says where it came from, so a wrong order or a wrong box shows. */
function gradient(width: number, height: number): RgbaImage {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let at = 0; at < width * height; at += 1) {
        data.set([at % width, Math.floor(at / width), 128, 255], at * 4);
    }

    return { width, height, data };
}

const SOURCE = gradient(12, 8);
const CROP = { kind: "crop", rect: { x: 2, y: 1, width: 6, height: 4 } } as const;
const TURN = { kind: "turn", turns: 1 } as const;
const FLIP = { kind: "flip", axis: "horizontal" } as const;
const ROTATE = { kind: "rotate", degrees: 30 } as const;

describe("applyEdit", () => {
    test("runs the operation each kind names", () => {
        expect(applyEdit(SOURCE, CROP)).toEqual(cropPixels(SOURCE, CROP.rect));
        expect(applyEdit(SOURCE, TURN)).toEqual(rotateQuarterTurns(SOURCE, 1));
        expect(applyEdit(SOURCE, FLIP)).toEqual(flipPixels(SOURCE, "horizontal"));
        expect(applyEdit(SOURCE, ROTATE)).toEqual(rotatePixels(SOURCE, 30));
    });
});

describe("replayEdits", () => {
    test("hands an unedited picture back untouched", () => {
        expect(replayEdits(SOURCE, [])).toBe(SOURCE);
    });

    test("takes each edit from the result of the one before", () => {
        const turned = rotateQuarterTurns(cropPixels(SOURCE, CROP.rect), 1);

        expect(replayEdits(SOURCE, [CROP, TURN])).toEqual(turned);
        expect(replayEdits(SOURCE, [TURN, CROP])).not.toEqual(turned);
    });

    test("gives the same bytes as editing step by step, so undo can drop the last", () => {
        const edits: readonly PictureEdit[] = [CROP, ROTATE, FLIP];
        const beforeLast = applyEdit(applyEdit(SOURCE, CROP), ROTATE);

        expect(replayEdits(SOURCE, edits)).toEqual(applyEdit(beforeLast, FLIP));
        expect(replayEdits(SOURCE, edits.slice(0, -1))).toEqual(beforeLast);
    });

    test("leaves the source alone", () => {
        const before = [...SOURCE.data];

        replayEdits(SOURCE, [CROP, TURN, FLIP, ROTATE]);

        expect([...SOURCE.data]).toEqual(before);
    });
});

describe("hasHandCrop", () => {
    test("is true only once a crop was placed, whatever came after it", () => {
        expect(hasHandCrop([])).toBe(false);
        expect(hasHandCrop([TURN, FLIP])).toBe(false);
        expect(hasHandCrop([CROP, TURN])).toBe(true);
    });
});
