import type { ObjectPart, Vector3 } from "../types";
import { placeBar, sharedName, type ReadPiece } from "./bars";
import {
    AXES,
    AXIS_INDEX,
    axisOf,
    dot,
    spanOf,
    type Reading,
    type Side,
    type Sighting,
} from "./square-side";
import {
    areaOf,
    bandStamp,
    centreOf,
    fitCircle,
    isOn,
    measureThickness,
    measureTurned,
    middleOf,
    ovalStamp,
    rectStamp,
    rodIn,
    shareOf,
    sizeOf,
    type Cutting,
    type Rect,
    type Stamp,
} from "./square-shapes";
import type { Point } from "./trace";

/**
 * The shape of one part, from its own piece of the photo.
 *
 * Seen straight on, a wheel is a circle, a pole a band and a vase its own outline, and each
 * can be measured there. The description says which of them to look for, and how deep it is.
 */

/** From the photo's pixels to the object's centimetres. */
export type Frame = {
    readonly side: Side;
    readonly perCentimetre: number;
    readonly x: number;
    readonly y: number;
    /** What the described depths are multiplied by to agree with the widths in the photo. */
    readonly deepen: number;
};

export function placeAt(
    { side, perCentimetre, x, y }: Frame,
    [px, py]: Point,
    toward: number,
): Vector3 {
    const [across, up] = [(px - x) / perCentimetre, (y - py) / perCentimetre];
    const [wx, wy, wz] = [0, 1, 2].map(
        (axis) => side.across[axis] * across + side.up[axis] * up + side.toward[axis] * toward,
    );

    return [wx, wy, wz];
}

/** A size given as the photo sees it, along the object's own axes. */
export function sizeAlong({ side }: Frame, width: number, height: number, depth: number): Vector3 {
    const [x, y, z] = [0, 1, 2].map(
        (axis) =>
            Math.abs(side.across[axis]) * width +
            Math.abs(side.up[axis]) * height +
            Math.abs(side.toward[axis]) * depth,
    );

    return [x, y, z];
}

/** A part whose shape has been settled, before it is known how far forward it stands. */
export type Shaped = {
    readonly piece: number;
    readonly mirror: boolean;
    readonly rect: Rect;
    readonly stamp: Stamp;
    /** The box it was marked with, when more of it is built than shows. */
    readonly shows: Rect;
    /**
     * `block`, `tube` and `handle` are cut from the photo and the rest are primitives in
     * their place: a `disc` and a `ball` are circles in it, a `solid` anything else.
     */
    readonly kind: "block" | "tube" | "handle" | "disc" | "ball" | "solid";
    /** Nothing like the rod it was said to be was in its box, only something. */
    readonly isVague: boolean;
    /** Finished centimetres. */
    readonly depth: number;
    readonly middle: number;
    /** Placed with its middle in the plane of the picture. */
    readonly part: ObjectPart;
};

const ROUND_SHAPES: readonly string[] = ["cylinder", "cone", "capsule", "lathe"];

/** A circle drawn by hand is this far from round at most. */
const ROUND_ASPECT = 1.38;

/** The object fills less of a circle than this: a wheel with spokes, not a disc. */
const MIN_FILLED = 0.85;

/** A round part seen this much thicker than described is not a round part. */
const MAX_THICKENING = 2.2;

/** As long as this against its thickness, a bar is placed by its ends and not by its outline. */
const SLENDER = 3;

/** Nearly all the object in a rod's box is within this many of its thicknesses: it is alone there. */
const ALONE_WITHIN = 1.6;
const MIN_ALONE = 0.85;

/** Less of a turned part than this on the object, and it is not what is in that box. */
const MIN_TURNED = 0.75;

/** A mouth narrower than this against the widest of a part is not one that is seen into. */
const MIN_MOUTH = 0.4;

/** This much longer than it is thick, a part runs in some direction. */
const LONG = 2;

/**
 * A rod said to point at the camera, and seen as long as it was said to be, lies in the
 * picture. A clock's hands came standing out of its dial, and a wheel's spokes along its axle.
 */
