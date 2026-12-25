import { sharedName } from "./bars";
import { isOneOfRow, type Shaped } from "./square-part";
import {
    areaOf,
    centreOf,
    heldShare,
    MIN_INSIDE,
    ovalStamp,
    shareOf,
    sizeOf,
    type Cutting,
    type Stamp,
} from "./square-shapes";

/**
 * How far toward the camera each part stands, which a photo from straight in front does not
 * show. The description says, and is held to what must be true of anything in a photo: it
 * can be seen, and it is joined to the rest.
 */

/** Backed by the rest of the object along this much of its edge, a wheel has a body behind it. */
export const MIN_BACKING = 0.75;

export type Nearness = {
    /** Sticking out by less than this, in centimetres, is lying flush. */
    readonly flush: number;
    /** Parts within this many pixels of each other are joined. */
    readonly reach: number;
    /** Which of x, y and z the photo looks along. */
    readonly facing: 0 | 1 | 2;
};

/** A way through a part, which nothing should be built on. */
const HOLE_NAME = /hole(s)?\b|\b(opening|slot|socket|cavity|vent)s?\b/i;

/** What comes in pairs, one on each side of a body. */
const WHEEL_NAME = /(wheel|tyre|tire|roller|castor|caster|sprocket)s?\b/i;

/** What an object stands on, front and back. */
const FOOT_NAME = /\b(foot|feet|leg)s?\b/i;

/** Less deep than this against what stands on them, two feet in a line would let it fall. */
const FOOT_SHARE = 0.4;

/** In the middle of what stands on it, give or take this share of how deep that is. */
const MIDDLE_SHARE = 0.15;

/**
 * Settles how far forward each part stands, and leaves out what cannot be seen.
 *
 * Everything with a box is in the photo, so nothing in the photo can be buried. A round
 * thing facing the camera that was described inside a body is on the near side of it: a
 * lens, a dial, a tank's wheels on its centre line. A wheel has another behind it, on the
 * far side. Anything else inside a body is painted on it already, as a window is on its door.
 */
