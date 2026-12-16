import type { Handle, PixelGrid, Rect } from "../types/regions";

/** An area smaller than this is a stray click, not something drawn. */
export const MIN_REGION_SIZE = 4;

type Size = { readonly width: number; readonly height: number };
type Point = { readonly x: number; readonly y: number };

/**
 * The rectangle between two corners, whichever way the pointer was dragged,
 * kept inside the picture. `null` when it is too small to mean anything — a
 * click that wobbled is not an area.
 */
export function rectFromDrag(
    from: Point,
    to: Point,
    bounds: Size,
    minSize = MIN_REGION_SIZE,
): Rect | null {
    const left = Math.max(0, Math.min(from.x, to.x));
    const top = Math.max(0, Math.min(from.y, to.y));
    const right = Math.min(bounds.width, Math.max(from.x, to.x));
    const bottom = Math.min(bounds.height, Math.max(from.y, to.y));
    const rect = {
        x: Math.round(left),
        y: Math.round(top),
        width: Math.round(right) - Math.round(left),
        height: Math.round(bottom) - Math.round(top),
    };

    return rect.width < minSize || rect.height < minSize ? null : rect;
}

/** Moves a rectangle, stopping at the picture's edges rather than shrinking or leaving it. */
export function moveRect(rect: Rect, dx: number, dy: number, bounds: Size): Rect {
    return {
        ...rect,
        x: Math.round(Math.min(bounds.width - rect.width, Math.max(0, rect.x + dx))),
        y: Math.round(Math.min(bounds.height - rect.height, Math.max(0, rect.y + dy))),
    };
}

/**
 * Drags one corner to a point, keeping the opposite corner where it is.
 *
 * The point is clamped to the picture first and then to the minimum size, so a
 * corner dragged past its opposite stops at the minimum instead of flipping the
 * rectangle inside out — which is the same "clamp the shape, not the axes" rule
 * as the resizer's crop box, in one dimension at a time because no ratio is held.
 */
export function resizeRect(
    rect: Rect,
    handle: Handle,
    point: Point,
    bounds: Size,
    minSize = MIN_REGION_SIZE,
): Rect {
    const right = rect.x + rect.width;
    const bottom = rect.y + rect.height;
    const x = Math.min(bounds.width, Math.max(0, point.x));
    const y = Math.min(bounds.height, Math.max(0, point.y));

    const west = handle === "nw" || handle === "sw";
    const north = handle === "nw" || handle === "ne";

    const left = west ? Math.min(x, right - minSize) : rect.x;
    const top = north ? Math.min(y, bottom - minSize) : rect.y;
    const farRight = west ? right : Math.max(x, rect.x + minSize);
    const farBottom = north ? bottom : Math.max(y, rect.y + minSize);

    return {
        x: Math.round(left),
        y: Math.round(top),
        width: Math.round(farRight) - Math.round(left),
        height: Math.round(farBottom) - Math.round(top),
    };
}

/** Changes a rectangle's size from its far corner, as the keyboard does. */
export function growRect(
    rect: Rect,
    dw: number,
    dh: number,
    bounds: Size,
    minSize = MIN_REGION_SIZE,
): Rect {
    return resizeRect(
        rect,
        "se",
        { x: rect.x + rect.width + dw, y: rect.y + rect.height + dh },
        bounds,
        minSize,
    );
}

/** The newest area under a point, or `null`: areas drawn later sit on top. */
export function regionAt<T extends Rect>(regions: readonly T[], point: Point): T | null {
    for (let index = regions.length - 1; index >= 0; index -= 1) {
        const region = regions[index];

        if (
            point.x >= region.x &&
            point.x <= region.x + region.width &&
            point.y >= region.y &&
            point.y <= region.y + region.height
        ) {
            return region;
        }
    }

    return null;
}

/** A starting area for the keyboard route: a quarter of the picture, in the middle. */
export function defaultRect(bounds: Size): Rect {
    const width = Math.max(MIN_REGION_SIZE, Math.round(bounds.width / 4));
    const height = Math.max(MIN_REGION_SIZE, Math.round(bounds.height / 4));

    return {
        x: Math.round((bounds.width - width) / 2),
        y: Math.round((bounds.height - height) / 2),
        width: Math.min(width, bounds.width),
        height: Math.min(height, bounds.height),
    };
}

/** An area scaled onto a copy of the picture at another size, for the on-screen preview. */
export function scaleRect(rect: Rect, from: Size, to: Size): Rect {
    const sx = to.width / from.width;
    const sy = to.height / from.height;

    return {
        x: Math.round(rect.x * sx),
        y: Math.round(rect.y * sy),
        width: Math.max(1, Math.round(rect.width * sx)),
        height: Math.max(1, Math.round(rect.height * sy)),
    };
}

export function sameSize(a: PixelGrid, b: Size): boolean {
    return a.width === b.width && a.height === b.height;
}
