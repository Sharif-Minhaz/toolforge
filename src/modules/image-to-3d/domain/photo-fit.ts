import { PART_AXES, type ObjectPart, type Vector3 } from "../types";
import { placeBar, type Bar, type ReadPiece } from "./bars";
import { isUpright } from "./locate-request";
import { projector, type PhotoCamera } from "./camera";
import { outlineDirection } from "./cut-out";

/**
 * Moves the described parts until they land where the photo shows them.
 *
 * The first answer has the right parts joined the right way at remembered
 * proportions. The second has a box round each part in the picture. This solves
 * for the camera that relates the two and for the part coordinates that make
 * them agree. One photo gives no depth by itself, but a left/right pair is one
 * shape seen from two sides, which does.
 *
 * Nothing here can add, drop or detach a part. Coordinates that were equal are
 * tied, so a leg that met the seat still meets it once both have moved, and every
 * coordinate is held loosely to its first value, so a part the photo says nothing
 * about goes where its neighbours go.
 */

/** A part's box in the picture, in thousandths of the longer side. */
export type PhotoBox = {
    /** Indices of the pieces this may be: several when the question grouped them. */
    readonly pieces: readonly number[];
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
};

/** The middle of an upright part's two ends in the picture, in the same units. */
export type PhotoLine = {
    readonly pieces: readonly number[];
    readonly bottom: readonly [across: number, down: number];
    readonly top: readonly [across: number, down: number];
};

export type PhotoMarks = {
    readonly boxes: readonly PhotoBox[];
    readonly lines: readonly PhotoLine[];
    /** `outlineReach` of the whole object, when the photo could be cut out. */
    readonly outline?: readonly number[];
};

/** A photo nothing was found in: the object keeps the proportions it was described with. */
export const NO_MARKS: PhotoMarks = { boxes: [], lines: [] };

export type PhotoFit = {
    readonly pieces: ReadPiece[];
    readonly camera: PhotoCamera;
    /** Typical miss of a box edge after the fit, in thousandths of the picture. */
    readonly error: number;
};

/** Without an outline, fewer boxes than this do not pin down six camera numbers. */
const MIN_BOXES = 3;

/** Past this typical miss the boxes and the parts are not the same object. */
const MAX_ERROR = 45;

/** One unit of residual: a hundredth of the picture, or of the object. */
const PICTURE_UNIT = 10;
const OBJECT_SHARE = 0.01;

/** Where a miss stops counting square and starts counting straight, in units. */
const HUBER = 1.5;

/** How hard each kind of evidence pulls, against a box edge at 1. */
const WEIGHT_HIDDEN_EDGE = 0.45;
const WEIGHT_HIDDEN_TOP = 0.12;
const WEIGHT_PRIOR = 0.05;
const WEIGHT_THICKNESS = 1.5;
const WEIGHT_PANEL_WIDTH = 0.12;

/** A block grown or shrunk by this share of itself costs one unit, thick or thin. */
const EXTENT_CHANGE = 0.2;

/** The same for how tall a slat is. */
const SLAT_CHANGE = 0.3;
const WEIGHT_ROUND = 1.5;
const WEIGHT_TIE = 0.5;
const WEIGHT_LEAN = 0.12;
const WEIGHT_LEVEL = 3;
const WEIGHT_CENTRE = 1;
const WEIGHT_ORDER = 1.5;
const WEIGHT_CONTACT = 2;

/** Coordinates this close, as a share of the object, were meant to be the same. */
const TIE_SHARE = 0.035;

const CAMERA_VALUES = 6;

/** A part as the numbers the solver moves: two corners or two ends, and a cross-section. */
const VALUES_PER_PIECE = 8;

type Corner = readonly [number, number, number];

/** A ring this far off the middle, as a share of its width, is a handle. */
const HANDLE_OFFSET = 0.3;

/** The axis a handle sticks out along and which way, or `null` for any other part. */
function handleSide(part: ObjectPart): { axis: 0 | 2; side: number } | null {
    const axis = part.axis === "z" ? 0 : part.axis === "x" ? 2 : null;

    return part.shape === "torus" &&
        axis !== null &&
        Math.abs(part.position[axis]) > part.size[axis] * HANDLE_OFFSET
        ? { axis, side: Math.sign(part.position[axis]) }
        : null;
}

/** Points on a unit shape whose projections span the shape's own outline. */
function outlineOf(part: ObjectPart): Corner[] {
    const ring = Array.from({ length: 12 }, (_, step) => (step / 12) * Math.PI * 2);

    switch (part.shape) {
        case "box":
        case "rounded_box":
        case "cushion":
            return [-1, 1].flatMap((x) =>
                [-1, 1].flatMap((y) => [-1, 1].map((z): Corner => [x, y, z])),
            );
        case "torus": {
            // Only the outer half of a handle is built; the rest is in the body.
            const handle = handleSide(part);

            return ring.flatMap((angle): Corner[] => {
                const [a, b] = [Math.cos(angle), Math.sin(angle)];

                return handle !== null && a * handle.side < -0.01
                    ? []
                    : [-1, 1].map((end): Corner =>
                          part.axis === "y"
                              ? [a, end, b]
                              : part.axis === "x"
                                ? [end, b, a]
                                : [a, b, end],
                      );
            });
        }
        case "sphere":
            return [-0.7, 0, 0.7].flatMap((height) => [
                ...ring.map((angle): Corner => {
                    const radius = Math.sqrt(1 - height * height);

                    return [radius * Math.cos(angle), height, radius * Math.sin(angle)];
                }),
                [0, 1, 0] as const,
                [0, -1, 0] as const,
            ]);
        default:
            return [-1, 1].flatMap((end) =>
                ring.map((angle): Corner => {
                    const narrowed = end === 1 ? topShare(part) : 1;
                    const [a, b] = [Math.cos(angle) * narrowed, Math.sin(angle) * narrowed];

                    return part.axis === "y"
                        ? [a, end, b]
                        : part.axis === "x"
                          ? [end, a, b]
                          : [a, b, end];
                }),
            );
    }
}

