import { describe, expect, test } from "bun:test";

import { partsOf, readWords, spellTogether, spellWith } from "../domain/bangla-parts";
import { readBangla } from "../domain/bangla-read";
import { cleanPhoto } from "../domain/clean";
import { findHeads } from "../domain/headline";
import { lettersNeeded, lettersToBorrow, relabel, spellerFor } from "../domain/letters";
import { tidyBangla } from "../domain/read-letters";
import { samplesOf } from "../domain/samples";
import type { CleanPage } from "../types";
import { takePhoto, type PhotoOptions } from "./fixtures";

function clean(text: string, options?: PhotoOptions): CleanPage {
    const result = cleanPhoto(takePhoto(text, options));

    if (!result.ok) {
        throw new Error(result.reason);
    }

    return result.page;
}

describe("partsOf", () => {
    test("a letter and its vowel sign are two pieces, in the order they stand on paper", () => {
        expect(partsOf("লি")).toEqual(["ি", "ল"]);
        expect(partsOf("লা")).toEqual(["ল", "া"]);
        expect(partsOf("লী")).toEqual(["ল", "ী"]);
        expect(partsOf("লে")).toEqual(["ে", "ল"]);
        expect(partsOf("লো")).toEqual(["ে", "ল", "া"]);
        expect(partsOf("লৌ")).toEqual(["ে", "ল", "ৗ"]);
        expect(partsOf("বাং")).toEqual(["ব", "া", "ং"]);
    });

    test("what hangs under a letter or fuses with it stays with it", () => {
        for (const whole of ["লু", "প্র", "ক্ষ", "ত্য", "আ", "ই", "৭", "।", "a"]) {
            expect(partsOf(whole)).toEqual([whole]);
        }

        expect(partsOf("প্রি")).toEqual(["ি", "প্র"]);
    });

    test("a word is the pieces of its letters, and a mark is a word of its own", () => {
        expect(readWords("প্রিয়, বলি")).toMatchObject([
            { parts: ["ি", "প্র", "য়"], lineStart: true, mark: false },
            { parts: [","], mark: true },
            { parts: ["ব", "ি", "ল"], lineStart: false },
        ]);
    });
});

describe("spelling with what the photo has", () => {
    const has = (...parts: readonly string[]) => {
        const owned = new Set(parts);

        return (part: string) => owned.has(part);
    };

    test("in parts when the sign is there, though the font lends the letter", () => {
        expect(spellWith("লি", has("ল", "ি"))).toEqual(["ি", "ল"]);
        expect(spellWith("লি", has("ি"))).toEqual(["ি", "ল"]);
        expect(lettersToBorrow(["লি"], new Set(["ি"]))).toEqual(["ল"]);
        expect(lettersNeeded(["লি", "ল"], new Set(["ি"]))).toEqual(["ি", "ল"]);
    });

    test("whole when it is not, because a font has no sign without a letter", () => {
        expect(spellWith("লি", has("ল"))).toEqual(["লি"]);
        expect(spellWith("লো", has("ল", "ে"))).toEqual(["লো"]);
        expect(spellerFor(new Set())("ক")).toEqual(["ক"]);
    });

    test("whole when the photo has it whole", () => {
        expect(spellWith("লি", has("লি", "ল", "ি"))).toEqual(["লি"]);
    });

    test("joining two pieces spells both", () => {
        expect(spellTogether("ি", "ল")).toBe("লি");
        expect(spellTogether("ল", "া")).toBe("লা");
        expect(spellTogether("", "ল")).toBe("ল");
        expect(spellTogether("a", "b")).toBe("a");
    });
});

describe("readBangla", () => {
    // The photo is drawn in the order the pieces stand; the words are typed.
    const drawn = "কা িক লা\nেক লা িল\nকা েল ক";
    const typed = "কা কি লা\nকে লা লি\nকা লে ক";
    const names = [
        "ক",
        "া",
        "ি",
        "ক",
        "ল",
        "া",
        "ে",
        "ক",
        "ল",
        "া",
        "ি",
        "ল",
        "ক",
        "া",
        "ে",
        "ল",
        "ক",
    ];

    test.each([
        ["level", {}],
        ["tilted", { slope: 0.04 }],
        ["ruled and in shadow", { ruled: true, shadow: 0.5 }],
    ])("%s: names every piece, signs apart from letters", (_, options) => {
        const { letters } = readBangla(clean(drawn, options), typed);

        expect(letters.map(({ label }) => label)).toEqual(names);
        // Being too careful costs a copy of a letter; a wrong one would be written.
        expect(letters.filter(({ use }) => use).length).toBeGreaterThanOrEqual(names.length - 2);
    });

    test("finds the rows by their headlines", () => {
        expect(findHeads(clean(drawn)).rows).toHaveLength(3);
    });

    test("a photo cropped to one short line still reads", () => {
        const labels = (photo: string, text: string) =>
            readBangla(clean(photo), text).letters.map(({ label }) => label);

        expect(labels("কা িক লা", "কা কি লা")).toEqual(["ক", "া", "ি", "ক", "ল", "া"]);
        expect(labels("িক", "কি")).toEqual(["ি", "ক"]);
    });

    test("a sign keeps its arch and leaves the letter under it alone", () => {
        const { page, letters } = readBangla(clean("িক"), "কি");
        const [sign, letter] = letters;

        expect(sign.label).toBe("ি");
        expect(sign.rect.x + sign.rect.width).toBeGreaterThan(letter.rect.x + 5);
        expect(sign.rect.y).toBeLessThan(letter.rect.y - 10);
        expect([...samplesOf(page, letters).keys()]).toEqual(["ি", "ক"]);
    });

    test("ink the words do not mention stays unnamed", () => {
        const { letters } = readBangla(clean(drawn), "কা কি লা\nকে লা লি");

        expect(letters.map(({ label }) => label)).toEqual(names.slice(0, 12));
    });

    test("no words, no letters", () => {
        expect(readBangla(clean(drawn), "").letters).toEqual([]);
    });

    test("a lone sign can be typed over a wrong name", () => {
        const { letters } = readBangla(clean(drawn), typed);

        expect(relabel(letters, 0, "ি")[0]).toMatchObject({ label: "ি", use: true });
    });
});

describe("tidyBangla", () => {
    test("drops what the recogniser read as English", () => {
        expect(tidyBangla("আমি a তোমাকে 7\nS G\n৫ টাকা, A4")).toBe("আমি তোমাকে\n৫ টাকা,");
    });
});
