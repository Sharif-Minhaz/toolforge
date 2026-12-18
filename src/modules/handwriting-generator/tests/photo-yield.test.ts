import { describe, expect, test } from "bun:test";

import { cleanPhoto } from "../domain/clean";
import { readLatin } from "../domain/latin-read";
import {
    COPIES_IN_A_POOR_READ,
    lineCount,
    NOT_ONLY_WRITING,
    photoYield,
    strayInkShare,
    trustedInPoorRead,
} from "../domain/photo-yield";
import { takePhoto, turnPhoto } from "./fixtures";

type Photo = ReturnType<typeof takePhoto>;

function read(photo: Photo, text: string) {
    const result = cleanPhoto(photo);

    if (!result.ok) {
        throw new Error(result.reason);
    }

    return readLatin(result.page, text).letters;
}

describe("photoYield", () => {
    const text = "noon lion bob pin\nbon pool nip\nlip oil boon";

    test("a photo read with its own words is worth writing with", () => {
        const verdict = photoYield(read(takePhoto(text), text));

        expect(verdict.poor).toBe(false);
        expect(verdict.kept).toBeGreaterThan(verdict.found * 0.8);
    });

    test("the same photo on its side is not", () => {
        expect(photoYield(read(turnPhoto(takePhoto(text)), text)).poor).toBe(true);
    });

    test("nothing found is no verdict", () => {
        expect(photoYield([])).toEqual({ found: 0, kept: 0, poor: false });
    });
});

describe("lineCount", () => {
    const text = "noon lion bob pin\nbon pool nip lip\noil boon pill";
    const letters = read(takePhoto(text), text);

    test("a photo read with its own lines agrees", () => {
        expect(lineCount(letters, text)).toEqual({ rows: 3, lines: 3, differ: false });
    });

    test("a text missing two lines is told apart", () => {
        expect(lineCount(letters, "noon lion bob pin")).toMatchObject({
            rows: 3,
            lines: 1,
            differ: true,
        });
    });

    test("blank lines in the text are not lines of writing", () => {
        expect(lineCount(letters, `${text}\n\n  \n`).lines).toBe(3);
    });
});

describe("strayInkShare", () => {
    const text = "noon lion bob pin\nbon pool nip lip\noil boon pill";

    function share(photo: Photo): number {
        const result = cleanPhoto(photo);

        if (!result.ok) {
            throw new Error(result.reason);
        }

        return strayInkShare(result.page);
    }

    test("a page of writing alone is writing", () => {
        expect(share(takePhoto(text))).toBeLessThan(NOT_ONLY_WRITING);
    });

    test("a page with the rings of a binder down its edge is not only writing", () => {
        const photo = takePhoto(text);
        const radius = 24;

        for (let middle = radius * 2; middle < photo.height - radius * 2; middle += radius * 3) {
            for (let y = middle - radius; y <= middle + radius; y += 1) {
                for (let x = 0; x <= radius; x += 1) {
                    if (Math.hypot(x, y - middle) <= radius) {
                        const at = (y * photo.width + x) * 4;

                        photo.data[at] = 30;
                        photo.data[at + 1] = 30;
                        photo.data[at + 2] = 30;
                    }
                }
            }
        }

        expect(share(photo)).toBeGreaterThan(NOT_ONLY_WRITING);
    });
});

describe("trustedInPoorRead", () => {
    const text = "noon lion bob pin\nbon pool nip lip\noil boon pill";

    test("a photo read well keeps every letter it kept", () => {
        const letters = read(takePhoto(text), text);

        expect(trustedInPoorRead(letters)).toEqual([...letters]);
    });

    test("a photo read poorly writes only with letters kept several times", () => {
        const letters = read(turnPhoto(takePhoto(text)), text);
        const trusted = trustedInPoorRead(letters).filter(({ use }) => use);

        expect(photoYield(letters).poor).toBe(true);

        for (const { label } of trusted) {
            expect(trusted.filter((other) => other.label === label).length).toBeGreaterThanOrEqual(
                COPIES_IN_A_POOR_READ,
            );
        }
    });
});