function topShare(part: ObjectPart): number {
    return part.shape === "cone" ? 0 : part.shape === "cylinder" ? part.taper : 1;
}

type Model = {
    readonly pieces: readonly ReadPiece[];
    readonly outlines: readonly Corner[][];
    /** Object size in centimetres: the unit misses are measured in. */
    readonly size: number;
    readonly pivot: number;
};

function initialValues(pieces: readonly ReadPiece[]): number[] {
    return pieces.flatMap(({ part, bar }) =>
        bar === null
            ? [
                  ...part.position.map((value, axis) => value - part.size[axis] / 2),
                  ...part.position.map((value, axis) => value + part.size[axis] / 2),
                  0,
                  0,
              ]
            : [...bar.from, ...bar.to, bar.width, bar.thickness],
    );
}

/** A unit outline point carried onto the piece the solver is holding. */
function placeCorner(
    piece: ReadPiece,
    values: readonly number[],
    offset: number,
    [ux, uy, uz]: Corner,
): Vector3 {
    const near: Vector3 = [values[offset], values[offset + 1], values[offset + 2]];
    const far: Vector3 = [values[offset + 3], values[offset + 4], values[offset + 5]];

    if (piece.bar === null) {
        return [
            near[0] + ((ux + 1) / 2) * (far[0] - near[0]),
            near[1] + ((uy + 1) / 2) * (far[1] - near[1]),
            near[2] + ((uz + 1) / 2) * (far[2] - near[2]),
        ];
    }

    const [width, thickness] = [values[offset + 6] / 2, values[offset + 7] / 2];
    const main = piece.part.axis;
    const share = ((main === "x" ? ux : main === "y" ? uy : uz) + 1) / 2;
    const across: Vector3 =
        main === "y"
            ? [ux * width, 0, uz * thickness]
            : main === "z"
              ? [ux * width, uy * thickness, 0]
              : [0, uy * thickness, uz * width];

    return [
        near[0] + share * (far[0] - near[0]) + across[0],
        near[1] + share * (far[1] - near[1]) + across[1],
        near[2] + share * (far[2] - near[2]) + across[2],
    ];
}

type Edges = [left: number, top: number, right: number, bottom: number];

function projectedBox(
    model: Model,
    camera: PhotoCamera,
    values: readonly number[],
    piece: number,
    mirrored: boolean,
): Edges {
    const box: Edges = [Infinity, Infinity, -Infinity, -Infinity];
    const project = projector(camera);

    for (const corner of model.outlines[piece]) {
        const [x, y, z] = placeCorner(
            model.pieces[piece],
            values,
            CAMERA_VALUES + piece * VALUES_PER_PIECE,
            corner,
        );
        const [across, down] = project([mirrored ? -x : x, y, z]);

        box[0] = Math.min(box[0], across);
        box[1] = Math.min(box[1], down);
        box[2] = Math.max(box[2], across);
        box[3] = Math.max(box[3], down);
    }

    return box;
}

/** The six camera numbers, each scaled so that one unit of it moves the picture about as much. */
function cameraFrom(values: readonly number[], model: Model): PhotoCamera {
    return {
        yaw: values[0],
        pitch: values[1],
        nearness: values[2] / model.size,
        scale: (values[3] * 1000) / model.size,
        x: values[4] * 1000,
        y: values[5] * 1000,
        pivot: model.pivot,
    };
}

type Copy = { readonly piece: number; readonly mirrored: boolean };
type Match = Copy & { readonly box: PhotoBox };
type LineMatch = Copy & { readonly line: PhotoLine };

/** One residual with the few values it depends on, so the solver can skip the rest. */
type Residual = {
    readonly uses: readonly number[];
    readonly robust: boolean;
    readonly evaluate: (values: readonly number[]) => number[];
};

function edgeWeights(model: Model, piece: number, predicted: Edges, seen: Edges): Edges {
    // A part reaching past its box is usually hidden there, by the seat over a
    // leg or the cushion before a rail. A box reaching past its part is a part
    // that is too small.
    const upright = isUpright(model.pieces[piece]);
    // And a box round an armrest takes in the post it bends down into, so what
    // is below a rail in its box is not the rail.
    const level =
        model.pieces[piece].bar !== null &&
        !upright &&
        !runsAcross(model.pieces[piece]) &&
        seen[3] - seen[1] > (predicted[3] - predicted[1]) * 1.5;

    return [
        predicted[0] < seen[0] ? WEIGHT_HIDDEN_EDGE : 1,
        predicted[1] < seen[1] ? (upright ? WEIGHT_HIDDEN_TOP : WEIGHT_HIDDEN_EDGE) : 1,
        predicted[2] > seen[2] ? WEIGHT_HIDDEN_EDGE : 1,
        predicted[3] > seen[3] ? WEIGHT_HIDDEN_EDGE : level ? WEIGHT_HIDDEN_TOP : 1,
    ];
}

function boxMisses(model: Model, values: readonly number[], match: Match): number[] {
    const { box, piece, mirrored } = match;
    const predicted = projectedBox(model, cameraFrom(values, model), values, piece, mirrored);
    const seen: Edges = [box.left, box.top, box.right, box.bottom];
    const weights = edgeWeights(model, piece, predicted, seen);

    return predicted.map((edge, index) => ((edge - seen[index]) / PICTURE_UNIT) * weights[index]);
}

