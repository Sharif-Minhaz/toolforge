import { describe, expect, test } from "bun:test";

import { cleanPhoto } from "../domain/clean";
import { INK_LEVEL, SAMPLE_X_HEIGHT } from "../domain/constants";
import {
    canJoin,
    joinNext,
    lettersToBorrow,
    relabel,
    splitLetter,
    toggleUse,
} from "../domain/letters";
import { readLatin } from "../domain/latin-read";
import { mergeSamples, samplesOf, strokeWidthOf } from "../domain/samples";
import { segmentPage } from "../domain/segment";
import { findTilt, SIDEWAYS_RATIO, sidewaysRatio } from "../domain/tilt";
import type { CleanPage } from "../types";
import { highest, lowest } from "../domain/extent";
import { scribbleOver, takePhoto, tiltPhoto, turnPhoto, type PhotoOptions } from "./fixtures";

function clean(text: string, options?: PhotoOptions): CleanPage {
    const result = cleanPhoto(takePhoto(text, options));

    if (!result.ok) {
        throw new Error(result.reason);
    }

    return result.page;
}

const spell = (page: CleanPage, text: string) =>
    readLatin(page, text).letters.map((letter) => letter.label);

describe("cleanPhoto", () => {
    test("a blank page is refused by name", () => {
        expect(cleanPhoto(takePhoto(""))).toEqual({ ok: false, reason: "no_ink" });
    });

    test("finds one patch per letter, and the dot of an i as its own", () => {
        expect(clean("Tnp i").patches).toHaveLength(5);
    });

    test("a shadow hides no letter and changes no colour", () => {
        const page = clean("Tnpo lib\nbon nob", { shadow: 0.6 });

        expect(segmentPage(page)).toHaveLength(13);
        expect(Math.abs(page.ink[2] - 130)).toBeLessThan(25);
        expect(page.ink[2]).toBeGreaterThan(page.ink[0] + 60);
    });

    test("levels tilted writing", () => {
        const page = clean("noon noon noon\nnoon noon noon\nnoon noon noon", { slope: 0.05 });

        expect(Math.abs(findTilt(page.data, page.width, page.height))).toBeLessThan(0.006);
        expect(new Set(segmentPage(page).map((segment) => segment.line)).size).toBe(3);
    });

    test("levels a photo held at an angle, turning it rather than leaning its letters", () => {
        const text = "noon noon noon\nnoon noon noon\nnoon noon noon";

        for (const degrees of [-25, 18]) {
            const result = cleanPhoto(tiltPhoto(takePhoto(text), degrees));

            if (!result.ok) {
                throw new Error(result.reason);
            }

            expect(new Set(segmentPage(result.page).map((segment) => segment.line)).size).toBe(3);

            const kept = readLatin(result.page, text).letters.filter(({ use }) => use).length;

            expect(kept).toBeGreaterThan(36 * 0.8);
        }
    });

    test("tells a photo on its side from one the right way up", () => {
        const text = "noon lion bob pin\nbon pool nip lip\noil boon pill";
        const ratioOf = (photo: ReturnType<typeof takePhoto>) => {
            const result = cleanPhoto(photo);

            if (!result.ok) {
                throw new Error(result.reason);
            }

            return sidewaysRatio(
                result.page.data,
                result.page.width,
                result.page.height,
                result.page.stroke,
            );
        };

        expect(ratioOf(takePhoto(text))).toBeLessThan(1);
        expect(ratioOf(turnPhoto(takePhoto(text)))).toBeGreaterThan(SIDEWAYS_RATIO);
    });

    test("erases printed lines and keeps the letters that cross them", () => {
        const page = clean("pop pop\npop pop", { ruled: true });
        const letters = segmentPage(page);
        const baseline = Math.round(34 * 4 * 0.75) + 5;
        let left = 0;

        // Right of the writing there is nothing but the rule.
        for (let x = 600; x < page.width; x += 1) {
            left += page.data[baseline * page.width + x] >= INK_LEVEL ? 1 : 0;
        }

        expect(left).toBe(0);
        expect(letters).toHaveLength(12);
        expect(Math.max(...letters.map((letter) => letter.rect.height))).toBeGreaterThan(50);
    });
});

