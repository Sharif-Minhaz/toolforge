import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import sharp from "sharp";

import en from "@/messages/en.json";
import { DEFAULT_STYLE } from "@/modules/signature-generator/domain/constants";
import { buildSignatureFilename, buildSvg } from "@/modules/signature-generator/domain/export";
import { alphaOf, inkBounds } from "@/modules/signature-generator/domain/ink";
import { renderTyped } from "@/modules/signature-generator/domain/render";
import { flourishRibbon, strokeToRibbon } from "@/modules/signature-generator/domain/ribbon";
import { fontsFor, scriptOf, usableFont } from "@/modules/signature-generator/domain/script";
import { simplify, traceContours, traceToPath } from "@/modules/signature-generator/domain/trace";
import {
    FLOURISHES,
    LATIN_FONTS,
    SIGNATURE_FONTS,
    type PenPoint,
} from "@/modules/signature-generator/types";
import { signatureSearchParamsSchema } from "@/modules/signature-generator/validation/signature-options";
import { isLightColor } from "@/modules/tools/domain/readable-ink";
import {
    namespacesInSlice,
    namespacesUsedByClientComponents,
} from "@/modules/tools/tests/client-message-slice";

/** Draws an SVG with librsvg, which knows nothing about this code, and returns its alpha. */
async function rasterise(svg: string, width: number, height: number): Promise<Uint8ClampedArray> {
    const raw = await sharp(Buffer.from(svg))
        .resize(width, height, { fit: "fill" })
        .ensureAlpha()
        .raw()
        .toBuffer();

    return alphaOf(new Uint8ClampedArray(raw));
}

