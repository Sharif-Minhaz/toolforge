import { describe, expect, test } from "bun:test";

import { axisTicks, writeNumber } from "../domain/chart";
import { MAX_SLICES } from "../domain/constants";
import { parseDocument, readNumber } from "../domain/document";
import { unitsOf } from "../domain/text-units";
import { hasHeadline, isBangla, splitUnits } from "../domain/units";

const fence = (head: string, ...rows: string[]) => ["```" + head, ...rows, "```"].join("\n");

describe("parseDocument", () => {
    test("plain lines, a heading, a bullet and gaps", () => {
        expect(parseDocument("# Title\nfirst\n\n- item\n\n").blocks).toEqual([
            { kind: "heading", text: "Title" },
            { kind: "text", text: "first" },
            { kind: "blank" },
            { kind: "bullet", text: "item" },
        ]);
    });

    test("a table, with short rows filled in", () => {
        expect(parseDocument("| a | b |\n|---|:-:|\n| 1 |\n| 2 | 3 |").blocks).toEqual([
            {
                kind: "table",
                hasHeader: true,
                rows: [
                    ["a", "b"],
                    ["1", ""],
                    ["2", "3"],
                ],
            },
        ]);
    });

    test("a chart, its title and its values", () => {
        expect(
            parseDocument(fence("pie Time spent", "Tea: 10", "", "At 10:30: 5.5%")).blocks,
        ).toEqual([
            {
                kind: "chart",
                chart: "pie",
                title: "Time spent",
                banglaDigits: false,
                points: [
                    { label: "Tea", value: 10 },
                    { label: "At 10:30", value: 5.5 },
                ],
            },
        ]);
    });

    test("Bangla digits are values, and the axis follows them", () => {
        expect(parseDocument(fence("bar", "আষাঢ়: ৩,২০০")).blocks[0]).toMatchObject({
            banglaDigits: true,
            points: [{ label: "আষাঢ়", value: 3200 }],
        });
    });

    test("Bangla names put the axis in Bangla digits, whichever were typed", () => {
        expect(parseDocument(fence("bar", "চা: 4")).blocks[0]).toMatchObject({
            banglaDigits: true,
        });
        expect(parseDocument(fence("bar বৃষ্টি", "A: 4")).blocks[0]).toMatchObject({
            banglaDigits: true,
        });
    });

    test.each([
        [fence("pie", "Tea 10"), "chart_bad_row", 2],
        [fence("bar", "Tea: 1", "Milk: lots"), "chart_bad_number", 3],
        [fence("scatter", "tall: 3"), "chart_bad_number", 2],
        [fence("pie", "Tea: -1"), "chart_negative", 2],
        [fence("pie", "Tea: 0"), "chart_nothing_to_share", 1],
        [fence("line"), "chart_empty", 1],
        ["text\n```pie\nTea: 1", "chart_unclosed", 2],
        ["|1|2|3|4|5|6|7|8|9|", "table_too_wide", 1],
        [
            fence("pie", ...Array.from({ length: MAX_SLICES + 1 }, (_, at) => `s${at}: 1`)),
            "chart_too_many",
            MAX_SLICES + 2,
        ],
    ] as const)("%p is refused by name, with its line", (text, reason, line) => {
        expect(parseDocument(text).problems).toEqual([{ reason, line }]);
    });

    test("a fence that names no chart is ordinary text", () => {
        expect(parseDocument("```js\nx\n```")).toMatchObject({
            problems: [],
            blocks: [{ kind: "text" }, { kind: "text" }, { kind: "text" }],
        });
    });
});

describe("numbers", () => {
    test("read in either digits", () => {
        expect(readNumber(" 1,250.5 ")).toBe(1250.5);
        expect(readNumber("১২.৫")).toBe(12.5);
        expect(readNumber("−4")).toBe(-4);
        expect(readNumber("12 apples")).toBeNull();
        expect(readNumber("")).toBeNull();
    });

    test("axis steps are round and cover the values", () => {
        expect(axisTicks([112, 148, 96])).toEqual([0, 50, 100, 150]);
        expect(axisTicks([-20, 35])).toEqual([-20, 0, 20, 40]);
        expect(axisTicks([0.1, 0.3])).toEqual([0, 0.1, 0.2, 0.3]);
        expect(axisTicks([0]).at(-1)).toBe(1);
        expect(axisTicks([150, 181], false)[0]).toBe(150);
    });

    test("written without rounding noise", () => {
        expect(writeNumber(0.1 + 0.2, false)).toBe("0.3");
        expect(writeNumber(1250, true)).toBe("১২৫০");
    });
});

describe("units", () => {
    test("Bangla letters keep their marks", () => {
        expect(splitUnits("ক্ষিরোদ a1")).toEqual(["ক্ষি", "রো", "দ", "a", "1"]);
    });

    test("the danda is Bangla", () => {
        expect(isBangla("।")).toBe(true);
        expect(isBangla("x")).toBe(false);
    });

    test("open-topped letters have no headline", () => {
        expect(["ক", "মা", "ও", "গ", "৫", "a"].map(hasHeadline)).toEqual([
            true,
            true,
            false,
            false,
            false,
            false,
        ]);
    });

    test("a chart's own digits are counted among the letters needed", () => {
        const units = unitsOf(parseDocument(fence("bar Rain", "Jan: ৪")).blocks);

        expect(units).toContain("০");
        expect(units).toContain("R");
        expect(new Set(units).size).toBe(units.length);
    });
});