/** How far an upright's two ends lie from the line drawn along it. */
function lineMisses(model: Model, values: readonly number[], match: LineMatch): number[] {
    const { line, piece, mirrored } = match;

    const project = projector(cameraFrom(values, model));
    const offset = CAMERA_VALUES + piece * VALUES_PER_PIECE;
    const end = (first: number) => {
        const [x, y, z] = [values[first], values[first + 1], values[first + 2]];

        return project([mirrored ? -x : x, y, z]);
    };
    const ends = [end(offset), end(offset + 3)];
    // Lower in the picture is a larger number.
    const [low, high] = ends[0][1] >= ends[1][1] ? ends : [ends[1], ends[0]];
    const hidden = high[1] < line.top[1] ? WEIGHT_HIDDEN_TOP : 1;
    const slope = (line.top[0] - line.bottom[0]) / Math.min(-1, line.top[1] - line.bottom[1]);
    const acrossAt = (down: number) => line.bottom[0] + (down - line.bottom[1]) * slope;

    return [
        (low[0] - acrossAt(low[1])) / PICTURE_UNIT,
        (low[1] - line.bottom[1]) / PICTURE_UNIT,
        (high[0] - acrossAt(high[1])) / PICTURE_UNIT,
        ((high[1] - line.top[1]) / PICTURE_UNIT) * hidden,
    ];
}

function huberCost(miss: number): number {
    const size = Math.abs(miss);

    return size <= HUBER ? size * size : HUBER * (2 * size - HUBER);
}

function copiesOf(model: Model): Copy[] {
    return model.pieces.flatMap(({ part }, piece) =>
        part.mirror
            ? [
                  { piece, mirrored: false },
                  { piece, mirrored: true },
              ]
            : [{ piece, mirrored: false }],
    );
}

/** Each mark to the copy of a part it fits best, best fits first, each used once. */
function assign<Mark extends { readonly pieces: readonly number[] }>(
    model: Model,
    marks: readonly Mark[],
    misses: (mark: Mark, copy: Copy) => number[],
): (Copy & { mark: Mark })[] {
    const copies = copiesOf(model);
    const options = marks.flatMap((mark) =>
        copies
            .filter(({ piece }) => mark.pieces.includes(piece))
            .map((copy) => ({
                match: { mark, ...copy },
                cost: misses(mark, copy).reduce((sum, miss) => sum + huberCost(miss), 0),
            })),
    );
    const taken = new Set<string>();
    const used = new Set<Mark>();
    const matches: (Copy & { mark: Mark })[] = [];

    for (const { match } of options.toSorted((a, b) => a.cost - b.cost)) {
        const key = `${match.piece}:${match.mirrored}`;

        if (!taken.has(key) && !used.has(match.mark)) {
            taken.add(key);
            used.add(match.mark);
            matches.push(match);
        }
    }

    return matches;
}

type Direction = readonly [number, number];

/** The part standing furthest out in some directions, and how far out the photo has it there. */
type ReachMatch = Copy & {
    readonly seen: readonly { readonly direction: Direction; readonly reach: number }[];
};

type Matches = {
    readonly boxes: readonly Match[];
    readonly lines: readonly LineMatch[];
    readonly reaches: readonly ReachMatch[];
};

/** Where a copy's own outline falls in the picture. */
function pointsOfCopy(
    model: Model,
    camera: PhotoCamera,
    values: readonly number[],
    { piece, mirrored }: Copy,
): Vector3[] {
    const project = projector(camera);

    return model.outlines[piece].map((corner) => {
        const [x, y, z] = placeCorner(
            model.pieces[piece],
            values,
            CAMERA_VALUES + piece * VALUES_PER_PIECE,
            corner,
        );

        return project([mirrored ? -x : x, y, z]);
    });
}

function reachOf(points: readonly Vector3[], [right, below]: Direction): number {
    let most = -Infinity;

    for (const [across, down] of points) {
        most = Math.max(most, across * right + down * below);
    }

    return most;
}

/**
 * Which part makes the outline in each direction, from where things stand now.
 * Settled once a round like the other matches, so a residual moves one part and
 * not all of them.
 */
function matchOutline(
    model: Model,
    values: readonly number[],
    outline: readonly number[],
): ReachMatch[] {
    const camera = cameraFrom(values, model);
    const copies = copiesOf(model).map((copy) => ({
        copy,
        points: pointsOfCopy(model, camera, values, copy),
        seen: [] as { direction: Direction; reach: number }[],
    }));

    outline.forEach((reach, index) => {
        const direction = outlineDirection(index);

        copies
            .map((candidate) => ({ candidate, at: reachOf(candidate.points, direction) }))
            .reduce((most, next) => (next.at > most.at ? next : most))
            .candidate.seen.push({ direction, reach });
    });

    return copies.flatMap(({ copy, seen }) => (seen.length === 0 ? [] : [{ ...copy, seen }]));
}

function matchMarks(model: Model, values: readonly number[], marks: PhotoMarks): Matches {
    return {
        boxes: assign(model, marks.boxes, (box, copy) =>
            boxMisses(model, values, { box, ...copy }),
        ).map(({ mark, ...copy }) => ({ box: mark, ...copy })),
        lines: assign(model, marks.lines, (line, copy) =>
            lineMisses(model, values, { line, ...copy }),
        ).map(({ mark, ...copy }) => ({ line: mark, ...copy })),
        reaches: matchOutline(model, values, marks.outline ?? []),
    };
}

