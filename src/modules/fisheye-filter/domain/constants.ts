import type { FisheyeOutput, Lens } from "../types";

export const MAX_STRENGTH = 100;
export const MIN_ZOOM = 100;
export const MAX_ZOOM = 300;

export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;

/**
 * Half the angle between opposite corners at full strength. A flat picture
 * cannot reach 90°, where its edge would be infinitely far away.
 */
export const MAX_HALF_ANGLE = 80;

/** A drag repaints at this size, then at the preview's once the pointer rests. */
export const DRAFT_EDGE = 480;

export const THUMBNAIL_EDGE = 160;

/** How far an arrow key moves the middle, as a share of the picture. */
export const NUDGE = 0.02;

export const DEFAULT_LENS: Lens = {
    mode: "add",
    strength: 60,
    zoom: 100,
    x: 0.5,
    y: 0.5,
    projection: "equidistant",
    frame: "full",
    surround: "black",
    vignette: 0,
    fringe: 0,
};

export const DEFAULT_OUTPUT: FisheyeOutput = { format: "jpeg", quality: 92 };
