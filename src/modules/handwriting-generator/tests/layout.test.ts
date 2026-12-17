import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { getDocumentProxy } from "unpdf";

import { DEFAULT_OPTIONS, MAX_PAGES, SAMPLE_X_HEIGHT } from "../domain/constants";
import { parseDocument } from "../domain/document";
import { buildScanPdf } from "../domain/export-pdf";
import { trimCoverage } from "../domain/font-hand";
import { layoutDocument, pageGeometry, shrinkColumns } from "../domain/layout";
import { layOnPaper } from "../domain/paper";
import { inkPage } from "../domain/raster";
import { tuck } from "../domain/spacing";
import type { GlyphSample, PageInk } from "../types";
import { blockSample } from "./fixtures";

const ONE = [blockSample()];
const THREE = [blockSample(255), blockSample(250), blockSample(245)];

type WriteOptions = {
    seed?: string;
    glyphs?: (unit: string) => readonly GlyphSample[];
    variation?: number;
};

const write = (
    text: string,
    { seed = "a", glyphs = () => ONE, variation = 45 }: WriteOptions = {},
) =>
    layoutDocument({
        blocks: parseDocument(text).blocks,
        options: { ...DEFAULT_OPTIONS, variation },
        glyphs,
        stroke: 4,
        seed,
    });

const geometry = pageGeometry(DEFAULT_OPTIONS);

/** Every point of a page is on the page, whatever was asked for. */
function expectOnPage({ stamps, strokes }: PageInk) {
    for (const stamp of stamps) {
        expect(stamp.x).toBeGreaterThan(0);
        expect(stamp.x + (stamp.sample.width / SAMPLE_X_HEIGHT) * stamp.size).toBeLessThan(
            geometry.width,
        );
        expect(stamp.baseline).toBeLessThan(geometry.height);
    }

    for (const { x, y } of strokes.flatMap((stroke) => stroke.points)) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        expect(x > 0 && x < geometry.width && y > 0 && y < geometry.height).toBe(true);
    }
}

describe("layoutDocument", () => {
    test("the same seed writes the same page, another seed another one", () => {
        expect(write("hello world")).toEqual(write("hello world"));
        expect(write("hello world", { seed: "b" })).not.toEqual(write("hello world"));
    });

    test("no two copies of a letter are alike, and none repeats the version before it", () => {
        const { stamps } = write("a".repeat(30), { glyphs: () => THREE }).pages[0];

        for (const [index, stamp] of stamps.entries()) {
            const before = stamps[index - 1];

            if (before !== undefined) {
                expect(stamp.sample).not.toBe(before.sample);
                expect(stamp.rotation).not.toBe(before.rotation);
            }
        }

        expect(new Set(stamps.map((stamp) => stamp.sample)).size).toBe(3);
    });

    test("no variation writes a steady hand", () => {
        const { stamps } = write("aaaa", { variation: 0 }).pages[0];

        expect(new Set(stamps.map((stamp) => stamp.size)).size).toBe(1);
        expect(stamps.every((stamp) => Math.abs(stamp.rotation) === 0)).toBe(true);
    });

    test("wraps inside the margins, long words included", () => {
        const { pages } = write(`${"word ".repeat(80)}${"x".repeat(400)}`);

        for (const stamp of pages.flatMap((page) => page.stamps)) {
            expect(stamp.x).toBeGreaterThan(geometry.left - 10);
            expect(stamp.x).toBeLessThan(geometry.right + DEFAULT_OPTIONS.letterSize);
        }
    });

    test("turns the page, and stops at the last one", () => {
        expect(write("line\n".repeat(geometry.lines + 3)).pages).toHaveLength(2);

        const endless = write("line\n".repeat(geometry.lines * (MAX_PAGES + 2)));

        expect(endless.pages).toHaveLength(MAX_PAGES);
        expect(endless.cut).toBe(true);
    });

    test("names the letters nobody can write and leaves them out", () => {
        const { missing, pages } = write("a☂b", {
            glyphs: (unit) => (unit === "☂" ? [] : ONE),
        });

        expect(missing).toEqual(["☂"]);
        expect(pages[0].stamps).toHaveLength(2);
    });

    test("draws the headline over a Bangla word in one stroke, broken by open letters", () => {
        expect(write("কমল").pages[0].strokes).toHaveLength(1);
        expect(write("কগক").pages[0].strokes).toHaveLength(2);
        expect(write("abc").pages[0].strokes).toHaveLength(0);
    });

    test.each(["pie", "doughnut", "bar", "line", "area", "scatter"])(
        "%s stays on the page",
        (kind) => {
            const rows = [3, 9, 7.5, 14].map((value, index) => `${index + 1}: ${value}`);
            const { pages } = write(["```" + `${kind} A title`, ...rows, "```"].join("\n"));

            expect(pages[0].strokes.length).toBeGreaterThan(4);
            expectOnPage(pages[0]);
        },
    );

    test.each(["pie", "bar", "line", "area", "scatter"])("%s takes a single point", (kind) => {
        const { pages } = write("```" + `${kind}\n5: 5\n` + "```");

        expectOnPage(pages[0]);
    });

    test("a chart that does not fit starts the next page whole", () => {
        const text = `${"line\n".repeat(geometry.lines - 4)}${"```"}pie\na: 1\nb: 2\n${"```"}`;

        expect(write(text).pages).toHaveLength(2);
    });

    test("a wide table is squeezed onto the page", () => {
        const cell = "several words that need room";
        const { pages } = write(`| ${Array(6).fill(cell).join(" | ")} |`);

        expectOnPage(pages[0]);
    });
});