function markResiduals(model: Model, matches: Matches, moveParts: boolean): Residual[] {
    const uses = (piece: number) => [
        ...Array.from({ length: CAMERA_VALUES }, (_, index) => index),
        ...(moveParts
            ? Array.from(
                  { length: model.pieces[piece].bar === null ? 6 : VALUES_PER_PIECE },
                  (_, index) => CAMERA_VALUES + piece * VALUES_PER_PIECE + index,
              )
            : []),
    ];

    return [
        ...matches.boxes.map((match): Residual => ({
            uses: uses(match.piece),
            robust: true,
            evaluate: (values) => boxMisses(model, values, match),
        })),
        ...matches.lines.map((match): Residual => ({
            uses: uses(match.piece),
            robust: true,
            evaluate: (values) => lineMisses(model, values, match),
        })),
        ...matches.reaches.map((match): Residual => ({
            uses: uses(match.piece),
            robust: true,
            evaluate: (values) => {
                const points = pointsOfCopy(model, cameraFrom(values, model), values, match);

                return match.seen.map(
                    ({ direction, reach }) => (reachOf(points, direction) - reach) / PICTURE_UNIT,
                );
            },
        })),
    ];
}

type Coordinate = { readonly index: number; readonly axis: number; readonly piece: number };

function overlapsFootprint(a: ObjectPart, b: ObjectPart): boolean {
    return [0, 2].every(
        (axis) => Math.abs(a.position[axis] - b.position[axis]) < (a.size[axis] + b.size[axis]) / 2,
    );
}

/** A rail from side to side, such as a slat: nothing bends down out of its ends. */
function runsAcross({ part, bar }: ReadPiece): boolean {
    return bar !== null && part.axis === "x";
}

/** Wide for its depth: a backrest or a back cushion rather than a post. */
function isPanel(bar: Bar): boolean {
    return bar.width > bar.thickness * 2.5;
}