const svgOf = (body: string, width: number, height: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`;

describe("tracing, checked against another renderer", () => {
    const WIDTH = 300;
    const HEIGHT = 120;

    test.each([
        ["a disc", '<circle cx="80" cy="60" r="40"/>'],
        [
            "a ring, whose hole must stay a hole",
            '<circle cx="80" cy="60" r="38" fill="none" stroke="#000" stroke-width="9"/>',
        ],
        ["square corners", '<path d="M20 20H120V100H20Z M50 45H90V75H50Z" fill-rule="evenodd"/>'],
        [
            "a thin pen line",
            '<path d="M10 90C60 -20 110 160 160 40S260 20 290 80" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round"/>',
        ],
        [
            "ink touching every edge",
            `<path d="M0 0L${WIDTH} ${HEIGHT}" stroke="#000" stroke-width="30"/>`,
        ],
        ["two shapes meeting at a corner", '<path d="M40 20h40v40h-40zM80 60h40v40h-40z"/>'],
    ])("%s comes back the same", async (_, body) => {
        const before = await rasterise(svgOf(body, WIDTH, HEIGHT), WIDTH, HEIGHT);
        const after = await rasterise(
            buildSvg({
                path: traceToPath(before, WIDTH, HEIGHT),
                traced: { width: WIDTH, height: HEIGHT },
                scale: 1,
                ink: "#000000",
            }),
            WIDTH,
            HEIGHT,
        );
        let ink = 0;
        let off = 0;
        let worst = 0;

        before.forEach((value, index) => {
            const difference = Math.abs(value - after[index]);

            ink += value;
            off += difference;
            worst = Math.max(worst, difference);
        });

        // Edge pixels are most of a three-pixel line, so it sets the bound for all.
        expect(off / ink).toBeLessThan(0.05);
        // No pixel flips from ink to paper or back.
        expect(worst).toBeLessThan(160);
    });

    test("a smooth shape needs few points", async () => {
        const alpha = await rasterise(
            svgOf('<circle cx="80" cy="60" r="40"/>', 160, 120),
            160,
            120,
        );
        const [contour] = traceContours(alpha, 160, 120);

        expect(simplify(contour, 0.3).length).toBeLessThan(40);
        expect(contour.length).toBeGreaterThan(200);
    });

    test("no ink, no path", () => {
        expect(traceToPath(new Uint8ClampedArray(100), 10, 10)).toBe("");
    });
});

describe("inkBounds", () => {
    test("finds the box, and says when there is nothing to frame", () => {
        const data = new Uint8ClampedArray(10 * 8 * 4);

        expect(inkBounds({ data, width: 10, height: 8 })).toBeNull();

        data[(2 * 10 + 3) * 4 + 3] = 255;
        data[(5 * 10 + 7) * 4 + 3] = 255;
        // A trace of a smoothed edge does not widen the frame.
        data[3] = 2;

        expect(inkBounds({ data, width: 10, height: 8 })).toEqual({
            x: 3,
            y: 2,
            width: 5,
            height: 4,
        });
    });
});

describe("strokeToRibbon", () => {
    const line = (step: number, pressure: number | null = null): PenPoint[] =>
        Array.from({ length: 12 }, (_, index) => ({
            x: index * step,
            y: 0,
            time: index * 16,
            pressure,
        }));
    const thinnest = (points: PenPoint[]) =>
        Math.min(
            ...strokeToRibbon(points, 4)
                .slice(0, -1)
                .map((point) => point.width),
        );

    test("a fast line is thinner than a slow one", () => {
        expect(thinnest(line(60))).toBeLessThan(thinnest(line(4)));
    });

    test("a pen that feels pressure is believed over its speed", () => {
        const light = strokeToRibbon(line(60, 0.1), 4);
        const heavy = strokeToRibbon(line(60, 0.9), 4);

        expect(heavy[30].width).toBeGreaterThan(light[30].width * 2);
    });

    test("starts and ends where the pointer did, and a tap is a dot", () => {
        const ribbon = strokeToRibbon(line(10), 4);

        expect(ribbon[0]).toMatchObject({ x: 0, y: 0 });
        expect(ribbon.at(-1)).toMatchObject({ x: 110, y: 0 });
        expect(strokeToRibbon(line(10).slice(0, 1), 4)).toHaveLength(1);
        expect(strokeToRibbon([], 4)).toEqual([]);
    });
});

describe("flourishRibbon", () => {
    const box = { left: 100, right: 500, baseline: 200 };

    test.each(FLOURISHES.filter((flourish) => flourish !== "none"))(
        "%s is one unbroken line under the name",
        (flourish) => {
            const ribbon = flourishRibbon(flourish, box, 96);

            for (let index = 1; index < ribbon.length; index += 1) {
                const gap = Math.hypot(
                    ribbon[index].x - ribbon[index - 1].x,
                    ribbon[index].y - ribbon[index - 1].y,
                );

                expect(gap).toBeLessThan(30);
            }

            expect(Math.min(...ribbon.map((point) => point.y))).toBeGreaterThanOrEqual(200);
            expect(Math.min(...ribbon.map((point) => point.width))).toBeGreaterThan(0);
        },
    );

    test("none draws nothing", () => {
        expect(flourishRibbon("none", box, 96)).toEqual([]);
    });
});

describe("choosing a face", () => {
    test("reads the script a name is in", () => {
        expect(scriptOf("Olivia Hartman")).toBe("latin");
        expect(scriptOf("José Ångström")).toBe("latin");
        expect(scriptOf("মিনহাজ Rahman")).toBe("bengali");
        expect(scriptOf("Мария")).toBe("other");
        expect(scriptOf("")).toBe("latin");
    });

    test("never offers a Bangla name a face without Bangla letters", () => {
        expect(usableFont("mr-dafoe", "bengali")).toBe(fontsFor("bengali")[0]);
        expect(usableFont("atma", "bengali")).toBe("atma");
        expect(usableFont("atma", "latin")).toBe(fontsFor("latin")[0]);
    });
});

describe("the list of handwritings", () => {
    test("is long enough to find one that feels like yours", () => {
        expect(LATIN_FONTS.length).toBeGreaterThanOrEqual(50);
        expect(new Set(SIGNATURE_FONTS).size).toBe(SIGNATURE_FONTS.length);
    });

    // `next/font` runs only in the compiler, so the file is read and not imported.
    test("every tile is drawn in the typeface it is named after", async () => {
        const source = await Bun.file(
            join(import.meta.dir, "..", "components", "signature-fonts.ts"),
        ).text();
        const loaders = new Map(
            [...source.matchAll(/const (\w+) = (\w+)\(/g)].map(([, constant, loader]) => [
                constant,
                loader.replaceAll("_", " "),
            ]),
        );
        const faces = [...source.matchAll(/name: "([^"]+)",\s+family: (\w+)\.style\.fontFamily/g)];

        expect(faces).toHaveLength(SIGNATURE_FONTS.length);

        for (const [, name, constant] of faces) {
            expect(loaders.get(constant)).toBe(name);
        }
    });
});

describe("files and links", () => {
    test("names the file after the person, in their own letters", () => {
        expect(buildSignatureFilename("Olivia Hartman", "png")).toBe(
            "signature-olivia-hartman.png",
        );
        expect(buildSignatureFilename("J. R. Smith", "svg")).toBe("signature-j.-r.-smith.svg");
        expect(buildSignatureFilename("মিনহাজ", "svg")).toBe("signature-মিনহাজ.svg");
        expect(buildSignatureFilename(" ", "png")).toBe("signature.png");
    });

    test("a colour that is not a colour never reaches the SVG", () => {
        const svg = buildSvg({
            path: "M0 0Z",
            traced: { width: 400, height: 100 },
            scale: 4,
            ink: '"><script>',
        });

        expect(svg).not.toContain("script");
        expect(svg).toContain('width="100" height="25" viewBox="0 0 400 100"');
    });

    test("each link field degrades on its own", () => {
        expect(
            signatureSearchParamsSchema.parse({ mode: "x", name: " Ana ", font: "caveat" }),
        ).toEqual({ mode: undefined, name: "Ana", font: "caveat" });
        expect(signatureSearchParamsSchema.parse({ name: "a".repeat(99) }).name).toBeUndefined();
    });
});

describe("isLightColor", () => {
    test("picks the side black text reads better on", () => {
        expect(["#ffffff", "#facc15", "#22c55e"].map(isLightColor)).toEqual([true, true, true]);
        expect(["#000000", "#1e3a8a", "#7c3aed", "oops"].map(isLightColor)).toEqual([
            false,
            false,
            false,
            false,
        ]);
    });
});

describe("waiting for the typeface", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "document");

    afterEach(() => {
        if (previous === undefined) {
            Reflect.deleteProperty(globalThis, "document");
        } else {
            Object.defineProperty(globalThis, "document", previous);
        }
    });

    test("is not failed by a device that has no Arial", async () => {
        const asked: string[] = [];

        // Rejects as a browser does when any face in the list cannot be loaded.
        Object.defineProperty(globalThis, "document", {
            configurable: true,
            value: {
                fonts: {
                    load(font: string) {
                        asked.push(font);

                        return font.includes("Fallback")
                            ? Promise.reject(new Error("A network error occurred."))
                            : Promise.resolve([]);
                    },
                },
                createElement: () => ({ width: 0, height: 0, getContext: () => null }),
            },
        });

        await renderTyped(
            "Amina",
            DEFAULT_STYLE,
            "'Great Vibes', 'Great Vibes Fallback'",
            "#111827",
            1,
        );

        expect(asked).toHaveLength(1);
        expect(asked[0]).toEndWith("px 'Great Vibes'");
    });
});

describe("the client message slice", () => {
    test("carries every namespace a client component asks for", () => {
        const used = namespacesUsedByClientComponents(
            join(import.meta.dir, "..", "components"),
            "signatureGenerator",
        );
        const shipped = namespacesInSlice("signatureGenerator");

        expect(used.length).toBeGreaterThan(1);
        expect(used.filter((name) => !shipped.includes(name))).toEqual([]);
        expect(
            shipped.filter((name) => !Object.keys(en.signatureGenerator).includes(name)),
        ).toEqual([]);
    });
});