export function standForward(
    shapes: readonly Shaped[],
    cutting: Cutting | null,
    { flush, reach, facing }: Nearness,
): Shaped[] {
    const inside = (a: Shaped, b: Shaped) => shareOf(a.rect, a.stamp, b.stamp) >= MIN_INSIDE;
    const settled = new Map<Shaped, { middles: number[]; mirror: boolean } | null>();
    const ordered = shapes.toSorted((a, b) => areaOf(b.rect) - areaOf(a.rect));

    for (const shape of ordered) {
        const asDescribed = { middles: [shape.middle], mirror: shape.mirror };
        const near = shape.middle + shape.depth / 2;
        const larger = [...settled].flatMap(([other, place]) =>
            place === null ? [] : [{ other, place }],
        );
        const host = larger.toReversed().find(({ other }) => inside(shape, other));

        // On a wheel: goes where the wheel went, and shows only if it sticks out of it.
        if (host?.other.kind === "disc") {
            const proud = near - (host.other.middle + host.other.depth / 2);

            settled.set(shape, proud > flush ? { ...host.place } : null);
            continue;
        }

        const isRound = shape.kind === "disc" || shape.kind === "ball";
        const buried = larger.filter(
            ({ other, place }) =>
                // Its neighbour in the row overlaps it a little, and is not what it is on.
                !isOneOfRow(shape, other) &&
                (isRound && other.kind !== "solid"
                    ? touches(shape, other)
                    : inside(shape, other)) &&
                near <= Math.max(...place.middles) + other.depth / 2 + flush &&
                shape.middle - shape.depth / 2 >=
                    Math.min(...place.middles) - other.depth / 2 - flush,
        );
        const isWheel = shape.kind === "disc" && WHEEL_NAME.test(shape.part.name);
        // An ear or a dome is beside the body or on top of it, and in the middle of its depth.
        const isClear =
            isRound &&
            !isWheel &&
            !buried.some(({ other }) => inside(shape, other)) &&
            (cutting === null || heldShare(cutting, shape.rect, shape.stamp) < MIN_BACKING);

        const above = larger.find(
            ({ other }) =>
                FOOT_NAME.test(shape.part.name) &&
                facing !== 1 &&
                centreOf(other.rect)[1] < centreOf(shape.rect)[1] &&
                meets(shape, other, reach),
        );
        const isOneOfSome =
            shapes.filter((other) => sharedName(other.part.name) === sharedName(shape.part.name))
                .length > 1;

        if (
            above !== undefined &&
            isOneOfSome &&
            shape.depth < above.other.depth * FOOT_SHARE &&
            Math.abs(shape.middle - above.other.middle) < above.other.depth * MIDDLE_SHARE
        ) {
            const out = above.other.depth / 2 - shape.depth * 0.6;
            const [front, behind] = [above.other.middle + out, above.other.middle - out];

            settled.set(
                shape,
                facing === 0
                    ? { middles: [front], mirror: true }
                    : { middles: [front, behind], mirror: false },
            );
        } else if (above !== undefined && shape.depth > above.other.depth * FOOT_SHARE) {
            // As deep as what it holds up, or nearly: it is under it, and not in front of it.
            const room = Math.max(0, (above.other.depth - shape.depth) / 2);
            const off = shape.middle - above.other.middle;

            settled.set(shape, {
                middles: [above.other.middle + Math.max(-room, Math.min(room, off))],
                mirror: shape.mirror,
            });
        } else if (buried.length === 0 || isClear) {
            settled.set(shape, asDescribed);
        } else if (shape.kind !== "disc" || HOLE_NAME.test(shape.part.name)) {
            settled.set(shape, null);
        } else {
            const low = Math.min(...buried.map(({ other }) => other.middle - other.depth / 2));
            const high = Math.max(...buried.map(({ other }) => other.middle + other.depth / 2));

            // Across x = 0 the far one is a mirror image, which a part can say of itself.
            settled.set(
                shape,
                facing === 0
                    ? { middles: [high], mirror: true }
                    : { middles: isWheel ? [high, low] : [high], mirror: false },
            );
        }
    }

    return shapes.flatMap((shape) => {
        const place = settled.get(shape) ?? null;

        if (place === null) {
            return [];
        }

        // The wheels along one side are in line from above as well, whichever way across the
        // object their row was said to run.
        const row = shapes
            .filter((other) => isOneOfRow(shape, other))
            .flatMap((other) => settled.get(other) ?? [])
            .filter(({ middles }) => Math.sign(middles[0]) === Math.sign(place.middles[0]));
        const { middles, mirror } =
            shape.kind === "disc" && WHEEL_NAME.test(shape.part.name)
                ? row.toSorted((a, b) => a.middles[0] - b.middles[0])[Math.floor(row.length / 2)]
                : place;

        return middles.map((middle) => ({ ...shape, middle, mirror }));
    });
}

/** Deeper than was said by less than this share is as deep as was said. */
const DEPTH_LEEWAY = 1.12;

/** A whole that was put this much thinner than its parts was put wrongly. */
const MIN_THINNING = 0.3;

/**
 * Keeps the parts within how deep the whole object was said to be.
 *
 * Nothing in the photo shows it, and part by part the model overstates it: a rifle it
 * called 5 cm thick had a receiver of 8 and a stock of 9 in the same answer. What was
 * turned or is round stays as deep as it is wide, and only comes nearer the middle.
 */
export function thinTo(shapes: readonly Shaped[], deepest: number, facing: 0 | 1 | 2): Shaped[] {
    const isFlat = ({ kind }: Shaped) => kind === "block" || kind === "disc";
    const ends = shapes
        .filter(isFlat)
        .flatMap(({ middle, depth, mirror }) =>
            (mirror ? [middle, -middle] : [middle]).flatMap((at) => [
                at - depth / 2,
                at + depth / 2,
            ]),
        );
    const share = deepest / (Math.max(...ends) - Math.min(...ends));

    if (ends.length === 0 || share * DEPTH_LEEWAY >= 1) {
        return [...shapes];
    }

    const thinner = Math.max(MIN_THINNING, share);

    return shapes.map((shape) => {
        const depth = isFlat(shape) ? shape.depth * thinner : shape.depth;
        const size = shape.part.size.map((extent, axis) => (axis === facing ? depth : extent));

        return {
            ...shape,
            depth,
            middle: shape.middle * thinner,
            part: isFlat(shape) ? { ...shape.part, size: [size[0], size[1], size[2]] } : shape.part,
        };
    });
}