/** What keeps the object itself while its proportions change. */
function shapeResiduals(model: Model, start: readonly number[]): Residual[] {
    const unit = model.size * OBJECT_SHARE;
    const residuals: Residual[] = [];
    const hold = (index: number, weight: number) =>
        residuals.push({
            uses: [index],
            robust: false,
            evaluate: (values) => [((values[index] - start[index]) / unit) * weight],
        });
    const tie = (a: number, b: number, weight: number) =>
        residuals.push({
            uses: [a, b],
            robust: true,
            evaluate: (values) => [
                ((values[a] - values[b] - (start[a] - start[b])) / unit) * weight,
            ],
        });
    const coordinates: Coordinate[] = [];
    const tieWeight = (a: Coordinate, b: Coordinate) => {
        if (a.piece !== b.piece) {
            return WEIGHT_TIE;
        }

        // An upright may lean. A rail that was level is level.
        return isUpright(model.pieces[a.piece])
            ? WEIGHT_LEAN
            : a.axis === 1
              ? WEIGHT_LEVEL
              : WEIGHT_TIE;
    };

    for (const [piece, { part, bar }] of model.pieces.entries()) {
        const offset = CAMERA_VALUES + piece * VALUES_PER_PIECE;

        for (let value = 0; value < 6; value += 1) {
            hold(offset + value, WEIGHT_PRIOR);
            coordinates.push({ index: offset + value, axis: value % 3, piece });
        }

        if (bar !== null) {
            // A box does measure how wide a panel is, just not how thick a leg is.
            hold(offset + 6, isPanel(bar) ? WEIGHT_PANEL_WIDTH : WEIGHT_THICKNESS);
            // And how tall a slat is, which is what is seen of one from the front.
            if (runsAcross({ part, bar })) {
                residuals.push({
                    uses: [offset + 7],
                    robust: false,
                    evaluate: (values) => [
                        Math.log(Math.max(unit / 10, values[offset + 7]) / start[offset + 7]) /
                            SLAT_CHANGE,
                    ],
                });
            } else {
                hold(offset + 7, WEIGHT_THICKNESS);
            }
        }

        if (bar === null) {
            const extents = [0, 1, 2].map(
                (axis) => (values: readonly number[]) =>
                    values[offset + 3 + axis] - values[offset + axis],
            );
            const cross = part.axis === "x" ? [1, 2] : part.axis === "y" ? [0, 2] : [0, 1];
            const round = !["box", "rounded_box", "cushion"].includes(part.shape);

            for (const extent of extents) {
                residuals.push({
                    uses: Array.from({ length: 6 }, (_, index) => offset + index),
                    robust: true,
                    evaluate: (values) => [
                        Math.log(Math.max(unit, extent(values)) / Math.max(unit, extent(start))) /
                            EXTENT_CHANGE,
                    ],
                });
            }

            // What was round stays round: a wheel is not an oval.
            if (round && Math.abs(part.size[cross[0]] / part.size[cross[1]] - 1) < 0.1) {
                residuals.push({
                    uses: Array.from({ length: 6 }, (_, index) => offset + index),
                    robust: false,
                    evaluate: (values) => [
                        ((extents[cross[0]](values) - extents[cross[1]](values)) / unit) *
                            WEIGHT_ROUND,
                    ],
                });
            }
        }

        // Where the builder will put a handle: its middle on the body's surface.
        // Left out in the air it stuck out too far, and the camera walked round
        // the mug until it looked shorter.
        const handle = handleSide(part);
        const holder =
            handle === null
                ? -1
                : model.pieces.findIndex(
                      (other) =>
                          other.bar === null &&
                          other.part.shape !== "torus" &&
                          Math.abs(other.part.position[1] - part.position[1]) <
                              other.part.size[1] / 2,
                  );

        if (handle !== null && holder !== -1) {
            const surface =
                CAMERA_VALUES + holder * VALUES_PER_PIECE + handle.axis + (handle.side > 0 ? 3 : 0);
            const ends = [offset + handle.axis, offset + handle.axis + 3];

            residuals.push({
                uses: [...ends, surface],
                robust: false,
                evaluate: (values) => [
                    (values[ends[0]] + values[ends[1]]) / 2 / unit - values[surface] / unit,
                ],
            });
        }

        // A single part in the middle stays in the middle: the object is
        // symmetric, and that is what the pairs' depth is measured against.
        if (!part.mirror && Math.abs(part.position[0]) < model.size * 0.02) {
            residuals.push({
                uses: [offset, offset + 3],
                robust: false,
                evaluate: (values) =>
                    // Both ends of an upright, or it would roll to one side.
                    isUpright(model.pieces[piece])
                        ? [
                              (values[offset] / unit) * WEIGHT_CENTRE,
                              (values[offset + 3] / unit) * WEIGHT_CENTRE,
                          ]
                        : [((values[offset] + values[offset + 3]) / 2 / unit) * WEIGHT_CENTRE],
            });
        }
    }

    for (const [first, a] of coordinates.entries()) {
        for (const b of coordinates.slice(first + 1)) {
            if (
                a.axis === b.axis &&
                Math.abs(start[a.index] - start[b.index]) <= model.size * TIE_SHARE
            ) {
                tie(a.index, b.index, tieWeight(a, b));
            }
        }
    }

    // Parts that met still meet. A tie lets go when pulled hard enough, and a
    // chair seen from the front pulled its front legs clear of the seat.
    const spanOf = (values: readonly number[], piece: number, axis: number) => {
        const offset = CAMERA_VALUES + piece * VALUES_PER_PIECE;
        const [near, far] = [values[offset + axis], values[offset + 3 + axis]];

        return [Math.min(near, far), Math.max(near, far)] as const;
    };
    /**
     * How far a piece reaches along an axis, where it comes nearest `other`. A bar
     * is asked there and not over its whole length: a leg leaning in under the
     * seat with its foot counted as touching it while its top stood clear behind.
     */
    const extentNear = (values: readonly number[], piece: number, other: number, axis: number) => {
        const { part, bar } = model.pieces[piece];
        const main = PART_AXES.indexOf(part.axis);

        if (bar === null || axis === main) {
            return spanOf(values, piece, axis);
        }

        const offset = CAMERA_VALUES + piece * VALUES_PER_PIECE;
        const [ours, theirs] = [spanOf(values, piece, main), spanOf(values, other, main)];
        const meeting =
            (Math.max(ours[0], theirs[0]) + Math.min(ours[1], theirs[1])) / 2 -
            values[offset + main];
        const length = values[offset + 3 + main] - values[offset + main];
        const share = Math.min(1, Math.max(0, meeting / (Math.abs(length) < 1e-6 ? 1 : length)));
        const middle =
            values[offset + axis] + share * (values[offset + 3 + axis] - values[offset + axis]);
        const around =
            values[offset + (axis === 1 || (axis === 2 && part.axis === "y") ? 7 : 6)] / 2;

        return [middle - around, middle + around] as const;
    };
    const gapBetween = (values: readonly number[], first: number, second: number, axis: number) => {
        const a = extentNear(values, first, second, axis);
        const b = extentNear(values, second, first, axis);

        return Math.max(0, a[0] - b[1], b[0] - a[1]);
    };
    const usesOf = (piece: number) =>
        Array.from(
            { length: VALUES_PER_PIECE },
            (_, index) => CAMERA_VALUES + piece * VALUES_PER_PIECE + index,
        );

    for (let first = 0; first < model.pieces.length; first += 1) {
        for (let second = first + 1; second < model.pieces.length; second += 1) {
            const met = [0, 1, 2].every(
                (axis) => gapBetween(start, first, second, axis) < model.size * TIE_SHARE,
            );

            if (met) {
                residuals.push({
                    uses: [...usesOf(first), ...usesOf(second)],
                    robust: false,
                    evaluate: (values) =>
                        [0, 1, 2].map(
                            (axis) =>
                                (gapBetween(values, first, second, axis) / unit) * WEIGHT_CONTACT,
                        ),
                });
            }
        }
    }

    // What lay on top still does. The box round a seat's frame takes in the
    // cushion on it, and the frame grew until it swallowed the cushion.
    for (const [upper, a] of model.pieces.entries()) {
        for (const [lower, b] of model.pieces.entries()) {
            const top = CAMERA_VALUES + upper * VALUES_PER_PIECE + 4;
            const under = CAMERA_VALUES + lower * VALUES_PER_PIECE + 4;
            const gap = start[top] - start[under];

            const stacked = a.bar === null ? !isUpright(b) : runsAcross(a) && runsAcross(b);

            if (stacked && gap > 0 && overlapsFootprint(a.part, b.part)) {
                residuals.push({
                    uses: [top, under],
                    robust: false,
                    evaluate: (values) => [
                        (Math.max(0, gap * 0.7 - (values[top] - values[under])) / unit) *
                            WEIGHT_ORDER,
                    ],
                });
            }
        }
    }

    // The ground is flat: whatever stood on it still does.
    for (const { index, axis } of coordinates) {
        if (axis === 1 && Math.abs(start[index]) < model.size * 0.02) {
            hold(index, 2);
        }
    }

    return residuals;
}

function totalCost(residuals: readonly Residual[], values: readonly number[]): number {
    let cost = 0;

    for (const { evaluate, robust } of residuals) {
        for (const miss of evaluate(values)) {
            cost += robust ? huberCost(miss) : miss * miss;
        }
    }

    return cost;
}