export function layDown(
    sighting: Sighting,
    piece: ReadPiece,
    { side, across, up }: Reading,
): readonly [Sighting, ReadPiece] {
    const { part, bar } = piece;
    const facing = axisOf(side.toward);
    const length = part.size[facing];
    const [a, b] = part.size.filter((_, axis) => axis !== facing);
    const thick = Math.sqrt(a * b);
    const [width, height] = sizeOf(sighting.rect);
    const [wide, tall] = [width / across, height / up];
    const off = (extent: number) => Math.abs(Math.log(Math.max(wide, tall) / extent));

    if (
        AXIS_INDEX[part.axis] !== facing ||
        (bar === null && !ROUND_SHAPES.includes(part.shape)) ||
        length < thick * LONG ||
        off(length) > off(thick)
    ) {
        return [sighting, piece];
    }

    const along = axisOf(wide > tall ? side.across : side.up);
    const [x, y, z] = part.size.map((extent, axis) =>
        axis === along ? length : axis === facing ? part.size[along] : extent,
    );
    // It starts on what it is part of, and that end of it is where it was said to be. One
    // that was to run right through is in the middle.
    const [first, last] = [bar?.from ?? part.position, bar?.to ?? part.position].map((end) =>
        dot(end, side.toward),
    );
    const start =
        first * last < 0 ? (first + last) / 2 : Math.abs(first) < Math.abs(last) ? first : last;

    return [
        { ...sighting, middle: start, depth: [x, y, z][facing] },
        {
            bar: null,
            part: { ...part, axis: AXES[along], size: [x, y, z], tilt: [0, 0, 0] },
        },
    ];
}

/** Sizes across an axis this unlike are not a circle's, and this alike are. */
const UNEVEN = 1.3;
const EVEN = 1.15;

/** The object fills this much of what is left of a square round the circle in it: no circle. */
const FULL_CORNERS = 0.75;

/**
 * Which way a round part's axis runs. A clock's case came as a cylinder standing upright,
 * 15 cm by 15 by 8, and only about one of its axes is that a circle: the one it is seen along.
 */
function axisSeen(part: ObjectPart, rect: Rect, facing: 0 | 1 | 2, cutting: Cutting | null) {
    const own = AXIS_INDEX[part.axis];
    const oval = (axis: number) => {
        const around = part.size.filter((_, other) => other !== axis);

        return Math.max(...around) / Math.max(0.01, Math.min(...around));
    };
    const circle = ovalStamp(rect);

    return isRoundish(rect) &&
        oval(own) > UNEVEN &&
        oval(facing) < EVEN &&
        (cutting === null ||
            shareOf(
                rect,
                (x, y) => !circle(x, y),
                (x, y) => isOn(cutting, x, y),
            ) < FULL_CORNERS)
        ? facing
        : own;
}

/**
 * The circle a ball is seen as, when something hides part of it: as wide as the part that
 * shows, from the edge that is clear.
 */
function wholeCircle(rect: Rect, cutting: Cutting | null): Rect | null {
    const [width, height] = sizeOf(rect);
    const extra = Math.abs(width - height);
    const grown: readonly Rect[] =
        width > height
            ? [
                  { ...rect, bottom: rect.bottom + extra },
                  { ...rect, top: rect.top - extra },
              ]
            : [
                  { ...rect, right: rect.right + extra },
                  { ...rect, left: rect.left - extra },
              ];

    return isRoundish(rect)
        ? cutting === null
            ? rect
            : fitCircle(cutting, rect)
        : extra > Math.min(width, height) || cutting === null
          ? null
          : (grown.find(
                (circle) =>
                    shareOf(circle, ovalStamp(circle), (x, y) => isOn(cutting, x, y)) >= MIN_FILLED,
            ) ?? null);
}

/** A wheel's box made square, unless it was described as an oval, and put on the edge it shows. */
function roundRect(rect: Rect, around: readonly number[], cutting: Cutting | null): Rect {
    if (Math.max(...around) > Math.min(...around) * EVEN) {
        return rect;
    }

    const [x, y] = centreOf(rect);
    const radius = (sizeOf(rect)[0] + sizeOf(rect)[1]) / 4;
    const square = { left: x - radius, top: y - radius, right: x + radius, bottom: y + radius };

    return cutting === null ? square : fitCircle(cutting, square);
}

function isRoundish(rect: Rect): boolean {
    const [width, height] = sizeOf(rect);

    return width / height < ROUND_ASPECT && height / width < ROUND_ASPECT;
}

/** A cross-section as deep as it was described against what is seen of it, or round if nearly so. */
function crossDepth(seen: number, describedSeen: number, describedDepth: number): number {
    const ratio = Math.min(2, Math.max(0.5, describedDepth / Math.max(0.01, describedSeen)));

    return seen * (ratio > 0.85 && ratio < 1.18 ? 1 : ratio);
}

