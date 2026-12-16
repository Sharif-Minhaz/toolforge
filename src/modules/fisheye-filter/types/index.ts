import type { RasterFormat } from "@/modules/tools/types";

/** Bend a straight picture, or straighten a bent one. */
export const LENS_MODES = ["add", "remove"] as const;

export type LensMode = (typeof LENS_MODES)[number];

/** How a real lens turns the angle of a ray into a distance on the sensor. */
export const PROJECTIONS = ["equidistant", "equisolid", "stereographic", "orthographic"] as const;

export type Projection = (typeof PROJECTIONS)[number];

/** Fill the picture, or leave a disc as a circular fisheye does. */
export const FRAMES = ["full", "circle"] as const;

export type Frame = (typeof FRAMES)[number];

/** What is left around a disc. */
export const SURROUNDS = ["black", "white", "transparent"] as const;

export type Surround = (typeof SURROUNDS)[number];

export type Lens = {
    readonly mode: LensMode;
    /** 0–100. */
    readonly strength: number;
    /** 100–300, in percent. */
    readonly zoom: number;
    /** The middle of the bend, as a share of the picture's width and height. */
    readonly x: number;
    readonly y: number;
    readonly projection: Projection;
    readonly frame: Frame;
    readonly surround: Surround;
    /** 0–100, darker towards the edge. */
    readonly vignette: number;
    /** 0–100, the red and blue edges of a cheap wide lens. */
    readonly fringe: number;
};

export const LOOK_IDS = ["wide", "action", "skate", "ball", "peephole", "doorcam"] as const;

export type LookId = (typeof LOOK_IDS)[number];

export const FISHEYE_FORMATS = ["png", "jpeg", "webp"] as const satisfies readonly RasterFormat[];

export type FisheyeFormat = (typeof FISHEYE_FORMATS)[number];

export type FisheyeOutput = {
    readonly format: FisheyeFormat;
    /** 10–100. Ignored by PNG. */
    readonly quality: number;
};
