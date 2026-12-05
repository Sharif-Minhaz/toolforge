import { MAX_QUALITY, MIN_QUALITY } from "./constants";
import type { FilterOutputFormat } from "../types";

export function clampQuality(value: number): number {
    return Math.min(MAX_QUALITY, Math.max(MIN_QUALITY, Math.round(value)));
}

/** PNG is lossless here, so the quality slider means nothing for it. */
export function qualityApplies(format: FilterOutputFormat): boolean {
    return format !== "png";
}
