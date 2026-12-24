import type { ObjectPart, Vector3 } from "../types";
import { tiltMatrix } from "./assemble";
import { sharedName, type ReadPiece } from "./bars";
import {
    areaOf,
    centreOf,
    isOn,
    rectStamp,
    shareOf,
    sizeOf,
    type Cutting,
    type Rect,
} from "./square-shapes";
import type { Point } from "./trace";

/**
 * Which side of an object a photo shows, and where in the photo each of its parts is.
 *
 * The vision model says what the parts are and puts a box round each. Neither says which
 * way the object faces, but only from one side would the parts as described look like those
 * boxes: as wide against as tall, and as far from each other.
 */

/** One of the ways to look straight at an object, in its own directions. */
export type Side = {
    readonly yaw: number;
    readonly pitch: number;
    readonly across: Vector3;
    readonly up: Vector3;
    readonly toward: Vector3;
};

/** Round in quarter turns from the front toward +x, or looking straight down. */
function sideAt(quarters: number, above: boolean): Side {
    // In whole numbers, where a cosine would leave a zero that is not one.
    const [cosine, sine] = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
    ][(quarters + 4) % 4];

    return {
        yaw: (quarters * Math.PI) / 2,
        pitch: above ? Math.PI / 2 : 0,
        across: [cosine, 0, 0 - sine],
        up: above ? [0 - sine, 0, 0 - cosine] : [0, 1, 0],
        toward: above ? [0, 1, 0] : [sine, 0, cosine],
    };
}

/**
 * Likeliest first. Never from straight behind: where things are comes from the photo, so
 * a front and a back differ only in which way the finished model faces.
 */
const SIDES: readonly Side[] = [
    sideAt(0, false),
    sideAt(1, false),
    sideAt(-1, false),
    sideAt(0, true),
    sideAt(1, true),
    sideAt(-1, true),
    sideAt(2, true),
];

export const AXIS_INDEX = { x: 0, y: 1, z: 2 } as const;
export const AXES = ["x", "y", "z"] as const;

export function dot(a: Vector3, b: Vector3): number {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Which axis a direction runs along. */
export function axisOf(direction: Vector3): 0 | 1 | 2 {
    return direction[0] !== 0 ? 0 : direction[1] !== 0 ? 1 : 2;
}

/** The box round a part as a side sees it: across, up and toward the camera. */
type Span = { readonly low: Vector3; readonly high: Vector3 };

export function spanOf(part: ObjectPart, side: Side, mirrored: boolean): Span {
    const matrix = tiltMatrix(part.tilt);
    const low: [number, number, number] = [Infinity, Infinity, Infinity];
    const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];

    for (let corner = 0; corner < 8; corner += 1) {
        const [x, y, z] = part.size.map(
            (extent, axis) => ((corner >> axis) % 2 === 0 ? -extent : extent) / 2,
        );
        const [px, py, pz] = part.position.map(
            (middle, row) =>
                middle + matrix[row * 3] * x + matrix[row * 3 + 1] * y + matrix[row * 3 + 2] * z,
        );
        const point: Vector3 = [mirrored ? -px : px, py, pz];

        [side.across, side.up, side.toward].forEach((direction, axis) => {
            low[axis] = Math.min(low[axis], dot(point, direction));
            high[axis] = Math.max(high[axis], dot(point, direction));
        });
    }

    return { low, high };
}

/** The value with half the weight on either side of it. */
function balance(values: readonly (readonly [value: number, weight: number])[]): number {
    const sorted = values.toSorted((a, b) => a[0] - b[0]);
    const half = sorted.reduce((sum, [, weight]) => sum + weight, 0) / 2;
    let passed = 0;

    for (const [value, weight] of sorted) {
        passed += weight;

        if (passed >= half) {
            return value;
        }
    }

    return 0;
}

/** Every box the model drew for one thing it was asked about. */
export type Item = { readonly pieces: readonly number[]; readonly boxes: readonly Rect[] };

/** One of the places a described piece is in: itself, or its mirror image. */
type Copy = { readonly piece: number; readonly mirrored: boolean; readonly span: Span };

function copiesOf(indices: readonly number[], pieces: readonly ReadPiece[], side: Side): Copy[] {
    // Seen along x, a left and a right one are in the same place.
    const apart = side.toward[0] === 0;

    return indices.flatMap((piece) => {
        const { part } = pieces[piece];

        return [false, ...(apart && part.mirror ? [true] : [])].map((mirrored) => ({
            piece,
            mirrored,
            span: spanOf(part, side, mirrored),
        }));
    });
}