describe("removing printed lines", () => {
    const text = "noon lion bob pin\nbon pool nip lip\noil boon pill\nTop lib bin";
    const ruleAt = (row: number, offset: number) => Math.round(34 * 4 * (row + 0.75) + offset);

    /** Writing of the unruled photo that is gone from the ruled one, off the rules themselves. */
    function writingLost(ruled: CleanPage, plain: CleanPage, offset: number): number {
        let lost = 0;
        let all = 0;

        for (let index = 0; index < plain.data.length; index += 1) {
            const y = Math.floor(index / plain.width);
            const onRule = [0, 1, 2, 3].some((row) => Math.abs(y - ruleAt(row, offset)) <= 2);

            if (plain.data[index] < INK_LEVEL || onRule) {
                continue;
            }

            all += 1;
            lost += ruled.data[index] < INK_LEVEL ? 1 : 0;
        }

        return lost / all;
    }

    // A pen this thin is as thin as the rule. Followed along the rule, its
    // strokes used to go with it: a quarter of the writing on such a page.
    for (const offset of [0, 5]) {
        test(`a pen as thin as the rule keeps its letters, ${offset} px off the line`, () => {
            const pen = 0.1;
            const ruled = clean(text, { ruled: true, ruleOffset: offset, pen });
            const plain = clean(text, { pen });
            const kept = readLatin(ruled, text).letters.filter(({ use }) => use).length;

            expect(writingLost(ruled, plain, offset)).toBeLessThan(0.02);
            expect(kept).toBeGreaterThanOrEqual(45);

            // And the rule is gone where there is no writing.
            for (const row of [0, 1, 2, 3]) {
                const y = ruleAt(row, offset);
                let left = 0;

                for (let x = 700; x < ruled.width; x += 1) {
                    left += ruled.data[y * ruled.width + x] >= INK_LEVEL ? 1 : 0;
                }

                expect(left).toBe(0);
            }
        });
    }

    test("an underline between the rules is writing, and stays", () => {
        const photo = takePhoto(text, { ruled: true, pen: 0.1 });
        const y = ruleAt(1, 0) + 40;

        for (let x = 60; x < 640; x += 1) {
            for (const row of [y, y + 1, y + 2]) {
                photo.data.set([30, 50, 130], (row * photo.width + x) * 4);
            }
        }

        const result = cleanPhoto(photo);

        if (!result.ok) {
            throw new Error(result.reason);
        }

        let kept = 0;

        for (let x = 60; x < 640; x += 1) {
            kept += result.page.data[(y + 1) * result.page.width + x] >= INK_LEVEL ? 1 : 0;
        }

        expect(kept).toBeGreaterThan(560);
    });
});

describe("segmentPage", () => {
    test("reads left to right, line by line, and knows where words start", () => {
        const segments = segmentPage(clean("on lib\nTop"));

        expect(segments.map((segment) => segment.line)).toEqual([0, 0, 0, 0, 0, 1, 1, 1]);
        expect(segments.map((segment) => segment.wordStart)).toEqual([
            true,
            false,
            true,
            false,
            false,
            true,
            false,
            false,
        ]);
    });
});

describe("readLatin", () => {
    test("names every letter", () => {
        const text = "Tnp oil bob\nlion pin";

        expect(spell(clean(text), text)).toEqual([...text.replace(/\s/g, "")]);
    });

    test("a word that is not in the photo does not shift the rest", () => {
        expect(spell(clean("Tnp lion"), "Tnp bobbin lion")).toEqual([..."Tnplion"]);
    });

    test("ink the text does not mention is left unnamed and unused", () => {
        const page = clean("on pin bob");
        const { letters } = readLatin(page, "on bob");
        const unnamed = letters.filter((letter) => letter.label === "");

        expect(unnamed).toHaveLength(3);
        expect(unnamed.every((letter) => !letter.use)).toBe(true);
    });

    test("cuts joined writing between its letters, not through them", () => {
        const text = "noon lion bob\npin nobli oil\nbon pool nip";
        const alone = readLatin(clean(text), text).letters;
        const { letters } = readLatin(clean(text, { joined: true }), text);

        expect(letters.map(({ label }) => label).join("")).toBe(text.replace(/\s/g, ""));
        expect(letters.filter(({ use }) => use).length).toBeGreaterThan(letters.length * 0.8);

        for (const [index, { rect }] of letters.entries()) {
            const middle = rect.x + rect.width / 2;
            const expected = alone[index].rect.x + alone[index].rect.width / 2;

            // An "x" is 34 pixels tall, so a third of a letter.
            expect(Math.abs(middle - expected)).toBeLessThan(12);
        }
    });

    test("gives the dot back to its i", () => {
        const { letters } = readLatin(clean("lion pin", { joined: true }), "lion pin");
        const [l, i] = letters;
        const n = letters[3];

        expect(i.rect.y).toBeLessThan(n.rect.y - 5);
        expect(i.rect.width).toBeLessThan(n.rect.width);
        expect(l.rect.y).toBeLessThan(i.rect.y);
    });

    test("a misread word costs its own letters and no others", () => {
        const page = clean("noon lion bob pin");
        const { letters } = readLatin(page, "noon llon bob pin");

        expect(letters.map(({ label }) => label).join("")).toBe("noonllonbobpin");
        expect(letters.slice(-6).every(({ use }) => use)).toBe(true);
    });

    test("an empty text names nothing", () => {
        expect(spell(clean("on"), "  ")).toEqual([]);
    });

    test("survives one piece of ink bigger than an engine takes as arguments", () => {
        const text = "noon lion bob pin\nbon pool nip";
        const photo = takePhoto(`${text}\n\n\n\n\n`);

        scribbleOver(photo, { top: 300, height: 320 });

        const result = cleanPhoto(photo);

        if (!result.ok) {
            throw new Error(result.reason);
        }

        // The size Bun and Safari give up at with a spread.
        expect(highest(result.page.patches.map(({ area }) => area))).toBeGreaterThan(150_000);

        // "oil" over the scribble is what made the word's measure spread it.
        for (const extra of ["oil", "noon lion"]) {
            expect(() => readLatin(result.page, `${text}\n${extra}`)).not.toThrow();
        }
    });
});

