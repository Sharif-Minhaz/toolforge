import { context2d, createCanvas, releaseCanvas } from "@/modules/tools/domain/canvas";
import { ownFace } from "@/modules/tools/domain/font-face";
import type { GlyphSample } from "../types";
import { BANGLA_BODY, SAMPLE_X_HEIGHT } from "./constants";
import { strokeWidthOf } from "./samples";
import { isBangla } from "./units";

/*
 * Letters from a handwriting typeface, in the same shape as letters from a
 * photo, so nothing after this file knows which it was given.
 */

/** Room on every side for a swash the font's own metrics do not admit to. */
const MARGIN = SAMPLE_X_HEIGHT * 2;

const PROBE_SIZE = 100;

type Face = {
    /** A CSS family list from `next/font`. */
    readonly family: string;
    /** The letter whose height sets the size, and how tall it has to come out. */
    readonly probe: string;
    readonly height: number;
};

function drawUnit(unit: string, family: string, size: number, thicken: number): GlyphSample | null {
    const ruler = createCanvas({ width: 1, height: 1 });
    const measure = ruler === null ? null : context2d(ruler);

    if (measure === null) {
        return null;
    }

    measure.font = `${size}px ${family}`;

    const box = measure.measureText(unit);

    releaseCanvas(ruler);

    const left = Math.ceil(box.actualBoundingBoxLeft) + MARGIN;
    const top = Math.ceil(box.actualBoundingBoxAscent) + MARGIN;
    const canvas = createCanvas({
        width: left + Math.ceil(box.actualBoundingBoxRight) + MARGIN,
        height: top + Math.ceil(box.actualBoundingBoxDescent) + MARGIN,
    });
    const context = canvas === null ? null : canvas.getContext("2d", { willReadFrequently: true });

    if (canvas === null || context === null) {
        return null;
    }

    context.font = `${size}px ${family}`;
    context.fillText(unit, left, top);

    if (thicken > 0) {
        context.lineWidth = thicken;
        context.lineJoin = "round";
        context.strokeText(unit, left, top);
    }

    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);

    releaseCanvas(canvas);

    return trimCoverage(data, width, height, top);
}

/** The alpha channel cut down to its ink. `null` for a letter that drew nothing. */
export function trimCoverage(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    baseline: number,
): GlyphSample | null {
    let left = width;
    let right = -1;
    let top = height;
    let bottom = -1;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (rgba[(y * width + x) * 4 + 3] > 24) {
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = y;
            }
        }
    }

    if (right === -1) {
        return null;
    }

    const size = { width: right - left + 1, height: bottom - top + 1 };
    const data = new Uint8ClampedArray(size.width * size.height);

    for (let y = 0; y < size.height; y += 1) {
        for (let x = 0; x < size.width; x += 1) {
            data[y * size.width + x] = rgba[((y + top) * width + x + left) * 4 + 3];
        }
    }

    return { ...size, data, ascent: baseline - top };
}

export type FontHand = {
    readonly glyphs: ReadonlyMap<string, GlyphSample>;
    /** Pen width of the letters, at the stored size. */
    readonly stroke: number | null;
};

/**
 * Draws each letter once, thickened to the reader's own pen when there is one.
 *
 * Waits for the faces first: canvas does not, and would draw the whole page in
 * the system font. Rejects when a face cannot be fetched.
 *
 * @param pen Stroke width to match, at the stored size, or `null` for the font's own.
 */
export async function loadFontHand(
    units: readonly string[],
    families: { readonly latin: string; readonly bangla: string },
    pen: number | null,
): Promise<FontHand> {
    const glyphs = new Map<string, GlyphSample>();
    const faces: readonly (Face & { readonly units: readonly string[] })[] = [
        {
            family: families.latin,
            probe: "x",
            height: SAMPLE_X_HEIGHT,
            units: units.filter((unit) => !isBangla(unit)),
        },
        {
            family: families.bangla,
            probe: "ক",
            height: SAMPLE_X_HEIGHT * BANGLA_BODY,
            units: units.filter(isBangla),
        },
    ];
    let stroke: number | null = null;

    for (const { family, probe, height, units: own } of faces) {
        if (own.length === 0) {
            continue;
        }

        await document.fonts.load(`${PROBE_SIZE}px ${ownFace(family)}`, probe + own.join(""));

        const ruler = drawUnit(probe, family, PROBE_SIZE, 0);

        if (ruler === null) {
            continue;
        }

        const size = (PROBE_SIZE * height) / ruler.ascent;
        const plain = own.flatMap((unit) => {
            const glyph = drawUnit(unit, family, size, 0);

            return glyph === null ? [] : [{ unit, glyph }];
        });
        const natural = strokeWidthOf(plain.map(({ glyph }) => glyph)) ?? 0;
        // A font can be thickened and not thinned.
        const thicken = pen === null ? 0 : Math.max(0, pen - natural);

        for (const { unit, glyph } of plain) {
            glyphs.set(
                unit,
                thicken < 0.5 ? glyph : (drawUnit(unit, family, size, thicken) ?? glyph),
            );
        }

        stroke ??= natural + thicken;
    }

    return { glyphs, stroke };
}
