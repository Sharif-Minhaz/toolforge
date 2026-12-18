import { describe, expect, test } from "bun:test";

import { isSpeck, withoutSpecks } from "../domain/speck";
import type { CleanPage, Letter } from "../types";

const page = { stroke: 6 } as Pick<CleanPage, "stroke"> as CleanPage;

function letter(label: string, width: number, height: number): Letter {
    return {
        rect: { x: 0, y: 0, width, height },
        patches: [1],
        line: 0,
        wordStart: true,
        label,
        use: true,
    };
}

describe("specks", () => {
    test("a speck under a letter's name is not written with", () => {
        expect(isSpeck(page, letter("o", 15, 10))).toBe(true);
        expect(withoutSpecks(page, [letter("w", 18, 14)])[0].use).toBe(false);
    });

    test("a letter of a letter's size is kept", () => {
        expect(isSpeck(page, letter("o", 30, 24))).toBe(false);
    });

    test("punctuation and marks are small by nature", () => {
        expect(isSpeck(page, letter(".", 6, 6))).toBe(false);
        expect(isSpeck(page, letter("্", 8, 6))).toBe(false);
        expect(isSpeck(page, letter("ঁ", 10, 6))).toBe(false);
    });
});
