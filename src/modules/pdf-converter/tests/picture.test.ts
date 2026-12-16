import { describe, expect, test } from "bun:test";

import {
    DEFAULT_PDF_OPTIONS,
    MAX_PDF_PICTURE_PIXELS,
} from "@/modules/pdf-converter/domain/constants";
import { appliesTo, describeDocument } from "@/modules/pdf-converter/domain/convert";
import { convertFile } from "@/modules/pdf-converter/domain/convert-file";
import { renderPdfBytes } from "@/modules/pdf-converter/domain/engine";
import { padPaletteAlpha } from "@/modules/pdf-converter/domain/png-alpha";
import { preparePdf } from "@/modules/pdf-converter/domain/prepare";
import type { PictureRedraw } from "@/modules/pdf-converter/domain/read-picture";
import { redrawnSize } from "@/modules/pdf-converter/domain/redraw-picture";
import { buildDocDefinition } from "@/modules/pdf-converter/domain/render";
import { convertsWithoutBrowser } from "@/modules/pdf-converter/domain/source-format";
import type { PdfConverterOptions, SourceDocument } from "@/modules/pdf-converter/types";

import * as fixtures from "./picture-fixtures";

/** A PNG whose header claims this size, which is all the reader and the layout go by. */
function pngSized(width: number, height: number): Uint8Array {
    const png = fixtures.PNG.slice();
    const header = new DataView(png.buffer);

    header.setUint32(16, width);
    header.setUint32(20, height);

    return png;
}

async function read(filename: string, bytes: Uint8Array, redrawPicture?: PictureRedraw) {
    return convertFile({
        filename,
        bytes: new Uint8Array(bytes),
        options: DEFAULT_PDF_OPTIONS,
        redrawPicture,
    });
}

async function pictureOf(filename: string, bytes: Uint8Array, redraw?: PictureRedraw) {
    const result = await read(filename, bytes, redraw);

    if (!result.ok || result.document.layout !== "picture") {
        throw new Error(`expected a picture, got ${result.ok ? "a document" : result.reason}`);
    }

    return { ...result, document: result.document };
}

function placed(document: SourceDocument, options: Partial<PdfConverterOptions> = {}) {
    const definition = buildDocDefinition(document, { ...DEFAULT_PDF_OPTIONS, ...options });
    const [image] = definition.content as unknown as [
        { fit: [number, number]; absolutePosition: { x: number; y: number } },
    ];

    return { definition, image, page: definition.pageSize as { width: number; height: number } };
}

describe("reading a picture", () => {
    test("a PNG and a JPEG go in byte for byte", async () => {
        for (const [name, bytes] of [
            ["a.png", fixtures.PNG],
            ["a.jpg", fixtures.JPEG],
        ] as const) {
            const { document, format } = await pictureOf(name, bytes);

            expect(format).toBe("image");
            expect(document.size).toEqual({ width: 40, height: 30 });
            expect(document.image.dataUri).toEndWith(Buffer.from(bytes).toString("base64"));
        }
    });

    test("the bytes decide the format, not the name", async () => {
        for (const name of ["wrong.png", "Screenshot_2026-12-11_a23b203fd3aafc6dcb84e"]) {
            const { document } = await pictureOf(name, fixtures.JPEG);

            expect(document.image.dataUri).toStartWith("data:image/jpeg;base64,");
        }
    });

    test("a photo stored on its side reports its upright size", async () => {
        const { document } = await pictureOf("phone.jpg", fixtures.JPEG_ON_ITS_SIDE);

        expect(document.size).toEqual({ width: 30, height: 40 });
    });

    test("anything else is redrawn where there is a browser, and named where there is not", async () => {
        const webp = fixtures.WEBP;
        const asked: string[] = [];

        const { document } = await pictureOf("a.webp", webp, async (_, format) => {
            asked.push(format);

            return { bytes: fixtures.PNG, format: "png" };
        });

        expect(asked).toEqual(["webp"]);
        expect(document.image.dataUri).toStartWith("data:image/png;base64,");
        expect(await read("a.webp", webp)).toEqual({ ok: false, reason: "unsupported_picture" });
        expect(await read("a.webp", webp, async () => null)).toEqual({
            ok: false,
            reason: "unsupported_picture",
        });
    });

    test("a picture that would unpack to gigabytes is refused before it is", async () => {
        const png = pngSized(10_000, MAX_PDF_PICTURE_PIXELS / 10_000 + 1);

        expect(await read("bomb.png", png)).toEqual({ ok: false, reason: "too_many_pixels" });
    });

    test("a name that promises a picture and bytes that are not one", async () => {
        const text = new TextEncoder().encode("BMW is not a bitmap");

        expect(await read("a.png", text)).toEqual({ ok: false, reason: "malformed_source" });
        expect(await read("a.unknown", text)).toEqual({ ok: false, reason: "unknown_format" });
    });

    test("the bots and the MCP endpoint are offered only what they can read", () => {
        expect(["a.png", "a.JPG", "a.docx", "a.md"].every(convertsWithoutBrowser)).toBe(true);
        expect(["a.webp", "a.svg", "a.heic", "a.zip"].some(convertsWithoutBrowser)).toBe(false);
    });
});

