import type { ObjectPart, ObjectSpec, PartOutline, PhotoPixels, Vector3 } from "../types";
import { numbered, sharedName, type ObjectPieces, type ReadPiece } from "./bars";
import type { PhotoCamera } from "./camera";
import { regions } from "./cut-out";
import type { PhotoMarks } from "./photo-fit";
import { closeUp, MIN_BACKING, onceEach, standForward, thinTo } from "./square-depth";
import {
    evenRows,
    layDown,
    placeAt,
    shapeOf,
    sizeAlong,
    type Frame,
    type Shaped,
} from "./square-part";
import {
    areaOf,
    centreOf,
    frameOf,
    heldShare,
    isOn,
    mastsOn,
    middleOf,
    MIN_INSIDE,
    rectStamp,
    shareOf,
    shareOut,
    sizeOf,
    thickest,
    thickness,
    type Cutting,
    type Rect,
} from "./square-shapes";
import { axisOf, readSide, sight, unionOf } from "./square-side";
import { traceRegion, type Point } from "./trace";

/**
 * Rebuilds an object from a photo that shows one side of it and no other.
 *
 * `fitToPhoto` looks for the camera, and expects one that stands at a corner and looks
 * down a little. Shown a tank drawn from the side it found a corner to stand at, 18°
 * off the nose, and stretched the tank until it agreed. Here the camera is known and
 * nothing is solved: where a part is in the picture is where it is, its outline there is
 * its shape, and the description is asked only for what a flat picture leaves out, which
 * is how deep each part is and how far toward the camera it stands.
 */

export type SquareView = {
    readonly spec: ObjectSpec;
    readonly camera: PhotoCamera;
    /** Which of x, y and z the photo looks along. */
    readonly facing: 0 | 1 | 2;
    /** The far side is like the near one, as a car's is and a clock's is not. */
    readonly isTwoSided: boolean;
    /** How far the parts are from where they were described, as a share of the picture. */
    readonly strays: number;
    /** The cut-out with the holes in its round parts filled, for taking colours from. */
    readonly object: Uint8Array | null;
};

/** How far a block's edge is eased, against the least it measures any way. */
const EASED_SHARE: Partial<Record<ObjectPart["shape"], number>> = {
    rounded_box: 0.12,
    cushion: 0.45,
};

/** Less of its box than this on the object: the cut-out lost the part, as white on white. */
const MIN_CUT_SHARE = 0.08;

/** Less of its box than this left for a block: all there is of it is other parts. */
const MIN_LEFT_SHARE = 0.03;

/** Sticking out by less than this share of the object is lying flush. */
const FLUSH_SHARE = 0.008;

/** Parts this near each other, as a share of the photo, are joined. */
const TOUCH_SHARE = 0.008;

/**
 * How deep the whole object can be, in finished centimetres.
 *
 * Read against its longest side in the photo and not taken as it stands, because the two
 * were remembered together and the photo is the one that is right about the size.
 */
function deepestOf(
    sizeCm: Vector3 | null,
    pieces: readonly ReadPiece[],
    { side, perCentimetre }: Frame,
    seen: Point,
): number {
    if (sizeCm === null) {
        return Infinity;
    }

    const reach = [0, 2].map((axis) =>
        pieces.reduce(
            (most, { part }) => Math.max(most, Math.abs(part.position[axis]) + part.size[axis] / 2),
            0,
        ),
    );
    // "85 long and 5 deep" of a rifle whose parts run along z, which is its depth.
    const isTurned = sizeCm[0] > sizeCm[2] !== reach[0] > reach[1];
    const said = isTurned ? [sizeCm[2], sizeCm[1], sizeCm[0]] : sizeCm;
    const [across, up] = [said[axisOf(side.across)], said[axisOf(side.up)]];
    const longest = seen[0] >= seen[1] ? seen[0] / across : seen[1] / up;

    return (said[axisOf(side.toward)] * longest) / perCentimetre;
}

/** The part cut along the edge of its own pixels, as deep as it was. */
function cutFrom(shaped: Shaped, bits: Uint8Array, cutting: Cutting, frame: Frame): Shaped {
    const rect = frameOf(bits, cutting.width);

    if (rect === null) {
        return shaped;
    }

    const { side, perCentimetre } = frame;
    const [x, y] = centreOf(rect);
    const [wide, tall] = sizeOf(rect).map((extent) => extent / perCentimetre);
    const traced = traceRegion({ ...cutting, inside: bits }, 0.4);
    // Bent into a handle or not, a rod is as deep as it is thick.
    const depth =
        shaped.kind === "tube"
            ? thickest(bits, cutting.width) / perCentimetre
            : shaped.kind === "handle"
              ? thickness(bits, cutting.width) / perCentimetre
              : shaped.depth;
    const outline: PartOutline = {
        faces: traced.map((rings) =>
            rings.map((ring) =>
                ring
                    .map(
                        ([px, py]) => [(px - x) / perCentimetre, (y - py) / perCentimetre] as const,
                    )
                    // Turned over with the picture, whose y runs down.
                    .toReversed(),
            ),
        ),
        across: side.across,
        up: side.up,
        edge:
            shaped.kind !== "block"
                ? Infinity
                : Math.min(wide, tall, depth) * (EASED_SHARE[shaped.part.shape] ?? 0),
        grain: 1 / perCentimetre,
    };

    return outline.faces.length === 0
        ? shaped
        : {
              ...shaped,
              rect,
              depth,
              stamp: (px, py) => {
                  const [column, row] = [Math.floor(px), Math.floor(py)];

                  return (
                      column >= 0 &&
                      row >= 0 &&
                      column < cutting.width &&
                      bits[row * cutting.width + column] === 1
                  );
              },
              part: {
                  ...shaped.part,
                  position: placeAt(frame, [x, y], 0),
                  size: sizeAlong(frame, wide, tall, depth),
                  outline,
              },
          };
}

