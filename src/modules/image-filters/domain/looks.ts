import type { FilterId } from "../types";

/**
 * What each look's strength slider means.
 *
 * - **`blend`** — 0–100, a straight mix from the original towards the finished
 *   look. 0 is the picture untouched, 100 is the whole effect.
 * - **`direct`** — the number *is* the parameter: a blur radius, a gamma, a hue
 *   angle. Some of these go both ways (darker or brighter, cooler or warmer), so
 *   their range is −100 to 100 with 0 meaning "no change" — which keeps the one
 *   property every look shares: strength 0 returns the source byte for byte.
 *
 * `default` is where the slider lands when a look is picked, chosen so that
 * picking it shows something rather than the nothing 0 would.
 */
export type LookSpec = {
    readonly kind: "blend" | "direct";
    readonly min: number;
    readonly max: number;
    readonly default: number;
};

const BLEND: LookSpec = { kind: "blend", min: 0, max: 100, default: 100 };

function direct(defaultStrength: number, bipolar = false): LookSpec {
    return { kind: "direct", min: bipolar ? -100 : 0, max: 100, default: defaultStrength };
}

export const LOOKS: Record<FilterId, LookSpec> = {
    none: BLEND,
    grayscale: BLEND,
    sepia: BLEND,
    invert: BLEND,
    duotone: BLEND,
    colorize: BLEND,
    threshold: BLEND,
    posterize: BLEND,
    solarize: BLEND,
    emboss: BLEND,
    edges: BLEND,
    sketch: BLEND,
    halftone: BLEND,
    pixelate: direct(40),
    blur: direct(50),
    sharpen: direct(50),
    vignette: BLEND,
    grain: BLEND,
    gamma: direct(40, true),
    brightness: direct(30, true),
    contrast: direct(40, true),
    hue: direct(50, true),
    temperature: direct(50, true),
    vintage: BLEND,
    noir: BLEND,
    fade: BLEND,
    cinematic: BLEND,
};

export function defaultStrength(filter: FilterId): number {
    return LOOKS[filter].default;
}

/** Holds a strength inside the range the look's slider offers, as a whole number. */
export function clampStrength(value: number, filter: FilterId): number {
    const { min, max } = LOOKS[filter];

    return Math.min(max, Math.max(min, Math.round(value)));
}

/** True for the looks whose slider runs from negative through zero to positive. */
export function isBipolar(filter: FilterId): boolean {
    return LOOKS[filter].min < 0;
}

/** `none` has nothing to adjust: the slider would move nothing. */
export function strengthApplies(filter: FilterId): boolean {
    return filter !== "none";
}

/** Which looks read a colour from the reader, and which of the three. */
export const COLOR_INPUTS = {
    duotone: ["shadow", "highlight"],
    colorize: ["tint"],
} as const satisfies Partial<Record<FilterId, readonly ("shadow" | "highlight" | "tint")[]>>;
