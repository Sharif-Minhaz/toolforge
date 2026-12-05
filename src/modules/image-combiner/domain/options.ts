import { MAX_QUALITY, MIN_QUALITY } from "./constants";
import type { CombineFormat, CombineMode } from "../types";

export function clampQuality(value: number): number {
    return Math.min(MAX_QUALITY, Math.max(MIN_QUALITY, Math.round(value)));
}

/** PNG is lossless here, so the quality slider means nothing for it. */
export function qualityApplies(format: CombineFormat): boolean {
    return format !== "png";
}

export function isLinear(mode: CombineMode): boolean {
    return mode !== "contact-sheet";
}

/** JPEG has no alpha, so a transparent background can only be kept by PNG and WebP. */
export function transparencySurvives(format: CombineFormat): boolean {
    return format !== "jpeg";
}