/** `null` when nothing was marked, which leaves the picture and the parts with no scale in common. */
export function standSquare(
    { name, heightCm, sizeCm, pieces }: ObjectPieces,
    { boxes }: PhotoMarks,
    photo: Pick<PhotoPixels, "width" | "height">,
    object: Uint8Array | null,
): SquareView | null {
    const longer = Math.max(photo.width, photo.height);
    const cutting = object === null ? null : { width: photo.width, height: photo.height, object };
    const items = new Map<string, { pieces: readonly number[]; boxes: Rect[] }>();

    for (const { pieces: indices, left, top, right, bottom } of boxes) {
        if (!indices.every((piece) => piece in pieces)) {
            continue;
        }

        const key = indices.join();
        const item = items.get(key) ?? { pieces: indices, boxes: [] };

        item.boxes.push({
            left: (left * longer) / 1000,
            top: (top * longer) / 1000,
            right: (right * longer) / 1000,
            bottom: (bottom * longer) / 1000,
        });
        items.set(key, item);
    }

    if (items.size === 0) {
        return null;
    }

    const listed = [...items.values()];
    const reading = readSide(listed, pieces);
    const { side } = reading;
    const sightings = sight(reading, listed, pieces, cutting);
    const whole = unionOf(sightings.map(({ rect }) => rect));
    const height = whole.bottom - whole.top;
    const tall = heightCm > 0 ? heightCm : height / reading.up;
    const perCentimetre = side.pitch === 0 ? height / tall : Math.sqrt(reading.across * reading.up);
    const frame: Frame = {
        side,
        perCentimetre,
        x: reading.x,
        y: side.pitch === 0 ? whole.bottom : reading.y,
        // Lengths and depths are both read off the ground, and are wrong together.
        deepen: side.pitch === 0 ? Math.min(3, Math.max(1 / 3, reading.across / perCentimetre)) : 1,
    };
    const facing = axisOf(side.toward);
    const shapes = thinTo(
        evenRows(
            sightings.map((sighting) => {
                const [seen, piece] = layDown(sighting, pieces[sighting.piece], reading);

                return shapeOf(seen, piece, frame, reading, cutting);
            }),
            frame,
        ),
        deepestOf(sizeCm, pieces, frame, sizeOf(whole)),
        facing,
    );
    const nearness = {
        flush: (Math.max(...sizeOf(whole)) / perCentimetre) * FLUSH_SHARE,
        reach: longer * TOUCH_SHARE,
        facing,
    };
    // A wheel's spokes come as a box over a quarter of the wheel, and the wheel has them.
    const own = shapes.filter(
        (shape) =>
            !shape.isVague ||
            !shapes.some(
                (other) =>
                    areaOf(other.rect) > areaOf(shape.rect) &&
                    shareOf(shape.rect, rectStamp(shape.rect), rectStamp(other.rect)) >= MIN_INSIDE,
            ),
    );
    const cut = cutting === null ? own : cutBlocks(own, cutting, frame, nearness.flush, name);
    const placed = onceEach(closeUp(standForward(cut, cutting, nearness), nearness));
    // Both wings are the "left wing" when one was described and said to be mirrored.
    const nameOf = ({ part }: Shaped) => {
        const name = sharedName(part.name);
        const isOneOfTwo = new Set(
            placed.filter((other) => other.part.name === part.name).map(({ rect }) => rect),
        );

        return isOneOfTwo.size > 1 ? name.replace(/\b(left|right)\s+/i, "") : name;
    };
    const parts = placed.map((shape, index): ObjectPart => {
        const { part, middle, mirror } = shape;
        const alike = placed.filter((other) => nameOf(other) === nameOf(shape)).length;
        const before = placed.slice(0, index).filter((other) => nameOf(other) === nameOf(shape));

        const [x, y, z] = part.position.map((value, axis) => value + side.toward[axis] * middle);

        return {
            ...part,
            name: alike > 1 ? numbered(nameOf(shape), before.length + 1) : part.name,
            position: [x, y, z],
            mirror,
        };
    });

    return {
        spec: { name, heightCm: tall, parts, measured: true },
        camera: {
            yaw: side.yaw,
            pitch: side.pitch,
            nearness: 0,
            scale: (perCentimetre * 1000) / longer,
            x: (frame.x * 1000) / longer,
            y: (frame.y * 1000) / longer,
            pivot: 0,
        },
        facing: nearness.facing,
        // Seen from its side, a thing has another one. From its front it has a back, unless
        // it was described lengthways and has wheels at both.
        isTwoSided:
            side.toward[0] !== 0 ||
            placed.some(
                ({ part, middle, kind }) =>
                    kind === "disc" &&
                    placed.some((other) => other.part === part && other.middle !== middle),
            ),
        strays: reading.strays,
        object: cutting === null ? null : filledIn(cutting, placed),
    };
}