/** A straight part between two places in the picture, `seen` wide there and `depth` deep. */
function straightPart(
    frame: Frame,
    part: ObjectPart,
    ends: { readonly from: Vector3; readonly to: Vector3 },
    seen: number,
    depth: number,
): ObjectPart {
    const span = ends.to.map((value, axis) => Math.abs(value - ends.from[axis]));
    const main = span.indexOf(Math.max(...span));
    const facing = axisOf(frame.side.toward);
    // What a bar calls its width runs along x, and for one that lies along x along z.
    const widthAxis = main === 0 ? 2 : 0;
    const placed = placeBar({
        ...ends,
        width: widthAxis === facing ? depth : seen,
        thickness: widthAxis === facing ? seen : depth,
    });

    return placed === null ? part : { ...part, ...placed };
}

/** Whether two parts are the same kind of thing by the same name: the wheels along one side. */
export function isOneOfRow(a: Shaped, b: Shaped): boolean {
    return a.kind === b.kind && sharedName(a.part.name) === sharedName(b.part.name);
}

/** Puts a disc or a ball where its circle is in the picture. */
function encircle(shape: Shaped, around: Rect, frame: Frame): Shaped {
    const [wide, tall] = sizeOf(around).map((extent) => extent / frame.perCentimetre);

    return {
        ...shape,
        rect: around,
        shows: isRoundish(shape.shows) ? around : shape.shows,
        stamp: ovalStamp(around),
        part: {
            ...shape.part,
            position: placeAt(frame, centreOf(around), 0),
            size: sizeAlong(frame, wide, tall, shape.depth),
        },
    };
}