export function unionOf(rects: readonly Rect[]): Rect {
    return {
        left: Math.min(...rects.map(({ left }) => left)),
        top: Math.min(...rects.map(({ top }) => top)),
        right: Math.max(...rects.map(({ right }) => right)),
        bottom: Math.max(...rects.map(({ bottom }) => bottom)),
    };
}

/** How the described object lies in the picture, seen from one side. */
export type Reading = {
    readonly side: Side;
    /** Pixels to a described centimetre, each way. */
    readonly across: number;
    readonly up: number;
    /** Where the description's own origin falls. */
    readonly x: number;
    readonly y: number;
    readonly strays: number;
    readonly cost: number;
};

function expect({ across, up, x, y }: Reading, { low, high }: Span): Rect {
    return {
        left: x + low[0] * across,
        right: x + high[0] * across,
        top: y - high[1] * up,
        bottom: y - low[1] * up,
    };
}

function nearest([x, y]: Point, rects: readonly Rect[]): number {
    const away = rects.map(centreOf).map(([rx, ry]) => Math.hypot(rx - x, ry - y));

    return away.indexOf(Math.min(...away));
}

/**
 * The box for each copy: in order along the row when there is one apiece, since the
 * model's spacing is worse than its counting, and otherwise the nearest. With boxes to
 * spare no two copies share one: a row of wheels described as running across the tank was
 * all in its first wheel.
 */
function pairUp(expected: readonly Rect[], boxes: readonly Rect[]): number[] {
    const [here, there] = [expected.map(centreOf), boxes.map(centreOf)];

    if (expected.length === boxes.length) {
        const reach = [0, 1].map((axis) => {
            const values = there.map((point) => point[axis]);

            return Math.max(...values) - Math.min(...values);
        });
        const axis = reach[0] >= reach[1] ? 0 : 1;
        const order = (points: readonly Point[]) =>
            [...points.keys()].toSorted((a, b) => points[a][axis] - points[b][axis]);
        const [copies, places] = [order(here), order(there)];

        return expected.map((_, copy) => places[copies.indexOf(copy)]);
    }

    if (expected.length > boxes.length) {
        return here.map((point) => nearest(point, boxes));
    }

    const pairs = here.flatMap(([x, y], copy) =>
        there.map(([bx, by], box) => ({ copy, box, away: Math.hypot(bx - x, by - y) })),
    );
    const boxOf = new Map<number, number>();

    for (const { copy, box } of pairs.toSorted((a, b) => a.away - b.away)) {
        if (!boxOf.has(copy) && ![...boxOf.values()].includes(box)) {
            boxOf.set(copy, box);
        }
    }

    return here.map((_, copy) => boxOf.get(copy) ?? 0);
}

/** What a wrong shape and a wrong place cost at most, so that one bad box decides nothing. */
const MAX_SHAPE_MISS = 1.5;
const MAX_PLACE_MISS = 0.4;

/** Against describing the object wider or lower than the photo shows it. */
const STRETCH_COST = 0.3;

/** Few photos look straight down, and of a round thing the top looks like the front. */
const ABOVE_COST = 0.15;

/** Against a side from which the description does not say why things are where they are. */
const LAYOUT_COST = 0.5;

/** Parts all about one place, within this share of the photo, are laid out no way at all. */
const MIN_LAYOUT = 0.03;

/** A scale this many times the one the sizes give is not a scale but two stray numbers. */
const MAX_SCALE_MISS = 2;

/** An item's place as it was described, seen from one side, and where it is in the picture. */
type Placement = { readonly here: Point; readonly there: Point; readonly weight: number };

/**
 * How much of where things are the description leaves unexplained: 0 when they are laid out
 * just as it says, and 1 when it has them all in one place.
 *
 * Sizes are what a model mixes up. It wrote a helicopter's windows as wide as the photo shows
 * them and its tail straight behind it, and only one of the two can be seen from the front.
 */