/** Solves `matrix · x = right` for a symmetric positive matrix; `null` if it is not. */
function solveCholesky(matrix: Float64Array[], right: Float64Array): Float64Array | null {
    const size = right.length;
    const lower = matrix.map((row) => Float64Array.from(row));

    for (let column = 0; column < size; column += 1) {
        for (let row = column; row < size; row += 1) {
            let sum = lower[row][column];

            for (let index = 0; index < column; index += 1) {
                sum -= lower[row][index] * lower[column][index];
            }

            if (row === column) {
                if (sum <= 1e-12) {
                    return null;
                }

                lower[row][column] = Math.sqrt(sum);
            } else {
                lower[row][column] = sum / lower[column][column];
            }
        }
    }

    const solution = Float64Array.from(right);

    for (let row = 0; row < size; row += 1) {
        for (let index = 0; index < row; index += 1) {
            solution[row] -= lower[row][index] * solution[index];
        }

        solution[row] /= lower[row][row];
    }

    for (let row = size - 1; row >= 0; row -= 1) {
        for (let index = row + 1; index < size; index += 1) {
            solution[row] -= lower[index][row] * solution[index];
        }

        solution[row] /= lower[row][row];
    }

    return solution;
}

const DIFFERENCE = 1e-4;

/**
 * Levenberg–Marquardt with numeric derivatives, taken only for the values each
 * residual uses. Forty parts are three hundred unknowns and a few thousand
 * residuals, nearly all of which touch two.
 */
function minimise(
    residuals: readonly Residual[],
    start: readonly number[],
    active: number,
    steps: number,
): { values: number[]; cost: number } {
    let values = [...start];
    let cost = totalCost(residuals, values);
    let damping = 1e-2;

    for (let step = 0; step < steps; step += 1) {
        const normal = Array.from({ length: active }, () => new Float64Array(active));
        const gradient = new Float64Array(active);

        for (const { uses, robust, evaluate } of residuals) {
            const base = evaluate(values);
            const slopes = uses.map((index) => {
                const held = values[index];
                const nudge = DIFFERENCE * Math.max(1, Math.abs(held));

                values[index] = held + nudge;

                const moved = evaluate(values);

                values[index] = held;

                return moved.map((miss, row) => (miss - base[row]) / nudge);
            });

            for (const [row, miss] of base.entries()) {
                const weight = robust && Math.abs(miss) > HUBER ? HUBER / Math.abs(miss) : 1;

                for (const [a, first] of uses.entries()) {
                    gradient[first] -= weight * slopes[a][row] * miss;

                    for (const [b, second] of uses.entries()) {
                        normal[first][second] += weight * slopes[a][row] * slopes[b][row];
                    }
                }
            }
        }

        let improved = false;

        for (let attempt = 0; attempt < 6 && !improved; attempt += 1) {
            const damped = normal.map((row, index) => {
                const copy = Float64Array.from(row);

                copy[index] += damping * (row[index] + 1e-6);

                return copy;
            });
            const change = solveCholesky(damped, gradient);

            if (change !== null) {
                const next = values.map((value, index) =>
                    index < active ? value + change[index] : value,
                );
                const nextCost = totalCost(residuals, next);

                if (nextCost < cost) {
                    improved = cost - nextCost > cost * 1e-5;
                    values = next;
                    cost = nextCost;
                    damping = Math.max(damping / 4, 1e-7);
                    break;
                }
            }

            damping *= 5;
        }

        if (!improved) {
            break;
        }
    }

    return { values, cost };
}

const DEGREES = Math.PI / 180;

/** Stops the camera leaving the places a photo is taken from. */
function cameraPrior(): Residual {
    return {
        uses: [1, 2],
        robust: false,
        evaluate: (values) => [
            // Looking up from below the floor, or straight down.
            Math.max(0, -2 * DEGREES - values[1]) * 40,
            Math.max(0, values[1] - 75 * DEGREES) * 40,
            // From two object-sizes away to infinitely far.
            Math.max(0, -values[2]) * 60,
            Math.max(0, values[2] - 0.6) * 60,
            // Usually about three. Coming closer and looking less far down leave
            // the feet of a chair where they were, and only its seat goes flat.
            (values[2] - 0.3) * 6,
            // Held at about chest height, looking down a little.
            ((values[1] - 14 * DEGREES) / (20 * DEGREES)) * 1.2,
        ],
    };
}

/**
 * How much better a view from behind must be to be believed. A photo shows an
 * object's front, and a chair seen from behind is nearly a chair seen from the
 * front with everything a little wrong.
 */
const BEHIND_FACTOR = 1.5;

/** Starting views refined, and how many of them may be from behind. */
const FRONT_STARTS = 4;
const BEHIND_STARTS = 2;

function isBehind(yaw: number): boolean {
    return Math.cos(yaw) < -0.2;
}

function believed(cost: number, yaw: number): number {
    return isBehind(yaw) ? cost * BEHIND_FACTOR : cost;
}

/** Scale and place in the picture that a direction implies, from the boxes' own spread. */
function framed(
    model: Model,
    values: readonly number[],
    { boxes, lines, outline }: PhotoMarks,
): number[] {
    const trial = [...values];

    trial[3] = 1;
    trial[4] = 0;
    trial[5] = 0;

    const camera = cameraFrom(trial, model);
    const all: Edges = [Infinity, Infinity, -Infinity, -Infinity];

    // Only what was marked: legs left without a mark would shrink the rest.
    const marked =
        outline === undefined
            ? new Set([...boxes, ...lines].flatMap(({ pieces }) => pieces))
            : new Set(model.pieces.keys());

    for (const piece of marked) {
        for (const mirrored of model.pieces[piece].part.mirror ? [false, true] : [false]) {
            const box = projectedBox(model, camera, trial, piece, mirrored);

            all[0] = Math.min(all[0], box[0]);
            all[1] = Math.min(all[1], box[1]);
            all[2] = Math.max(all[2], box[2]);
            all[3] = Math.max(all[3], box[3]);
        }
    }

    const ends = lines.flatMap((line) => [line.bottom, line.top]);
    const acrosses = [...boxes.flatMap((box) => [box.left, box.right]), ...ends.map(([x]) => x)];
    const downs = [...boxes.flatMap((box) => [box.top, box.bottom]), ...ends.map(([, y]) => y)];
    const quarter = (outline?.length ?? 0) / 4;
    const [left, right, top, bottom] =
        outline === undefined
            ? [Math.min(...acrosses), Math.max(...acrosses), Math.min(...downs), Math.max(...downs)]
            : [-outline[quarter * 2], outline[0], -outline[quarter * 3], outline[quarter]];
    const scale = Math.sqrt(
        ((right - left) * (bottom - top)) / ((all[2] - all[0]) * (all[3] - all[1])),
    );

    trial[3] = scale;
    trial[4] = ((left + right) / 2 - (scale * (all[0] + all[2])) / 2) / 1000;
    trial[5] = ((top + bottom) / 2 - (scale * (all[1] + all[3])) / 2) / 1000;

    return trial;
}