/** Settles a part the photo shows as a round thing or a straight one, or leaves it a block. */
export function shapeOf(
    { piece, name, rect, middle, depth, mirror }: Sighting,
    { part: described, bar }: ReadPiece,
    frame: Frame,
    reading: Reading,
    cutting: Cutting | null,
): Shaped {
    const { side, perCentimetre, deepen } = frame;
    const part = { ...described, name };
    const [width, height] = sizeOf(rect);
    const [wide, tall] = [width / perCentimetre, height / perCentimetre];
    const facing = axisOf(side.toward);
    const span = spanOf(part, side, false);
    const drawn = [0, 1].map((axis) => span.high[axis] - span.low[axis]);
    const common = {
        piece,
        mirror,
        rect,
        shows: rect,
        middle: middle * deepen,
        isVague: false,
    };
    const flat = { ...part, tilt: [0, 0, 0] as const, position: placeAt(frame, centreOf(rect), 0) };
    const block = (kind: "block" | "tube" | "handle", deep: number): Shaped => ({
        ...common,
        kind,
        stamp: rectStamp(rect),
        depth: deep,
        part: {
            ...flat,
            shape: part.shape === "rounded_box" || part.shape === "cushion" ? part.shape : "box",
            hollow: false,
            size: sizeAlong(frame, wide, tall, deep),
        },
    });

    const circle = (kind: "disc" | "ball", around: Rect, deep: number): Shaped =>
        encircle(
            {
                ...common,
                kind,
                stamp: ovalStamp(rect),
                depth: deep,
                part: {
                    ...flat,
                    axis: kind === "disc" ? AXES[facing] : part.axis,
                    // Looked straight into, a bowl is open and a clock is not.
                    hollow: part.hollow && facing === 1,
                },
            },
            around,
            frame,
        );

    /** A straight piece from one end of its box to the other, or `null` if none is there. */
    const rod = (): Shaped | null => {
        const [from, to] =
            bar === null ? [part.position, part.position] : ([bar.from, bar.to] as const);
        const [start, end] = [from, to].map((place) => [
            dot(place, side.across) * reading.across,
            -dot(place, side.up) * reading.up,
            dot(place, side.toward) * deepen,
        ]);
        const main = AXIS_INDEX[part.axis];
        const seenAxis = [0, 1, 2].find((axis) => axis !== main && axis !== facing) ?? 0;
        const expected =
            part.size[seenAxis] * (seenAxis === axisOf(side.up) ? reading.up : reading.across);

        if (main === facing || Math.max(width, height) < expected * SLENDER) {
            return null;
        }

        const line = rodIn(cutting, rect, expected, [end[0] - start[0], end[1] - start[1]]);

        if (line === null) {
            return null;
        }

        const thick =
            Math.min(width, height) <= expected * 1.5 ? Math.min(width, height) : expected;
        const measured =
            cutting === null ? thick : measureThickness(cutting, line[0], line[1], thick);

        // With nothing but itself in its box, its own outline says more than a band does:
        // a helicopter's tail narrows toward the end of it.
        if (
            cutting !== null &&
            shareOf(
                rect,
                (x, y) => isOn(cutting, x, y),
                bandStamp(line[0], line[1], measured * ALONE_WITHIN),
            ) >= MIN_ALONE
        ) {
            return block(
                ROUND_SHAPES.includes(part.shape) ? "tube" : "block",
                crossDepth(measured / perCentimetre, part.size[seenAxis], part.size[facing]),
            );
        }

        const seen = measured / perCentimetre;
        const deep = crossDepth(seen, part.size[seenAxis], part.size[facing]);
        const lean = (start[2] + end[2]) / 2;

        return {
            ...common,
            kind: "solid",
            stamp: bandStamp(line[0], line[1], measured),
            depth: deep,
            part: straightPart(
                frame,
                flat,
                {
                    from: placeAt(frame, line[0], start[2] - lean),
                    to: placeAt(frame, line[1], end[2] - lean),
                },
                seen,
                deep,
            ),
        };
    };

    if (part.shape === "sphere") {
        const whole = wholeCircle(rect, cutting);

        return whole === null
            ? block("tube", Math.min(wide, tall))
            : circle(
                  "ball",
                  whole,
                  crossDepth(
                      Math.sqrt(areaOf(whole)) / perCentimetre,
                      Math.sqrt(drawn[0] * drawn[1]),
                      depth,
                  ),
              );
    }

    if (part.shape === "torus") {
        // Face on, a handle's own outline is a better handle than any ring. A ring that was
        // described lying flat, and is seen as a circle, is face on as well.
        if (AXIS_INDEX[part.axis] === facing || isRoundish(rect)) {
            const deep = Math.min(...part.size) * deepen;

            return cutting === null
                ? {
                      ...common,
                      kind: "solid",
                      stamp: ovalStamp(rect),
                      depth: deep,
                      part: {
                          ...flat,
                          axis: AXES[facing],
                          size: sizeAlong(frame, wide, tall, deep),
                      },
                  }
                : block("handle", deep);
        }

        const deep = Math.max(wide, tall);

        return {
            ...common,
            kind: "solid",
            stamp: rectStamp(rect),
            depth: deep,
            part: { ...flat, size: sizeAlong(frame, wide, tall, deep) },
        };
    }

    if (ROUND_SHAPES.includes(part.shape)) {
        const own = axisSeen(part, rect, facing, cutting);
        const length = part.size[own];
        const around = part.size.filter((_, axis) => axis !== own);
        // A sound hole described as lying flat, and seen as a circle, faces the camera.
        const isDisc = isRoundish(rect) && (own === facing || length < Math.min(...around) * 0.6);

        if (own === facing || isDisc) {
            const deep =
                length < Math.max(...around)
                    ? (length / Math.max(...around)) * Math.max(wide, tall)
                    : length * deepen;
            const filled =
                cutting === null ||
                shareOf(rect, ovalStamp(rect), (x, y) => isOn(cutting, x, y)) >= MIN_FILLED;

            return isRoundish(rect) && filled
                ? // Its two sizes across are only known to be an oval's if that is how it faces.
                  circle("disc", roundRect(rect, own === facing ? around : [1], cutting), deep)
                : block(isRoundish(rect) ? "tube" : "block", deep);
        }

        const upAxis = axisOf(side.up);
        // Named the wrong way round, it is as long as it was described the other way.
        const [stretch, squash] =
            own === upAxis
                ? [width / (length * reading.across), height]
                : [height / (length * reading.up), width];
        const isTurned =
            length > Math.max(...around) * 1.5 &&
            Math.max(width, height) > squash * 1.5 &&
            stretch > 0.5 &&
            stretch < 2;
        const upright = (own === upAxis) !== isTurned;
        const seenAround = drawn[own === upAxis ? 0 : 1];
        const measured = cutting === null ? null : measureTurned(cutting, rect, upright);
        const turned =
            measured !== null &&
            cutting !== null &&
            shareOf(measured.rect, measured.stamp, (x, y) => isOn(cutting, x, y)) >= MIN_TURNED
                ? measured
                : null;
        const expected = seenAround * (upright ? reading.across : reading.up);

        const isRod = Math.max(width, height) > (turned?.radius ?? Infinity) * 2 * SLENDER;

        if (!isRod && (turned?.radius ?? 0) * 2 > expected * MAX_THICKENING) {
            return block("block", depth * deepen);
        }

        if (cutting !== null && turned === null) {
            return (
                rod() ?? {
                    ...block(
                        "tube",
                        Math.min(wide, tall, Math.sqrt(around[0] * around[1]) * deepen),
                    ),
                    isVague: true,
                }
            );
        }

        if (turned === null) {
            const deep = crossDepth(upright ? wide : tall, seenAround, depth);

            return {
                ...common,
                kind: "solid",
                stamp: rectStamp(rect),
                depth: deep,
                part: {
                    ...flat,
                    axis: AXES[upright ? upAxis : axisOf(side.across)],
                    size: sizeAlong(frame, wide, tall, deep),
                },
            };
        }

        const seen = (turned.radius * 2) / perCentimetre;
        const deep = crossDepth(seen, seenAround, depth);
        // Its profile is listed the way its axis runs, which in some views is right to left.
        const runs = upright ? side.up[upAxis] : side.across[axisOf(side.across)];
        const ends = [turned.from, turned.to].map((end) => placeAt(frame, end, 0));
        const reach = Math.max(...turned.profile.map(([, at]) => at));
        const profile = turned.profile.map(
            ([radius, at]) => [radius, runs > 0 ? at : reach - at] as const,
        );

        return {
            ...common,
            kind: "solid",
            // As wide as it was measured, and no longer than its box: it runs on past the
            // end of that into the next part, which is still the next part's there.
            shows: upright
                ? { ...turned.rect, top: rect.top, bottom: rect.bottom }
                : { ...turned.rect, left: rect.left, right: rect.right },
            stamp: turned.stamp,
            depth: deep,
            part: straightPart(
                frame,
                {
                    ...flat,
                    shape: "lathe",
                    taper: 1,
                    profile: runs > 0 ? profile : profile.toReversed(),
                    // A teapot's lid is hollow, and from above it is shut.
                    hollow:
                        part.hollow &&
                        turned.profile[turned.profile.length - 1][0] > turned.radius * MIN_MOUTH,
                },
                runs > 0 ? { from: ends[0], to: ends[1] } : { from: ends[1], to: ends[0] },
                seen,
                deep,
            ),
        };
    }

    return (bar === null ? null : rod()) ?? block("block", depth * deepen);
}

