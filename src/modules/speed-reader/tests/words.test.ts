import { describe, expect, test } from "bun:test";

import { splitClusters } from "@/modules/speed-reader/domain/clusters";
import { MAX_WORD_CLUSTERS } from "@/modules/speed-reader/domain/constants";
import {
    buildFrames,
    fitFontSize,
    focusLetter,
    frameOfWord,
    splitAtFocus,
} from "@/modules/speed-reader/domain/frames";
import {
    endsSentence,
    nextSentence,
    previousSentence,
    readWords,
    sentenceWindow,
    wordAtOffset,
} from "@/modules/speed-reader/domain/words";

describe("splitClusters", () => {
    test("keeps a vowel sign and a conjunct on their letter", () => {
        expect(splitClusters("বাংলা")).toEqual(["বাং", "লা"]);
        expect(splitClusters("ক্ষমা")).toEqual(["ক্ষ", "মা"]);
        expect(splitClusters("হিন্দি")).toEqual(["হি", "ন্দি"]);
    });

    test("keeps accents, joined emoji and flags whole", () => {
        expect(splitClusters("éa")).toEqual(["é", "a"]);
        expect(splitClusters("👩‍💻!")).toEqual(["👩‍💻", "!"]);
        expect(splitClusters("🇧🇩🇯🇵")).toEqual(["🇧🇩", "🇯🇵"]);
    });

    test("loses nothing", () => {
        for (const word of ["", "plain", "ক্ষ্ম", "नमस्ते", "👍🏽ok"]) {
            expect(splitClusters(word).join("")).toBe(word);
        }
    });
});

describe("readWords", () => {
    test("remembers where each word came from", () => {
        const text = "  One two.\n\nThree  four";
        const words = readWords(text);

        expect(words.map((word) => word.text)).toEqual(["One", "two.", "Three", "four"]);

        for (const word of words) {
            expect(text.slice(word.start, word.end)).toBe(word.text);
        }
    });

    test("ends a sentence at a stop, a blank line and a danda", () => {
        expect(readWords("A b. C d").map((word) => word.sentence)).toEqual([0, 0, 1, 1]);
        expect(readWords("Title\n\nBody text").map((word) => word.sentence)).toEqual([0, 1, 1]);
        expect(readWords("আমি যাই। তুমি আসো।").map((word) => word.sentence)).toEqual([0, 0, 1, 1]);
    });

    test("a single line break is not a paragraph", () => {
        expect(readWords("one\ntwo").map((word) => word.endsParagraph)).toEqual([false, true]);
        expect(readWords("one\r\n \r\ntwo").map((word) => word.endsParagraph)).toEqual([
            true,
            true,
        ]);
    });

    test("cuts a run too long to show, and keeps the offsets right", () => {
        const url = `https://example.com/${"a".repeat(60)}`;
        const text = `see ${url} now`;
        const words = readWords(text);

        expect(words.length).toBeGreaterThan(3);
        expect(
            words
                .slice(1, -1)
                .map((word) => word.text)
                .join(""),
        ).toBe(url);

        for (const word of words) {
            expect(splitClusters(word.text).length).toBeLessThanOrEqual(MAX_WORD_CLUSTERS);
            expect(text.slice(word.start, word.end)).toBe(word.text);
        }
    });

    test("nothing to read gives no words", () => {
        expect(readWords("")).toEqual([]);
        expect(readWords(" \n\t ")).toEqual([]);
    });
});

describe("endsSentence", () => {
    test.each(["done.", "what?", "no!”", "(yes.)", "শেষ।", "wait…"])("%s does", (word) => {
        expect(endsSentence(word)).toBe(true);
    });

    test.each(["Dr.", "e.g.", "J.", "“Mr.", "comma,", "3.14", "ডা."])("%s does not", (word) => {
        expect(endsSentence(word)).toBe(false);
    });
});

describe("moving about", () => {
    const words = readWords("One two three. Four five. Six.");

    test("a click finds the word under it, or the next one", () => {
        expect(wordAtOffset(words, 0)).toBe(0);
        expect(wordAtOffset(words, 5)).toBe(1);
        // The space after "One".
        expect(wordAtOffset(words, 3)).toBe(1);
        expect(wordAtOffset(words, 999)).toBe(5);
        expect(wordAtOffset([], 4)).toBe(0);
    });

    test("sentence steps stop at both ends", () => {
        expect(previousSentence(words, 4)).toBe(3);
        expect(previousSentence(words, 3)).toBe(0);
        expect(previousSentence(words, 0)).toBe(0);
        expect(nextSentence(words, 1)).toBe(3);
        expect(nextSentence(words, 5)).toBe(5);
        expect(previousSentence([], 0)).toBe(0);
    });

    test("the sentence line is the sentence, held to a window", () => {
        expect(sentenceWindow(words, 1, 14)).toEqual({ start: 0, end: 3 });

        const long = readWords(Array.from({ length: 100 }, (_, i) => `w${i}`).join(" "));

        expect(sentenceWindow(long, 50, 5)).toEqual({ start: 45, end: 56 });
        expect(sentenceWindow([], 0, 5)).toEqual({ start: 0, end: 0 });
    });
});

describe("frames", () => {
    const words = readWords("One two three. Four five.");

    test("group words without crossing a sentence", () => {
        expect(buildFrames(words, 2)).toEqual([
            { start: 0, end: 2 },
            { start: 2, end: 3 },
            { start: 3, end: 5 },
        ]);
        expect(buildFrames([], 2)).toEqual([]);
    });

    test("every word is in exactly one frame, whatever the size", () => {
        for (const size of [1, 2, 3]) {
            const frames = buildFrames(words, size);

            words.forEach((_, index) => {
                const frame = frames[frameOfWord(frames, index)];

                expect(frame.start).toBeLessThanOrEqual(index);
                expect(frame.end).toBeGreaterThan(index);
            });
        }
    });
});

describe("splitAtFocus", () => {
    test("the focus letter moves right as words grow", () => {
        expect([1, 2, 5, 6, 9, 10, 13, 14, 30].map(focusLetter)).toEqual([
            0, 1, 1, 2, 2, 3, 3, 4, 4,
        ]);
    });

    test("punctuation does not push it", () => {
        expect(splitAtFocus(["“the"])).toEqual({ before: "“t", focus: "h", after: "e" });
        expect(splitAtFocus(["reading,"])).toEqual({ before: "re", focus: "a", after: "ding," });
    });

    test("a Bangla letter keeps its signs", () => {
        expect(splitAtFocus(["হিন্দি"])).toEqual({ before: "হি", focus: "ন্দি", after: "" });
    });

    test("several words focus on the middle one", () => {
        expect(splitAtFocus(["one", "two", "six"])).toEqual({
            before: "one t",
            focus: "w",
            after: "o six",
        });
    });

    test("a joining script is left whole", () => {
        expect(splitAtFocus(["كتاب"])).toEqual({ before: "كتاب", focus: "", after: "" });
    });

    test("symbols alone still show", () => {
        expect(splitAtFocus(["—"])).toEqual({ before: "", focus: "—", after: "" });
    });

    test("a longer word gets a smaller share of the stage", () => {
        const share = (word: string) =>
            Number(/([\d.]+)cqw/.exec(fitFontSize(splitAtFocus([word]), 3))?.[1]);

        expect(share("internationalisation")).toBeLessThan(share("word"));
    });
});