function unexplained(
    places: readonly Placement[],
    scales: readonly [across: number, up: number],
    whole: number,
): number {
    const total = places.reduce((sum, { weight }) => sum + weight, 0);
    let [missed, spread] = [0, 0];

    for (const axis of [0, 1] as const) {
        const mean = (key: "here" | "there") =>
            places.reduce((sum, place) => sum + place[key][axis] * place.weight, 0) / total;
        const [here, there] = [mean("here"), mean("there")];
        let [described, both, seen] = [0, 0, 0];

        for (const place of places) {
            const [from, to] = [place.here[axis] - here, place.there[axis] - there];

            described += place.weight * from * from;
            both += place.weight * from * to;
            seen += place.weight * to * to;
        }

        // Never the other way round: a nose on the wrong side explains nothing.
        const scale =
            described < 1e-9
                ? 0
                : Math.min(scales[axis] * MAX_SCALE_MISS, Math.max(0, both / described));

        missed += seen - 2 * scale * both + scale * scale * described;
        spread += seen;
    }

    return spread / total < (whole * MIN_LAYOUT) ** 2 ? 0 : missed / spread;
}

/** How well the described parts would look like the boxes from one side. */
function readFrom(side: Side, items: readonly Item[], pieces: readonly ReadPiece[]): Reading {
    const known = items.map((item) => ({ ...item, copies: copiesOf(item.pieces, pieces, side) }));
    const sized = known.flatMap(({ boxes, copies }) =>
        boxes.map((box) => {
            const [width, height] = sizeOf(box);
            const ratios = copies.map(({ span: { low, high } }) => ({
                across: Math.log(width / Math.max(0.01, high[0] - low[0])),
                up: Math.log(height / Math.max(0.01, high[1] - low[1])),
            }));
            const closest = ratios.reduce((best, ratio) =>
                Math.abs(ratio.across - ratio.up) < Math.abs(best.across - best.up) ? ratio : best,
            );

            return { ...closest, weight: Math.sqrt(width * height) / boxes.length };
        }),
    );
    const across = balance(sized.map((ratio) => [ratio.across, ratio.weight]));
    const up = balance(sized.map((ratio) => [ratio.up, ratio.weight]));
    const total = sized.reduce((sum, { weight }) => sum + weight, 0);
    const shape = sized.reduce(
        (sum, ratio) =>
            sum +
            ratio.weight *
                Math.min(
                    MAX_SHAPE_MISS,
                    Math.abs(ratio.across - across - (ratio.up - up)) +
                        Math.abs(ratio.across - across + ratio.up - up) / 4,
                ),
        0,
    );
    const scaled = {
        side,
        across: Math.exp(across),
        up: Math.exp(up),
        x: 0,
        y: 0,
        strays: 0,
        cost: 0,
    };
    const offsets = known.flatMap(({ boxes, copies }) => {
        const expected = copies.map(({ span }) => expect(scaled, span));
        const matched =
            boxes.length === copies.length
                ? pairUp(expected, boxes).map((box, copy) => [expected[copy], boxes[box]] as const)
                : [[unionOf(expected), unionOf(boxes)] as const];

        return matched.map(([from, to]) => {
            const [[fx, fy], [tx, ty]] = [centreOf(from), centreOf(to)];

            return { x: tx - fx, y: ty - fy, weight: Math.sqrt(areaOf(to)) / matched.length };
        });
    });
    const reading = {
        ...scaled,
        x: balance(offsets.map(({ x, weight }) => [x, weight])),
        y: balance(offsets.map(({ y, weight }) => [y, weight])),
    };
    const whole = Math.hypot(...sizeOf(unionOf(items.flatMap(({ boxes }) => boxes))));
    const place = known.reduce((sum, { boxes, copies }) => {
        const expected = copies.map(({ span }) => centreOf(expect(reading, span)));

        return (
            sum +
            boxes.reduce((all, box) => {
                const [x, y] = centreOf(box);
                const miss = Math.min(...expected.map(([ex, ey]) => Math.hypot(ex - x, ey - y)));

                return (
                    all +
                    (Math.sqrt(areaOf(box)) / boxes.length) * Math.min(MAX_PLACE_MISS, miss / whole)
                );
            }, 0)
        );
    }, 0);

    const middleOfAll = (points: readonly Point[]): Point => [
        points.reduce((sum, [x]) => sum + x, 0) / points.length,
        points.reduce((sum, [, y]) => sum + y, 0) / points.length,
    ];
    const layout = unexplained(
        known.map(({ boxes, copies }) => ({
            here: middleOfAll(
                copies.map(({ span: { low, high } }) => [
                    (low[0] + high[0]) / 2,
                    -(low[1] + high[1]) / 2,
                ]),
            ),
            there: middleOfAll(boxes.map(centreOf)),
            weight: Math.sqrt(areaOf(unionOf(boxes))),
        })),
        [scaled.across, scaled.up],
        whole,
    );

    return {
        ...reading,
        strays: place / total,
        cost:
            (shape + place) / total +
            layout * LAYOUT_COST +
            Math.abs(across - up) * STRETCH_COST +
            (side.pitch === 0 ? 0 : ABOVE_COST) +
            SIDES.indexOf(side) * 0.005,
    };
}