/** Wheels in a row are one size and stand on one line, give or take this much of a radius. */
const ROW_SLACK = 0.35;

/** Off the middle of its wheel by less than this, against its own size, a hub is in the middle. */
const CENTRE_SLACK = 0.3;

/**
 * Makes the wheels along one side alike, and centres what is on them.
 *
 * Each was boxed and measured by itself. A wheel a pixel larger than its neighbour is an
 * unsteady hand, and a hub a pixel off its axle wobbles.
 */
export function evenRows(shapes: readonly Shaped[], frame: Frame): Shaped[] {
    const isRound = ({ kind }: Shaped) => kind === "disc" || kind === "ball";
    const radiusOf = ({ rect }: Shaped) => (sizeOf(rect)[0] + sizeOf(rect)[1]) / 4;
    const round = (shape: Shaped, [x, y]: Point, radius: number) =>
        encircle(
            shape,
            { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius },
            frame,
        );
    const evened = shapes.map((shape) => {
        // Described twice over, two are in one place, and have one say between them.
        const row = shapes
            .filter((other) => isOneOfRow(shape, other))
            .filter(
                ({ rect }, index, all) =>
                    all.findIndex(
                        (other) => centreOf(other.rect).join() === centreOf(rect).join(),
                    ) === index,
            );
        const radius = middleOf(row.map(radiusOf));

        if (
            !isRound(shape) ||
            row.length < 2 ||
            row.some((other) => Math.abs(radiusOf(other) - radius) > radius * ROW_SLACK)
        ) {
            return shape;
        }

        const [x, y] = centreOf(shape.rect).map((own, axis) => {
            const line = middleOf(row.map(({ rect }) => centreOf(rect)[axis]));

            return row.every(
                ({ rect }) => Math.abs(centreOf(rect)[axis] - line) < radius * ROW_SLACK,
            )
                ? line
                : own;
        });

        return round({ ...shape, depth: middleOf(row.map(({ depth }) => depth)) }, [x, y], radius);
    });

    return evened.map((shape) => {
        const wheel = evened.find((other) => {
            const [[x, y], [ox, oy]] = [centreOf(shape.rect), centreOf(other.rect)];

            return (
                other.kind === "disc" &&
                radiusOf(other) > radiusOf(shape) * 1.1 &&
                Math.hypot(x - ox, y - oy) < radiusOf(shape) * CENTRE_SLACK
            );
        });

        return isRound(shape) && wheel !== undefined
            ? round(shape, centreOf(wheel.rect), radiusOf(shape))
            : shape;
    });
}