function rebuild(model: Model, values: readonly number[]): ReadPiece[] {
    return model.pieces.map((piece, index) => {
        const offset = CAMERA_VALUES + index * VALUES_PER_PIECE;
        const near: Vector3 = [values[offset], values[offset + 1], values[offset + 2]];
        const far: Vector3 = [values[offset + 3], values[offset + 4], values[offset + 5]];

        if (piece.bar !== null) {
            const thin = model.size * 0.004;
            const bar = {
                from: near,
                to: far,
                width: Math.max(thin, values[offset + 6]),
                thickness: Math.max(thin, values[offset + 7]),
            };
            const placed = placeBar(bar);

            return placed === null ? piece : { bar, part: { ...piece.part, ...placed } };
        }

        const thin = model.size * 0.004;
        const span = (axis: number) => Math.max(thin, Math.abs(far[axis] - near[axis]));
        const middle = (axis: number) => (near[axis] + far[axis]) / 2;

        return {
            bar: null,
            part: {
                ...piece.part,
                size: [span(0), span(1), span(2)],
                position: [middle(0), middle(1), middle(2)],
            },
        };
    });
}

type Solution = PhotoFit & {
    /** What the marks alone still cost, which any two readings can be compared by. */
    readonly cost: number;
};

/** How much better the photo must fit before a described part is turned. */
const TURN_GAIN = 0.85;

/**
 * The same object with its front and back rails read as side rails.
 *
 * Asked about two rails under a seat, the model says one is at the front and one
 * at the back, whichever way they run. The boxes it draws round them are right.
 */
function turnRails(
    pieces: readonly ReadPiece[],
    marks: PhotoMarks,
): { pieces: ReadPiece[]; marks: PhotoMarks } | null {
    const size = Math.max(
        ...pieces.flatMap(({ part }) => part.position.map((at, axis) => at + part.size[axis] / 2)),
    );
    const isRail = ({ part, bar }: ReadPiece) =>
        bar !== null &&
        part.axis === "x" &&
        !part.mirror &&
        !isPanel(bar) &&
        Math.abs(bar.from[1] - bar.to[1]) < size * TIE_SHARE;

    for (const [first, front] of pieces.entries()) {
        for (const [second, back] of pieces.entries()) {
            if (
                front.bar === null ||
                back.bar === null ||
                !isRail(front) ||
                !isRail(back) ||
                Math.abs(front.part.position[1] - back.part.position[1]) > size * TIE_SHARE ||
                front.part.position[2] - back.part.position[2] < size * 0.2 ||
                // With side rails already there, these four go all the way round.
                pieces.some(
                    ({ part, bar }) =>
                        bar !== null &&
                        part.axis === "z" &&
                        Math.abs(part.position[1] - front.part.position[1]) < size * 0.1,
                )
            ) {
                continue;
            }

            const side = front.part.size[0] / 2;
            const [height, near, far] = [
                front.part.position[1],
                front.part.position[2],
                back.part.position[2],
            ];
            const bar: Bar = {
                ...front.bar,
                from: [side, height, far],
                to: [side, height, near],
            };
            const placed = placeBar(bar);

            if (placed === null) {
                continue;
            }

            const name = front.part.name.replace(/\bfront\b/i, "side");
            const renumber = (piece: number) =>
                piece === second
                    ? first > second
                        ? first - 1
                        : first
                    : piece > second
                      ? piece - 1
                      : piece;
            const move = <Mark extends { readonly pieces: readonly number[] }>(
                mark: Mark,
            ): Mark => ({
                ...mark,
                pieces: [...new Set(mark.pieces.map(renumber))],
            });

            return {
                pieces: pieces.flatMap((piece, index) =>
                    index === second
                        ? []
                        : index === first
                          ? [{ bar, part: { ...front.part, ...placed, name, mirror: true } }]
                          : [piece],
                ),
                marks: { ...marks, boxes: marks.boxes.map(move), lines: marks.lines.map(move) },
            };
        }
    }

    return null;
}

/** Thinner than this against its other two sides, a block is a plate. */
const PLATE_SHARE = 0.08;

/**
 * Leaves out plates lying on the face of a block.
 *
 * Told that the photo is painted on, the model still built a puzzle cube's three
 * coloured faces as three thin boxes, all three standing the same way round. On
 * a model wearing the photo such a plate adds nothing its host does not already
 * show, and a misplaced one stands off it.
 */