/** Two parts of one name this near each other, as a share of their depth, are in one place. */
const SAME_DEPTH_SHARE = 0.5;

/**
 * One part for each place. A tank had "wheels" and then a "wheel row", and with both put on
 * the side of it, one of its wheels was inside another.
 */
export function onceEach(shapes: readonly Shaped[]): Shaped[] {
    const kept: Shaped[] = [];

    for (const shape of shapes) {
        const twin = kept.findIndex(
            (other) =>
                isOneOfRow(shape, other) &&
                Math.abs(other.middle - shape.middle) <
                    Math.min(other.depth, shape.depth) * SAME_DEPTH_SHARE &&
                shareOf(shape.rect, shape.stamp, other.stamp) >= MIN_INSIDE &&
                shareOf(other.rect, other.stamp, shape.stamp) >= MIN_INSIDE,
        );

        if (twin === -1) {
            kept.push(shape);
        } else {
            kept[twin] = { ...kept[twin], mirror: kept[twin].mirror || shape.mirror };
        }
    }

    return kept;
}

/** Hanging further off what it is on than this many of its own depths, a part is misplaced. */
const MAX_GAP = 2;

/**
 * Closes the gaps between parts that meet in the picture and not in depth.
 *
 * A seat post was described 5 cm in front of the frame it stands on, and from any side but
 * the photo's it hung in the air. A part whose whole picture is on another one, and which was
 * put nowhere near it, is on that one's face already.
 */
export function closeUp(shapes: readonly Shaped[], { reach }: Nearness): Shaped[] {
    const placed = new Map<Shaped, Shaped>();

    for (const shape of shapes.toSorted((a, b) => areaOf(b.rect) - areaOf(a.rect))) {
        const gaps = [...placed.values()]
            .filter((other) => meets(shape, other, reach))
            .flatMap((other) =>
                (other.mirror ? [other.middle, -other.middle] : [other.middle]).map((middle) => {
                    const apart = shape.middle - middle;
                    const gap = Math.abs(apart) - (shape.depth + other.depth) / 2;

                    return { other, gap: Math.max(0, gap) * Math.sign(apart) };
                }),
            );
        const least = gaps.toSorted((a, b) => Math.abs(a.gap) - Math.abs(b.gap))[0];

        if (least === undefined || least.gap === 0) {
            placed.set(shape, shape);
        } else if (
            shape.kind === "disc" ||
            Math.abs(least.gap) <= shape.depth * MAX_GAP ||
            shareOf(shape.rect, shape.stamp, least.other.stamp) < MIN_INSIDE
        ) {
            const into = Math.min(shape.depth, least.other.depth) / 4;

            placed.set(shape, {
                ...shape,
                middle: shape.middle - least.gap - Math.sign(least.gap) * into,
            });
        }
    }

    // In the order they were described in, which is the order they are listed in.
    return shapes.flatMap((shape) => placed.get(shape) ?? []);
}

/**
 * Whether two parts meet in the picture, or come within `reach` pixels of it. Looked for
 * where their boxes do: over the whole of a post, the steps are longer than its joint.
 */
function meets(a: Shaped, b: Shaped, reach: number): boolean {
    const shared = {
        left: Math.max(a.rect.left, b.rect.left) - reach,
        right: Math.min(a.rect.right, b.rect.right) + reach,
        top: Math.max(a.rect.top, b.rect.top) - reach,
        bottom: Math.min(a.rect.bottom, b.rect.bottom) + reach,
    };
    const near: Stamp = (x, y) =>
        a.stamp(x, y) ||
        a.stamp(x - reach, y) ||
        a.stamp(x + reach, y) ||
        a.stamp(x, y - reach) ||
        a.stamp(x, y + reach);

    return (
        shared.left < shared.right &&
        shared.top < shared.bottom &&
        shareOf(shared, near, b.stamp) > 0
    );
}

/** Whether a round part meets another, going by a circle a little larger than it is. */
function touches(a: Shaped, b: Shaped): boolean {
    const [width, height] = sizeOf(a.rect);
    const grown = {
        left: a.rect.left - width * 0.08,
        right: a.rect.right + width * 0.08,
        top: a.rect.top - height * 0.08,
        bottom: a.rect.bottom + height * 0.08,
    };

    return shareOf(grown, ovalStamp(grown), b.stamp) > 0.01;
}