/**
 * The object with the holes in its round parts filled. A pale patch of a clock's dial was
 * taken for backdrop, and with the backdrop painted over the 4 went with it.
 */
function filledIn(cutting: Cutting, shapes: readonly Shaped[]): Uint8Array {
    const { width, height, object } = cutting;
    const round = shapes.filter(({ kind }) => kind === "disc" || kind === "ball");
    const whole = Uint8Array.from(object);

    for (const hole of regions(width, height, (pixel) => object[pixel] === 0)) {
        const places = hole.map((pixel): Point => [pixel % width, Math.floor(pixel / width)]);

        if (round.some(({ stamp }) => places.every(([x, y]) => stamp(x + 0.5, y + 0.5)))) {
            hole.forEach((pixel) => {
                whole[pixel] = 1;
            });
        }
    }

    return whole;
}

/** Every block and tube along its own pixels, and a block for what was in nobody's box. */
function cutBlocks(
    shapes: readonly Shaped[],
    cutting: Cutting,
    frame: Frame,
    flush: number,
    name: string,
): Shaped[] {
    const isRod = ({ kind }: Shaped) => kind === "tube" || kind === "handle";
    const isCut = (shape: Shaped) => shape.kind === "block" || isRod(shape);
    const held = shapes.map(({ rect, stamp }) => heldShare(cutting, rect, stamp));
    const { blocks, loose } = shareOut(
        cutting,
        shapes.map((shape) => ({
            rect: shape.shows,
            stamp: (x, y) => shape.stamp(x, y) && rectStamp(shape.shows)(x, y),
            isBlock: isCut(shape),
            isHandle: isRod(shape),
            // Settled for the whole row, or one wheel in five has a hole behind it.
            isBacked:
                (shape.kind === "disc" || shape.kind === "ball") &&
                middleOf(
                    held.filter(
                        (_, at) =>
                            shapes[at].kind === shape.kind &&
                            sharedName(shapes[at].part.name) === sharedName(shape.part.name),
                    ),
                ) >= MIN_BACKING,
            back: shape.middle - shape.depth / 2,
            front: shape.middle + shape.depth / 2,
        })),
        flush,
    );
    const deepest = Math.max(...shapes.map(({ depth }) => depth));
    /** A part nobody described, as deep as it is narrow. */
    const unnamed = (bits: Uint8Array, middle: number): Shaped => {
        const [pattern] = shapes;
        const rect = frameOf(bits, cutting.width) ?? pattern.rect;
        const [wide, tall] = sizeOf(rect).map((extent) => extent / frame.perCentimetre);

        return cutFrom(
            {
                ...pattern,
                kind: "block",
                mirror: false,
                middle,
                depth: Math.min(wide, tall, deepest),
                part: {
                    ...pattern.part,
                    name,
                    shape: "rounded_box",
                    axis: "y",
                    tilt: [0, 0, 0],
                    taper: 1,
                    profile: [],
                    hollow: false,
                },
            },
            bits,
            cutting,
            frame,
        );
    };
    const cut = shapes.flatMap((shape, index) => {
        const bits = blocks[index];
        const onObject = shareOf(shape.rect, shape.stamp, (x, y) => isOn(cutting, x, y));

        if (bits === null || onObject < MIN_CUT_SHARE) {
            return [shape];
        }

        const filled = bits.reduce((sum, bit) => sum + bit, 0);

        if (filled < areaOf(shape.rect) * MIN_LEFT_SHARE) {
            return [];
        }

        const masts =
            shape.kind === "block" && frame.side.pitch === 0
                ? mastsOn(bits, cutting, shape.depth * frame.perCentimetre)
                : [];
        const body =
            masts.length === 0
                ? bits
                : bits.map((bit, pixel) => (masts.some((mast) => mast[pixel] === 1) ? 0 : bit));

        return [
            cutFrom(shape, body, cutting, frame),
            ...masts.map((mast) => unnamed(mast, shape.middle)),
        ];
    });

    return [...cut, ...loose.map((bits) => unnamed(bits, 0))];
}