describe("lowest and highest", () => {
    test("take as many values as a photo has pixels", () => {
        const values = new Float32Array(400_000).map((_, index) => (index * 7919) % 1000);

        expect(lowest(values)).toBe(0);
        expect(highest(values)).toBe(999);
    });

    test("an empty list behaves as the spread did", () => {
        expect(lowest([])).toBe(Infinity);
        expect(highest([])).toBe(-Infinity);
    });
});

describe("samplesOf", () => {
    const text = "Tnp oil bob\nlion pin";
    const { page, letters } = readLatin(clean(text), text);
    const samples = samplesOf(page, letters);

    test("keeps every copy of a letter", () => {
        expect(samples.get("o")).toHaveLength(3);
        expect(samples.get("T")).toHaveLength(1);
    });

    test("stores letters at one size, standing on the line", () => {
        const [o] = samples.get("o") ?? [];
        const [p] = samples.get("p") ?? [];

        expect(Math.abs(o.height - SAMPLE_X_HEIGHT)).toBeLessThan(6);
        expect(Math.abs(o.ascent - o.height)).toBeLessThan(5);
        // A "p" hangs below the line by about two thirds of an "x".
        expect(p.height - p.ascent).toBeGreaterThan(SAMPLE_X_HEIGHT * 0.5);
    });

    test("measures the pen", () => {
        const width = strokeWidthOf([...samples.values()].flat()) ?? 0;

        // Drawn at 0.16 of an "x".
        expect(Math.abs(width - SAMPLE_X_HEIGHT * 0.16)).toBeLessThan(1.5);
        expect(strokeWidthOf([])).toBeNull();
    });

    test("two photos add up", () => {
        expect(mergeSamples([samples, samples]).get("o")).toHaveLength(6);
    });
});

describe("the reader's corrections", () => {
    const { page, letters } = readLatin(clean("on lib"), "on lib");

    test("typing over a label replaces it", () => {
        expect(relabel(letters, 0, "oa")[0]).toMatchObject({ label: "a", use: true });
        expect(relabel(letters, 0, "")[0]).toMatchObject({ label: "", use: false });
        expect(relabel(letters, 0, "oক্ষি")[0].label).toBe("ক্ষি");
    });

    test("an unnamed letter cannot be turned on", () => {
        const unnamed = relabel(letters, 0, "");

        expect(toggleUse(unnamed, 0)[0].use).toBe(false);
        expect(toggleUse(letters, 0)[0].use).toBe(false);
    });

    test("splits and joins back", () => {
        const split = splitLetter(page, letters, 1);

        expect(split).toHaveLength(letters.length + 1);
        expect(split[2]).toMatchObject({ label: "", use: false });
        expect(joinNext(split, 1)[1]).toMatchObject({ label: "n", rect: letters[1].rect });
    });

    test("does not join across lines or past the end", () => {
        expect(canJoin(letters, letters.length - 1)).toBe(false);
        expect(joinNext(letters, letters.length - 1)).toEqual([...letters]);
    });

    test("lists the letters a font has to lend", () => {
        expect(lettersToBorrow(["a", "’", "b", "a"], new Set(["b"]))).toEqual(["a", "'"]);
    });
});