test("shrinkColumns takes from the wide columns only", () => {
    expect(shrinkColumns([100, 500, 700], 700)).toEqual([100, 300, 300]);
    expect(shrinkColumns([100, 100], 700)).toEqual([100, 100]);
});

test("tuck slides a tail under the letter before it", () => {
    const tall: GlyphSample = blockSample();
    // Ink only at the far right above the line, and at the far left below it.
    const tailed: GlyphSample = {
        ...blockSample(0, 24),
        height: 54,
        data: new Uint8ClampedArray(24 * 54),
    };

    for (let y = 0; y < 54; y += 1) {
        tailed.data[y * 24 + (y < 48 ? 20 : 0)] = 255;
    }

    expect(tuck(tall, tall)).toBe(0);
    expect(tuck(tall, tailed)).toBeGreaterThan(0.1);
});

test("trimCoverage keeps the writing line", () => {
    const rgba = new Uint8ClampedArray(10 * 10 * 4);

    rgba[(4 * 10 + 3) * 4 + 3] = 255;
    rgba[(7 * 10 + 5) * 4 + 3] = 255;

    expect(trimCoverage(rgba, 10, 10, 7)).toMatchObject({ width: 3, height: 4, ascent: 3 });
    expect(trimCoverage(new Uint8ClampedArray(400), 10, 10, 7)).toBeNull();
});

describe("the page", () => {
    const { pages } = write("hello");
    const ink = inkPage(pages[0], geometry, 0.5);
    const paint = (strength: number, paper: "plain" | "ruled" = "plain") =>
        layOnPaper({ ink, colour: [0, 0, 200], paper, geometry, scale: 0.5, strength, seed: "a" });

    test("ink lands where the letters were placed", () => {
        const { x, baseline, size } = pages[0].stamps[0];
        const at =
            Math.round((baseline - size / 2) * 0.5) * ink.width +
            Math.round((x + size * 0.3) * 0.5);

        expect(ink.data[at]).toBeGreaterThan(200);
        expect(ink.data[0]).toBe(0);
    });

    test("without the scan look, bare paper is one flat colour", () => {
        const page = paint(0);

        expect([...page.slice(0, 4)]).toEqual([...page.slice(-4)]);
    });

    test("the scan look bends and shades the sheet, the same way every time", () => {
        const page = paint(1);
        const shades = new Set<number>();

        for (let at = 0; at < page.length; at += 4 * 997) {
            shades.add(page[at]);
        }

        expect(shades.size).toBeGreaterThan(15);
        expect(paint(1)).toEqual(page);
    });

    test("ruled paper has lines plain paper has not", () => {
        expect(paint(0, "ruled")).not.toEqual(paint(0));
    });
});

test("the PDF is read back with one page per sheet, at paper size", async () => {
    const picture = await sharp({
        create: { width: 124, height: 175, channels: 3, background: "#fff" },
    })
        .jpeg()
        .toBuffer();
    const uri = `data:image/jpeg;base64,${picture.toString("base64")}`;
    const bytes = await buildScanPdf([uri, uri, uri], "a4");
    const document = await getDocumentProxy(bytes);
    const [, , right, top] = (await document.getPage(1)).view;

    expect(document.numPages).toBe(3);
    // A4 is 595.28 × 841.89 points.
    expect(Math.abs(right - 595.28)).toBeLessThan(0.6);
    expect(Math.abs(top - 841.89)).toBeLessThan(0.6);
});
