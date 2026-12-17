import { describe, expect, test } from "bun:test";

import { insertBlock, parseDocument } from "../domain/document";
import { languageOf, TEMPLATES, templateText } from "../domain/templates";
import { CHART_KINDS, WRITING_LANGUAGES } from "../types";

describe("the ready-made blocks", () => {
    for (const language of WRITING_LANGUAGES) {
        test(`${language}: every one reads back without a problem`, () => {
            for (const name of [...TEMPLATES, "example"] as const) {
                expect({
                    name,
                    problems: parseDocument(templateText(name, language)).problems,
                }).toEqual({ name, problems: [] });
            }
        });

        test(`${language}: each button adds the chart it names`, () => {
            for (const chart of CHART_KINDS) {
                expect(parseDocument(templateText(chart, language)).blocks).toMatchObject([
                    { kind: "chart", chart, banglaDigits: language === "ben" },
                ]);
            }

            expect(parseDocument(templateText("table", language)).blocks).toMatchObject([
                { kind: "table", hasHeader: true },
            ]);
        });
    }

    test("Bangla ones hold no English letter and no 0–9", () => {
        for (const name of [...TEMPLATES, "example"] as const) {
            const written = templateText(name, "ben").replace(/```\w*/g, "");

            expect({ name, latin: written.match(/[A-Za-z0-9]/g) }).toEqual({ name, latin: null });
        }
    });
});

describe("languageOf", () => {
    test("the text decides first, then the photo, then the site", () => {
        expect(languageOf("আমার নাম", ["a", "b"], "eng")).toBe("ben");
        expect(languageOf("my name", ["ক"], "ben")).toBe("eng");
        expect(languageOf("", ["ক", "া", "ল"], "eng")).toBe("ben");
        expect(languageOf(" 12 ", [], "ben")).toBe("ben");
        expect(languageOf("", [], "eng")).toBe("eng");
    });

    test("one English name does not make Bangla text English", () => {
        expect(languageOf("অনলাইনে সহজে বাংলা লিখতে BanglaText ব্যবহার করুন", [], "eng")).toBe(
            "ben",
        );
    });
});

describe("insertBlock", () => {
    const block = "| a | b |";

    test("into an empty box", () => {
        expect(insertBlock("", 0, block)).toEqual({ text: "| a | b |\n", caret: 10 });
    });

    test("after the line the caret is on, never inside it", () => {
        expect(insertBlock("one two\nthree", 3, block).text).toBe("one two\n\n| a | b |\n\nthree");
    });

    test("puts the caret after the block", () => {
        const { text, caret } = insertBlock("one\n\nthree", 1, block);

        expect(text.slice(0, caret)).toBe("one\n\n| a | b |\n");
    });

    test("after a chart or a table the caret is inside", () => {
        const chart = "```pie Tea\nA: 1\nB: 2\n```";

        expect(insertBlock(`${chart}\nend`, 14, block).text).toBe(`${chart}\n\n${block}\n\nend`);
        expect(insertBlock("| x |\n| y |\nend", 2, block).text).toBe(
            `| x |\n| y |\n\n${block}\n\nend`,
        );
    });

    test("two in a row stay two blocks", () => {
        const first = insertBlock("", 0, block);
        const second = insertBlock(first.text, first.caret, block);

        expect(
            parseDocument(second.text).blocks.filter(({ kind }) => kind === "table"),
        ).toHaveLength(2);
    });
});
