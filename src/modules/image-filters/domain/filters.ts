import { DEFAULT_COLORS } from "./colors";
import { GRAIN_SEED, POSTERIZE_LEVELS, THRESHOLD_CUTOFF } from "./constants";
import { LOOKS } from "./looks";
import * as spatial from "./spatial";
import type { FilterColors, FilterId, FilterSource, Rgb } from "../types";

/**
 * The pixel maths behind every look.
 *
 * Pure functions over a plain RGBA byte array — no canvas, no `ImageData` — so
 * `bun test` can assert exact bytes. The colour matrices are the ones the W3C
 * Filter Effects specification publishes for `grayscale(1)`, `sepia(1)` and
 * `hue-rotate()`, so those names here mean what they mean in CSS rather than a
 * weighting somebody remembered.
 *
 * Alpha is never touched. Canvas pixels are unpremultiplied, so a colour change
 * is safe to apply to a translucent pixel as it stands.
 */

/** Rec. 709 luma — the weights `grayscale(1)` uses in the Filter Effects spec. */
function luma(r: number, g: number, b: number): number {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function clampByte(value: number): number {
    return value < 0 ? 0 : value > 255 ? 255 : value;
}

function grayscale(r: number, g: number, b: number): Rgb {
    const y = luma(r, g, b);

    return [y, y, y];
}

function sepia(r: number, g: number, b: number): Rgb {
    return [
        0.393 * r + 0.769 * g + 0.189 * b,
        0.349 * r + 0.686 * g + 0.168 * b,
        0.272 * r + 0.534 * g + 0.131 * b,
    ];
}

function contrast(value: number, amount: number): number {
    return (value - 128) * amount + 128;
}

function solarizeChannel(value: number): number {
    return value >= THRESHOLD_CUTOFF ? 255 - value : value;
}

function posterizeChannel(value: number): number {
    const steps = POSTERIZE_LEVELS - 1;

    return (Math.round((value / 255) * steps) * 255) / steps;
}

/** `mulberry32`: a tiny seeded generator, so grain is the same on every run. */
function seededRandom(seed: number): () => number {
    let state = seed >>> 0;

    return () => {
        state = (state + 0x6d2b79f5) >>> 0;

        let mixed = Math.imul(state ^ (state >>> 15), state | 1);

        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);

        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * 1 at the centre, easing down to `1 − depth` at the corners. Distance is
 * normalised so a corner is exactly 1 whatever the picture's shape.
 */
function vignetteFactor(x: number, y: number, width: number, height: number, depth: number) {
    const dx = (x + 0.5) / width - 0.5;
    const dy = (y + 0.5) / height - 0.5;
    const distance = Math.min(1, Math.sqrt(dx * dx + dy * dy) / Math.SQRT1_2);
    const edge = Math.max(0, (distance - 0.35) / 0.65);
    const eased = edge * edge * (3 - 2 * edge);

    return 1 - depth * eased;
}

/** The W3C `hue-rotate()` matrix, applied to one pixel. */
function rotateHue(r: number, g: number, b: number, degrees: number): Rgb {
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);

    return [
        r * (0.213 + cos * 0.787 - sin * 0.213) +
            g * (0.715 - cos * 0.715 - sin * 0.715) +
            b * (0.072 - cos * 0.072 + sin * 0.928),
        r * (0.213 - cos * 0.213 + sin * 0.143) +
            g * (0.715 + cos * 0.285 + sin * 0.14) +
            b * (0.072 - cos * 0.072 - sin * 0.283),
        r * (0.213 - cos * 0.213 - sin * 0.787) +
            g * (0.715 - cos * 0.715 + sin * 0.715) +
            b * (0.072 + cos * 0.928 + sin * 0.072),
    ];
}

function mixColors(from: Rgb, to: Rgb, amount: number): Rgb {
    return [
        from[0] + (to[0] - from[0]) * amount,
        from[1] + (to[1] - from[1]) * amount,
        from[2] + (to[2] - from[2]) * amount,
    ];
}

/** What a look does to one pixel, given where that pixel is. */
type PixelStep = (r: number, g: number, b: number, x: number, y: number) => Rgb;

type Context = {
    readonly width: number;
    readonly height: number;
    readonly strength: number;
    readonly colors: FilterColors;
};

/** The looks that are a formula per pixel and blend towards it by strength. */
const BLENDED_PIXEL_LOOKS = {
    grayscale: () => grayscale,
    sepia: () => sepia,
    invert: () => (r, g, b) => [255 - r, 255 - g, 255 - b],
    duotone:
        ({ colors }) =>
        (r, g, b) =>
            mixColors(colors.shadow, colors.highlight, luma(r, g, b) / 255),
    colorize:
        ({ colors }) =>
        (r, g, b) => {
            // Black → tint → white by brightness, so the picture keeps its contrast.
            const level = luma(r, g, b) / 255;

            return level < 0.5
                ? mixColors([0, 0, 0], colors.tint, level * 2)
                : mixColors(colors.tint, [255, 255, 255], level * 2 - 1);
        },
    threshold: () => (r, g, b) => {
        const value = luma(r, g, b) >= THRESHOLD_CUTOFF ? 255 : 0;

        return [value, value, value];
    },
    posterize: () => (r, g, b) => [posterizeChannel(r), posterizeChannel(g), posterizeChannel(b)],
    solarize: () => (r, g, b) => [solarizeChannel(r), solarizeChannel(g), solarizeChannel(b)],
    vignette:
        ({ width, height }) =>
        (r, g, b, x, y) => {
            const factor = vignetteFactor(x, y, width, height, 0.75);

            return [r * factor, g * factor, b * factor];
        },
    grain: () => {
        const random = seededRandom(GRAIN_SEED);

        // One offset per pixel, shared by the three channels: film grain is
        // luminance noise, and independent offsets would read as colour speckle.
        return (r, g, b) => {
            const offset = (random() - 0.5) * 70;

            return [r + offset, g + offset, b + offset];
        };
    },
    vintage:
        ({ width, height }) =>
        (r, g, b, x, y) => {
            const [sr, sg, sb] = sepia(r, g, b);
            // Sepia at 60%, then the blacks lifted, then the corners darkened.
            const factor = vignetteFactor(x, y, width, height, 0.45);
            const mix = (original: number, toned: number) => original + (toned - original) * 0.6;

            return [
                (0.85 * mix(r, sr) + 30) * factor,
                (0.85 * mix(g, sg) + 28) * factor,
                (0.85 * mix(b, sb) + 22) * factor,
            ];
        },
    noir:
        ({ width, height }) =>
        (r, g, b, x, y) => {
            const factor = vignetteFactor(x, y, width, height, 0.5);
            const value = contrast(luma(r, g, b), 1.35) * factor;

            return [value, value, value];
        },
    fade: () => (r, g, b) => {
        const y = luma(r, g, b);
        // Pulled a fifth of the way to grey, then lifted off black.
        const soften = (value: number) => 0.8 * (value + (y - value) * 0.2) + 38;

        return [soften(r), soften(g), soften(b)];
    },
    cinematic: () => (r, g, b) => {
        // Teal in the shadows, orange in the highlights: shift red and blue in
        // opposite directions by how bright the pixel is.
        const shift = 34 * (luma(r, g, b) / 255 - 0.5);

        return [contrast(r + shift, 1.1), contrast(g, 1.1), contrast(b - shift, 1.1)];
    },
} as const satisfies Record<string, (context: Context) => PixelStep>;

/** Per-pixel looks whose strength is the parameter itself, and may be negative. */
const DIRECT_PIXEL_LOOKS = {
    // γ = 2^(strength/50): +50 doubles it (midtones lift), −50 halves it.
    gamma:
        ({ strength }) =>
        (r, g, b) => {
            const exponent = 1 / 2 ** (strength / 50);
            const map = (value: number) => 255 * (value / 255) ** exponent;

            return [map(r), map(g), map(b)];
        },
    brightness:
        ({ strength }) =>
        (r, g, b) => {
            const shift = strength * 1.28;

            return [r + shift, g + shift, b + shift];
        },
    contrast:
        ({ strength }) =>
        (r, g, b) => {
            const factor = strength >= 0 ? 1 + (strength / 100) * 2 : 1 + strength / 100;

            return [contrast(r, factor), contrast(g, factor), contrast(b, factor)];
        },
    hue:
        ({ strength }) =>
        (r, g, b) =>
            rotateHue(r, g, b, (strength / 100) * 180),
    temperature:
        ({ strength }) =>
        (r, g, b) => {
            const warmth = strength / 100;

            return [r * (1 + 0.18 * warmth), g * (1 + 0.02 * warmth), b * (1 - 0.18 * warmth)];
        },
} as const satisfies Record<string, (context: Context) => PixelStep>;

type BlendedPixelId = keyof typeof BLENDED_PIXEL_LOOKS;

type SpatialRender = (
    data: Uint8ClampedArray,
    width: number,
    height: number,
    amount: number,
) => Uint8ClampedArray<ArrayBuffer>;

/** Annotated rather than inferred: a union of functions with different arities cannot be called. */
const BLENDED_SPATIAL_LOOKS: Record<"emboss" | "edges" | "sketch" | "halftone", SpatialRender> = {
    emboss: spatial.emboss,
    edges: spatial.edges,
    sketch: spatial.sketch,
    halftone: spatial.halftone,
};

const DIRECT_SPATIAL_LOOKS: Record<"pixelate" | "blur" | "sharpen", SpatialRender> = {
    pixelate: spatial.pixelate,
    blur: spatial.blur,
    sharpen: spatial.sharpen,
};

function isIn<T extends object>(table: T, key: PropertyKey): key is keyof T {
    return Object.hasOwn(table, key);
}

/**
 * Applies a look at a given strength and returns **new** pixels; the source is
 * never written to.
 *
 * Most looks blend — `original + (look − original) × strength` — which is why
 * strength means the same thing for them all, and why 0 is the source byte for
 * byte. The rest read the strength as their own parameter (a blur radius, a hue
 * angle), and every one of those is built so that 0 is also "no change".
 */
export function applyFilter(
    source: FilterSource,
    filter: FilterId,
    strength: number,
    colors: FilterColors = DEFAULT_COLORS,
): Uint8ClampedArray<ArrayBuffer> {
    const { data, width, height } = source;

    if (data.length !== width * height * 4) {
        // A programmer error rather than something a reader can cause: the
        // dimensions come from the same ImageData the bytes did.
        throw new RangeError("pixel buffer does not match its width and height");
    }

    const output = new Uint8ClampedArray(data);

    if (filter === "none") {
        return output;
    }

    const { min, max, kind } = LOOKS[filter];
    const clamped = Math.min(max, Math.max(min, strength));

    if (clamped === 0) {
        return output;
    }

    if (isIn(DIRECT_SPATIAL_LOOKS, filter)) {
        return DIRECT_SPATIAL_LOOKS[filter](data, width, height, clamped);
    }

    const context: Context = { width, height, strength: clamped, colors };
    const amount = kind === "blend" ? clamped / 100 : 1;

    if (isIn(BLENDED_SPATIAL_LOOKS, filter)) {
        const look = BLENDED_SPATIAL_LOOKS[filter](data, width, height, clamped);

        blendInto(output, data, look, amount);

        return output;
    }

    const step = isIn(DIRECT_PIXEL_LOOKS, filter)
        ? DIRECT_PIXEL_LOOKS[filter](context)
        : BLENDED_PIXEL_LOOKS[filter satisfies BlendedPixelId](context);

    for (let index = 0; index < data.length; index += 4) {
        const pixel = index / 4;
        const [r, g, b] = step(
            data[index],
            data[index + 1],
            data[index + 2],
            pixel % width,
            Math.floor(pixel / width),
        );

        output[index] = clampByte(data[index] + (r - data[index]) * amount);
        output[index + 1] = clampByte(data[index + 1] + (g - data[index + 1]) * amount);
        output[index + 2] = clampByte(data[index + 2] + (b - data[index + 2]) * amount);
    }

    return output;
}

/** Mixes a finished look back towards the source, channel by channel; alpha is left alone. */
function blendInto(
    output: Uint8ClampedArray,
    original: Uint8ClampedArray,
    look: Uint8ClampedArray,
    amount: number,
): void {
    for (let index = 0; index < original.length; index += 4) {
        for (let channel = 0; channel < 3; channel += 1) {
            output[index + channel] =
                original[index + channel] +
                (look[index + channel] - original[index + channel]) * amount;
        }
    }
}
