import { describe, expect, test } from "bun:test";
import sharp from "sharp";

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

/** Pictures come from libvips, which is not this code and not the engine's reader either. */
function canvas(width: number, height: number) {
    return sharp({ create: { width, height, channels: 3, background: "#3366cc" } });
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
            ["a.png", await canvas(40, 30).png().toBuffer()],
            ["a.jpg", await canvas(40, 30).jpeg().toBuffer()],
        ] as const) {
            const { document, format } = await pictureOf(name, bytes);

            expect(format).toBe("image");
            expect(document.size).toEqual({ width: 40, height: 30 });
            expect(document.image.dataUri).toEndWith(bytes.toString("base64"));
        }
    });

    test("the bytes decide the format, not the name", async () => {
        const jpeg = await canvas(40, 30).jpeg().toBuffer();

        for (const name of ["wrong.png", "Screenshot_2026-12-11_a23b203fd3aafc6dcb84e"]) {
            const { document } = await pictureOf(name, jpeg);

            expect(document.image.dataUri).toStartWith("data:image/jpeg;base64,");
        }
    });

    test("a photo stored on its side reports its upright size", async () => {
        const photo = await canvas(400, 300).withMetadata({ orientation: 6 }).jpeg().toBuffer();

        expect((await pictureOf("phone.jpg", photo)).document.size).toEqual({
            width: 300,
            height: 400,
        });
    });

    test("anything else is redrawn where there is a browser, and named where there is not", async () => {
        const webp = await canvas(40, 30).webp().toBuffer();
        const png = await canvas(40, 30).png().toBuffer();
        const asked: string[] = [];

        const { document } = await pictureOf("a.webp", webp, async (_, format) => {
            asked.push(format);

            return { bytes: new Uint8Array(png), format: "png" };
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
        const png = new Uint8Array(await canvas(1, 1).png().toBuffer());
        const view = new DataView(png.buffer);

        view.setUint32(16, 10_000);
        view.setUint32(20, MAX_PDF_PICTURE_PIXELS / 10_000 + 1);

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
        const wide = (await pictureOf("w.png", await canvas(800, 200).png().toBuffer())).document;
        const tall = (await pictureOf("t.png", await canvas(200, 800).png().toBuffer())).document;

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
            const { document } = await pictureOf(
                "a.png",
                await canvas(width, height).png().toBuffer(),
            );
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
        const raw = canvas(300, 200).ensureAlpha(0.5);

        for (const bytes of [
            await raw.clone().png().toBuffer(),
            await raw.clone().png({ progressive: true }).toBuffer(),
            await raw.clone().png({ palette: true }).toBuffer(),
            await canvas(300, 200).toColourspace("cmyk").jpeg().toBuffer(),
            await canvas(300, 200).withMetadata({ orientation: 8 }).jpeg().toBuffer(),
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
        const { document } = await pictureOf("a.png", await canvas(9, 9).png().toBuffer());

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
    /** Noise, so libvips has a use for as many colours as it is allowed. */
    const palette = (colours: number) => {
        let seed = 1;
        const noise = Buffer.from(
            Array.from({ length: 64 * 64 * 4 }, () => {
                seed = (seed * 48_271) % 2_147_483_647;

                return seed % 256;
            }),
        );

        return sharp(noise, { raw: { width: 64, height: 64, channels: 4 } })
            .png({ palette: true, colours, dither: 0 })
            .toBuffer();
    };

    test("completes a full palette and changes no pixel", async () => {
        const png = await palette(256);
        const listed = png.readUInt32BE(png.indexOf("tRNS") - 4);
        const padded = Buffer.from(padPaletteAlpha(new Uint8Array(png)));

        expect(png.readUInt32BE(png.indexOf("PLTE") - 4)).toBe(768);
        expect(listed).toBeLessThanOrEqual(256);
        expect(padded.readUInt32BE(padded.indexOf("tRNS") - 4)).toBe(256);
        expect(await sharp(padded).raw().toBuffer()).toEqual(await sharp(png).raw().toBuffer());
    });

    test("a smaller palette is left alone", async () => {
        const png = new Uint8Array(await palette(32));

        expect(padPaletteAlpha(png)).toBe(png);
    });

    test("leaves every other picture alone", async () => {
        const png = new Uint8Array(await canvas(4, 4).png().toBuffer());
        const jpeg = new Uint8Array(await canvas(4, 4).jpeg().toBuffer());

        expect(padPaletteAlpha(png)).toBe(png);
        expect(padPaletteAlpha(jpeg)).toBe(jpeg);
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