function dropPlates(
    pieces: readonly ReadPiece[],
    marks: PhotoMarks,
): { pieces: ReadPiece[]; marks: PhotoMarks } {
    const isBlock = ({ part, bar }: ReadPiece) =>
        bar === null && (part.shape === "box" || part.shape === "rounded_box");
    const isPlate = (plate: ReadPiece) => {
        const { size, position } = plate.part;
        const [thin, wide] = size.toSorted((a, b) => a - b);

        return (
            isBlock(plate) &&
            thin <= wide * PLATE_SHARE &&
            pieces.some(
                (host) =>
                    host !== plate &&
                    isBlock(host) &&
                    // As thick as the plate is wide, or it is a plate itself.
                    Math.min(...host.part.size) >= wide * 0.5 &&
                    [0, 1, 2].every(
                        (axis) =>
                            size[axis] <= host.part.size[axis] * 1.05 &&
                            Math.abs(position[axis] - host.part.position[axis]) <=
                                host.part.size[axis] * 0.55,
                    ),
            )
        );
    };
    const kept = pieces.map((piece) => !isPlate(piece));
    const renumber = new Map<number, number>();

    kept.forEach((keep, index) => {
        if (keep) {
            renumber.set(index, renumber.size);
        }
    });

    const move = <Mark extends { readonly pieces: readonly number[] }>(mark: Mark): Mark[] => {
        const left = mark.pieces.flatMap((piece) => renumber.get(piece) ?? []);

        return left.length === 0 ? [] : [{ ...mark, pieces: left }];
    };

    return {
        pieces: pieces.filter((_, index) => kept[index]),
        marks: { ...marks, boxes: marks.boxes.flatMap(move), lines: marks.lines.flatMap(move) },
    };
}

/**
 * `null` when the photo cannot say: too few boxes, or no camera from which these
 * parts look like those boxes. The caller keeps the first answer's proportions.
 */
export function fitToPhoto(described: readonly ReadPiece[], seen: PhotoMarks): PhotoFit | null {
    const { pieces, marks } = dropPlates(described, seen);
    const asIs = solve(pieces, marks);
    const turned = turnRails(pieces, marks);
    const other = turned === null ? null : solve(turned.pieces, turned.marks);

    return other !== null && (asIs === null || other.cost < asIs.cost * TURN_GAIN) ? other : asIs;
}

function solve(pieces: readonly ReadPiece[], marks: PhotoMarks): Solution | null {
    const usable: PhotoMarks = {
        outline: marks.outline,
        boxes: marks.boxes.filter((box) => box.pieces.every((piece) => piece in pieces)),
        lines: marks.lines.filter((line) =>
            line.pieces.every((piece) => piece in pieces && isUpright(pieces[piece])),
        ),
    };

    if (usable.outline === undefined && usable.boxes.length < MIN_BOXES) {
        return null;
    }

    const shape = initialValues(pieces);
    const lows = [0, 1, 2].map((axis) =>
        Math.min(...pieces.map(({ part }) => part.position[axis] - part.size[axis] / 2)),
    );
    const highs = [0, 1, 2].map((axis) =>
        Math.max(...pieces.map(({ part }) => part.position[axis] + part.size[axis] / 2)),
    );
    const model: Model = {
        pieces,
        outlines: pieces.map(({ part }) => outlineOf(part)),
        size: Math.max(...highs.map((high, axis) => high - lows[axis])),
        pivot: (lows[1] + highs[1]) / 2,
    };

    // Every direction is tried before any is refined: the front may be the
    // model's mistake, and a fit started on the wrong side stays there.
    const candidates: { values: number[]; cost: number }[] = [];

    for (let yaw = -180; yaw < 180; yaw += 15) {
        for (const pitch of [5, 20, 40]) {
            const values = framed(
                model,
                [yaw * DEGREES, pitch * DEGREES, 0.3, 1, 0, 0, ...shape],
                usable,
            );
            const residuals = [
                ...markResiduals(model, matchMarks(model, values, usable), false),
                cameraPrior(),
            ];

            candidates.push({
                values,
                cost: totalCost(residuals, values),
            });
        }
    }

    const start = [0, 0, 0, 0, 0, 0, ...shape];
    const held = shapeResiduals(model, start);
    let best: { values: number[]; cost: number; matches: Matches } | null = null;

    // Some of each: a truck described with its nose at the back is only right
    // from "behind", and before the fit nothing there looked promising.
    const ranked = candidates.toSorted((a, b) => a.cost - b.cost);
    const starts = [
        ...ranked.filter(({ values }) => !isBehind(values[0])).slice(0, FRONT_STARTS),
        ...ranked.filter(({ values }) => isBehind(values[0])).slice(0, BEHIND_STARTS),
    ];

    for (const candidate of starts) {
        let { values } = candidate;
        let matches: Matches = { boxes: [], lines: [], reaches: [] };
        let cost = Infinity;

        for (let round = 0; round < 3; round += 1) {
            matches = matchMarks(model, values, usable);
            ({ values, cost } = minimise(
                [...markResiduals(model, matches, false), cameraPrior()],
                values,
                CAMERA_VALUES,
                12,
            ));
        }

        for (let round = 0; round < 3; round += 1) {
            matches = matchMarks(model, values, usable);
            ({ values, cost } = minimise(
                [...markResiduals(model, matches, true), cameraPrior(), ...held],
                values,
                values.length,
                10,
            ));
        }

        cost = believed(cost, values[0]);

        if (best === null || cost < best.cost) {
            best = { values, cost, matches };
        }
    }

    if (best === null) {
        return null;
    }

    const { values, matches } = best;
    const misses = markResiduals(model, { ...matches, lines: [] }, true)
        .flatMap(({ evaluate }) => evaluate(values))
        .map((miss) => Math.abs(miss) * PICTURE_UNIT)
        .toSorted((a, b) => a - b);
    const error = misses[Math.floor(misses.length * 0.75)];

    return error > MAX_ERROR
        ? null
        : {
              pieces: rebuild(model, values),
              camera: cameraFrom(values, model),
              error,
              cost: totalCost(markResiduals(model, matches, true), values),
          };
}
