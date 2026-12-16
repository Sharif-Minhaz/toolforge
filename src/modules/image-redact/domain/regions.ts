import type { Rect, RedactKind, Region } from "@/modules/tools/types/regions";
import { KIND_STRENGTH, DEFAULT_BOX_COLOR, MAX_REGIONS } from "./constants";

/** A new area of a kind, at that kind's default strength. */
export function newRegion(id: string, kind: RedactKind, rect: Rect): Region {
    return {
        ...rect,
        id,
        kind,
        strength: KIND_STRENGTH[kind].default,
        color: DEFAULT_BOX_COLOR,
    };
}

/** Whether another area fits; the list stops growing at `MAX_REGIONS`. */
export function canAddRegion(count: number): boolean {
    return count < MAX_REGIONS;
}

export function clampStrength(kind: RedactKind, value: number): number {
    const { min, max } = KIND_STRENGTH[kind];

    return Math.min(max, Math.max(min, Math.round(value)));
}

export function replaceRegion(regions: readonly Region[], next: Region): Region[] {
    return regions.map((region) => (region.id === next.id ? next : region));
}

export function removeRegion(regions: readonly Region[], id: string): Region[] {
    return regions.filter((region) => region.id !== id);
}

/**
 * Whether two lists describe the same areas. A press that moved nothing builds
 * a new list with identical contents, and recording it would put an undo step in
 * the history that undoes nothing.
 */
export function sameRegions(a: readonly Region[], b: readonly Region[]): boolean {
    return (
        a.length === b.length &&
        a.every((region, index) => {
            const other = b[index];

            return (
                region.id === other.id &&
                region.kind === other.kind &&
                region.x === other.x &&
                region.y === other.y &&
                region.width === other.width &&
                region.height === other.height &&
                region.strength === other.strength &&
                region.color === other.color
            );
        })
    );
}