/** The side the parts would look most like their boxes from. */
export function readSide(items: readonly Item[], pieces: readonly ReadPiece[]): Reading {
    return SIDES.map((side) => readFrom(side, items, pieces)).reduce((best, other) =>
        other.cost < best.cost ? other : best,
    );
}

/** One part where the photo shows it. */
export type Sighting = {
    readonly piece: number;
    readonly name: string;
    readonly rect: Rect;
    /** Described centimetres toward the camera, and from its front to its back. */
    readonly middle: number;
    readonly depth: number;
    /** There is another like it across x = 0, behind this one. */
    readonly mirror: boolean;
};

/** An unmarked part is believed when this much of where it would be is on the object. */
const MIN_BACKED = 0.6;

function isAlike(a: ObjectPart, b: ObjectPart): boolean {
    return (
        a.shape === b.shape &&
        a.size.every((extent, axis) => {
            const ratio = extent / b.size[axis];

            return ratio > 0.6 && ratio < 1.7;
        })
    );
}

/**
 * Where every part is.
 *
 * A part is as many times in the model as it has boxes: told of "road wheels" and asked
 * where they are, the vision model marks all five of them.
 */
export function sight(
    reading: Reading,
    items: readonly Item[],
    pieces: readonly ReadPiece[],
    cutting: Cutting | null,
): Sighting[] {
    const { side } = reading;
    const holds = (rect: Rect) =>
        cutting === null ||
        shareOf(rect, rectStamp(rect), (x, y) => isOn(cutting, x, y)) >= MIN_BACKED;
    const stand = (
        { piece, span: { low, high } }: Copy,
        rect: Rect,
        name = pieces[piece].part.name,
    ): Sighting => ({
        piece,
        name,
        rect,
        middle: (low[2] + high[2]) / 2,
        depth: high[2] - low[2],
        mirror: side.toward[0] !== 0 && pieces[piece].part.mirror,
    });
    const marked = items.flatMap(({ pieces: indices, boxes }) => {
        const copies = copiesOf(indices, pieces, side);
        const expected = copies.map(({ span }) => expect(reading, span));
        const pairs = pairUp(expected, boxes);
        const names = indices.map((piece) => pieces[piece].part.name);
        const [shared] = names.map(sharedName).toSorted((a, b) => a.length - b.length);
        // Marked as one thing and not as many of it as were described, they share a name, and
        // so does what was described as a row and once more besides.
        const isRow = names.some((name) => sharedName(name) !== name);
        const name = copies.length === boxes.length && !isRow ? undefined : shared;
        const placed = copies.flatMap((copy, index) => {
            const rect = boxes[pairs[index]];
            const twin = copies.findIndex(
                (other, at) =>
                    at < index && other.piece === copy.piece && pairs[at] === pairs[index],
            );

            if (twin === -1) {
                return [stand(copy, rect, name)];
            }

            // One box for a left and a right one: the other is across the middle, if there.
            const reflected = {
                ...rect,
                left: 2 * reading.x - rect.right,
                right: 2 * reading.x - rect.left,
            };

            return holds(reflected) ? [stand(copy, reflected, name)] : [];
        });
        const extra = boxes.flatMap((box, at) => {
            if (pairs.includes(at)) {
                return [];
            }

            return [stand(copies[nearest(centreOf(box), expected)], box, name)];
        });

        return [...placed, ...extra];
    });
    const seen = new Set(marked.map(({ piece }) => piece));
    const unmarked = copiesOf(
        [...pieces.keys()].filter(
            (piece) =>
                !seen.has(piece) &&
                // The same wheels described twice, and marked under the other name.
                ![...seen].some((other) => isAlike(pieces[piece].part, pieces[other].part)),
        ),
        pieces,
        side,
    ).flatMap((copy) => {
        const rect = expect(reading, copy.span);

        return holds(rect) ? [stand(copy, rect)] : [];
    });

    return [...marked, ...unmarked];
}
