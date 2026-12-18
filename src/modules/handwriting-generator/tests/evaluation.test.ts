import { describe, expect, test } from "bun:test";

import { cleanPhoto } from "../domain/clean";
import { readLatin } from "../domain/latin-read";
import type { CleanPage } from "../types";
import { compareReadings, damage, evaluate, expectedPieces } from "./evaluation";
import { takePhoto, type PhotoOptions } from "./fixtures";

/*
 * The plan's metrics on synthetic photos, with today's numbers as the bar.
 * Each phase of `docs/plans/handwriting-generator-v2.md` that claims a gain
 * tightens the bar it moved; none may loosen one.
 */

const ENGLISH = "noon lion bob pin\nbon pool nip lip\noil boon pill\nTop lib bin";
const BANGLA = "কাল কেল কিল লাক\nকাক লিল কেক কালা\nলাল কিলা কেলা";

function page(text: string, options?: PhotoOptions): CleanPage {
    const result = cleanPhoto(takePhoto(text, options));

    if (!result.ok) {
        throw new Error(result.reason);
    }

    return result.page;
}

const LIGHT = { models: ["letters", "word_swap"], rates: [0.1, 0.2], seeds: 2 } as const;

describe("damage", () => {
    test("the same seed damages the same way, and another seed another way", () => {
        expect(damage(ENGLISH, "letters", 0.2, "a")).toBe(damage(ENGLISH, "letters", 0.2, "a"));
        expect(damage(ENGLISH, "letters", 0.2, "a")).not.toBe(damage(ENGLISH, "letters", 0.2, "b"));
    });

    test("each model breaks what it says, and nothing at a rate of nought", () => {
        for (const model of [
            "letters",
            "word_swap",
            "word_drop",
            "line_drop",
            "lines_merged",
        ] as const) {
            expect(damage(ENGLISH, model, 0, "a")).toBe(ENGLISH);
        }

        expect(damage(ENGLISH, "line_drop", 1, "a")).toBe("");
        expect(damage(ENGLISH, "lines_merged", 1, "a")).toBe(ENGLISH.replaceAll("\n", " "));
        expect(damage(ENGLISH, "word_drop", 1, "a").trim()).toBe("");

        const swapped = damage(ENGLISH, "word_swap", 1, "a").split(/\s+/u);

        // Real words of the page, never made-up ones.
        expect(swapped.every((word) => ENGLISH.split(/\s+/u).includes(word))).toBe(true);
    });
});

describe("expectedPieces", () => {
    test("counts letters, and Bangla's written parts", () => {
        expect(expectedPieces("on lib", "eng")).toBe(5);
        // কি is written as ি then ক.
        expect(expectedPieces("কি", "ben")).toBe(2);
    });
});

describe("compareReadings", () => {
    test("a reading compared with itself is all the same", () => {
        const { letters } = { letters: [] as const };

        expect(compareReadings(letters, letters)).toEqual({
            kept: 0,
            same: 0,
            renamed: 0,
            recut: 0,
        });
    });
});

describe("today's bar", () => {
    test("English: every letter kept, and few wrong names from a damaged text", () => {
        const result = evaluate(page(ENGLISH), ENGLISH, { language: "eng", ...LIGHT });

        expect(result.coverage).toBe(1);
        expect(result.poor).toBe(false);

        for (const row of result.damage) {
            expect(row.wrongShare).toBeLessThan(0.05);
        }
    }, 30_000);

    test("joined English: nearly every letter kept", () => {
        const result = evaluate(page(ENGLISH, { joined: true }), ENGLISH, {
            language: "eng",
            models: [],
        });

        expect(result.coverage).toBeGreaterThan(0.95);
    });

    test("Bangla: most pieces kept, and few wrong names from a damaged text", () => {
        const result = evaluate(page(BANGLA), BANGLA, { language: "ben", ...LIGHT });

        expect(result.coverage).toBeGreaterThan(0.9);

        // The real Bangla note of section 3.1 leaks far more than these drawn
        // letters do; the synthetic bar only stops it getting worse here.
        for (const row of result.damage) {
            expect(row.wrongShare).toBeLessThan(0.03);
        }
    }, 30_000);
});

describe("one line of text to one row of ink", () => {
    test("words the first line does not have do not slide the letters of the others", () => {
        const ink = page(ENGLISH);
        const truth = readLatin(ink, ENGLISH).letters;
        const longer = ENGLISH.replace("noon lion bob pin", "noon lion bob pin pool nib");
        const now = readLatin(ink, longer).letters;
        const later = (letters: typeof truth) => letters.filter(({ line, use }) => line > 0 && use);
        const { renamed, kept } = compareReadings(later(now), later(truth));

        expect(kept).toBeGreaterThan(20);
        expect(renamed).toBe(0);
    });
});
