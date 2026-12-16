import type { Lens, Projection } from "../types";
import { MAX_HALF_ANGLE } from "./constants";

type Size = { readonly width: number; readonly height: number };

/** A ray's angle from the middle → its distance on the sensor, and back. */
const PROJECT: Record<
    Projection,
    { readonly out: (angle: number) => number; readonly back: (distance: number) => number }
> = {
    equidistant: { out: (angle) => angle, back: (distance) => distance },
    equisolid: {
        out: (angle) => 2 * Math.sin(angle / 2),
        back: (distance) => 2 * Math.asin(distance / 2),
    },
    stereographic: {
        out: (angle) => 2 * Math.tan(angle / 2),
        back: (distance) => 2 * Math.atan(distance / 2),
    },
    orthographic: { out: Math.sin, back: Math.asin },
};

/** Half the corner-to-corner angle a strength stands for, in radians. */
export function halfAngle(strength: number): number {
    return (strength / 100) * ((MAX_HALF_ANGLE * Math.PI) / 180);
}

/**
 * Where a point of the bent picture is found in the straight one. Both
 * distances run from 0 in the middle to 1 at the corner.
 *
 * An ordinary photograph puts a ray at `tan(angle)`, and a fisheye at one of
 * the four rules above, so bending is one rule undone and the other applied.
 */
export function bendRadius(radius: number, strength: number, projection: Projection): number {
    const edge = halfAngle(strength);

    if (edge === 0) {
        return radius;
    }

    const { out, back } = PROJECT[projection];

    return Math.tan(back(radius * out(edge))) / Math.tan(edge);
}

/** The exact inverse of `bendRadius`: where a straightened point sits in the bent picture. */
export function straightenRadius(radius: number, strength: number, projection: Projection): number {
    const edge = halfAngle(strength);

    if (edge === 0) {
        return radius;
    }

    const { out } = PROJECT[projection];

    return out(Math.atan(radius * Math.tan(edge))) / out(edge);
}

/**
 * The enlargement that leaves no empty edge after straightening.
 *
 * Straightening pulls the sides in, so a straight picture shown whole has
 * curved blank borders. The nearest side needs the most, so it decides; its
 * distance is a share of the distance to the farthest corner.
 */
export function fillZoom(nearestSide: number, strength: number, projection: Projection): number {
    // A middle dragged onto the very edge would divide nothing by nothing.
    const side = Math.max(nearestSide, 1e-4);

    return side / bendRadius(side, strength, projection);
}

/** Everything the renderer needs, in the pixels of the picture it is given. */
export type LensPlan = {
    /** The result's size. A disc comes out square, cut to the circle. */
    readonly width: number;
    readonly height: number;
    /** The middle of the bend, in the source and in the result. */
    readonly source: { readonly x: number; readonly y: number };
    readonly output: { readonly x: number; readonly y: number };
    /** The distance, in pixels, that counts as 1. */
    readonly reach: number;
    /** Source distance for a result distance, both as shares of `reach`. */
    readonly map: (radius: number) => number;
};

export function planLens(size: Size, lens: Lens): LensPlan {
    const zoom = lens.zoom / 100;

    if (lens.mode === "add" && lens.frame === "circle") {
        const diameter = Math.min(size.width, size.height);
        const reach = diameter / 2;
        // The disc stays inside the picture, so moving it pans and never runs out.
        const inside = (share: number, length: number) =>
            Math.min(length - reach, Math.max(reach, share * length));

        return {
            width: diameter,
            height: diameter,
            source: { x: inside(lens.x, size.width), y: inside(lens.y, size.height) },
            output: { x: reach, y: reach },
            reach,
            map: (radius) => bendRadius(radius, lens.strength, lens.projection) / zoom,
        };
    }

    const middle = { x: lens.x * size.width, y: lens.y * size.height };
    const reach = Math.hypot(
        Math.max(middle.x, size.width - middle.x),
        Math.max(middle.y, size.height - middle.y),
    );
    const shared = {
        width: size.width,
        height: size.height,
        source: middle,
        output: middle,
        reach,
    };

    if (lens.mode === "add") {
        return {
            ...shared,
            map: (radius) => bendRadius(radius, lens.strength, lens.projection) / zoom,
        };
    }

    const nearest =
        Math.min(middle.x, size.width - middle.x, middle.y, size.height - middle.y) / reach;
    const enlarge = zoom * fillZoom(nearest, lens.strength, lens.projection);

    return {
        ...shared,
        map: (radius) => straightenRadius(radius / enlarge, lens.strength, lens.projection),
    };
}