describe("the page it lands on", () => {
    test("turns to match the picture, unless told otherwise", async () => {
        const wide = (await pictureOf("w.png", pngSized(800, 200))).document;
        const tall = (await pictureOf("t.png", pngSized(200, 800))).document;

        expect(placed(wide).page.width).toBeGreaterThan(placed(wide).page.height);
        expect(placed(tall).page.height).toBeGreaterThan(placed(tall).page.width);

        const forced = placed(wide, { orientation: "portrait" }).page;

        expect(forced.height).toBeGreaterThan(forced.width);
    });

    test("a large picture fills the margins, a small one keeps its size, both centred", async () => {
        for (const [width, height, fills] of [
            [4000, 3000, true],
            [64, 64, false],
        ] as const) {
            const { document } = await pictureOf("a.png", pngSized(width, height));
            const { image, page } = placed(document);
            const [w, h] = image.fit;

            expect(w / h).toBeCloseTo(width / height, 3);
            expect(image.absolutePosition.x * 2 + w).toBeCloseTo(page.width, 1);
            expect(image.absolutePosition.y * 2 + h).toBeCloseTo(page.height, 1);
            expect(w <= page.width - 112 + 0.01 && h <= page.height - 112 + 0.01).toBe(true);

            if (!fills) {
                expect(w).toBe(48);
            }
        }
    });

    test("the engine writes one page for every kind of PNG and JPEG", async () => {
        for (const bytes of [
            fixtures.PNG_ALPHA,
            fixtures.PNG_INTERLACED,
            fixtures.PNG_PALETTE,
            fixtures.PNG_PALETTE_256,
            fixtures.JPEG_CMYK,
            fixtures.JPEG_ON_ITS_SIDE,
        ]) {
            const { document } = await pictureOf("a.png", bytes);
            const rendered = await renderPdfBytes(
                preparePdf({
                    document,
                    options: DEFAULT_PDF_OPTIONS,
                    sourceFilename: "a.png",
                    generatedAt: new Date(0),
                }),
                () => Promise.reject(new Error("a picture needs no font pack")),
            );

            expect(rendered.ok).toBe(true);

            if (rendered.ok) {
                const text = Buffer.from(rendered.bytes).toString("latin1");

                expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
            }
        }
    });
});

describe("what the panel does with one", () => {
    test("only the page itself can be set", () => {
        const set = (Object.keys(DEFAULT_PDF_OPTIONS) as (keyof PdfConverterOptions)[]).filter(
            (option) => appliesTo(option, "image"),
        );

        expect(set).toEqual(["pageSize", "orientation", "margin"]);
    });

    test("the summary counts one picture and no words", async () => {
        const { document } = await pictureOf("a.png", fixtures.PNG);

        expect(describeDocument(document)).toEqual({
            layout: "picture",
            units: 1,
            words: 0,
            tables: 0,
            images: 1,
        });
    });
});

describe("padPaletteAlpha", () => {
    test("completes a full palette's list with solid, and touches nothing else", () => {
        const png = Buffer.from(fixtures.PNG_PALETTE_256);
        const padded = Buffer.from(padPaletteAlpha(fixtures.PNG_PALETTE_256));
        const list = png.indexOf("tRNS") + 4;
        const listed = png.readUInt32BE(list - 8);

        expect(png.readUInt32BE(png.indexOf("PLTE") - 4)).toBe(768);
        expect(listed).toBe(255);
        expect(padded.readUInt32BE(list - 8)).toBe(256);

        // The same opacities, then one more that says solid, which is what its absence meant.
        expect(padded.subarray(list, list + listed)).toEqual(png.subarray(list, list + listed));
        expect(padded[list + listed]).toBe(255);

        // Past the list's own checksum, and before its length, every byte is the original.
        expect(padded.subarray(0, list - 8)).toEqual(png.subarray(0, list - 8));
        expect(padded.subarray(list + 256 + 4)).toEqual(png.subarray(list + listed + 4));
    });

    test("a smaller palette is left alone", () => {
        expect(padPaletteAlpha(fixtures.PNG_PALETTE_32)).toBe(fixtures.PNG_PALETTE_32);
    });

    test("leaves every other picture alone", () => {
        expect(padPaletteAlpha(fixtures.PNG)).toBe(fixtures.PNG);
        expect(padPaletteAlpha(fixtures.JPEG)).toBe(fixtures.JPEG);
    });
});

describe("redrawnSize", () => {
    test("keeps a photo's pixels, up to what Safari will draw", () => {
        expect(redrawnSize({ width: 4000, height: 3000 }, false)).toEqual({
            width: 4000,
            height: 3000,
        });

        const capped = redrawnSize({ width: 8000, height: 6000 }, false);

        expect((capped?.width ?? 0) * (capped?.height ?? 0)).toBeLessThanOrEqual(16_000_000);
    });

    test("enlarges a drawing, and refuses one with no size", () => {
        expect(redrawnSize({ width: 24, height: 12 }, true)).toEqual({ width: 2400, height: 1200 });
        expect(redrawnSize({ width: 0, height: 0 }, true)).toBeNull();
    });
});
