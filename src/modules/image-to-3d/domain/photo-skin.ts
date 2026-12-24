import type { Mesh, MeshDetail, MeshGroup, PhotoPixels, Vector3 } from "../types";
import { CENTIMETRES_TO_MILLIMETRES, type BuiltObject } from "./assemble";
import { sharedName } from "./bars";
import type { PhotoCamera } from "./camera";
import { DEPTH_EDGE, lookThrough, NO_GROUP, photoProjection } from "./depth-picture";
import type { Mould } from "./mould";
import { wayBack, type OutlineMap } from "./photo-outline";

/**
 * Puts the photo itself onto the model.
 *
 * One flat colour a part says "brown" about a grained armchair and nothing at
 * all about a puzzle cube. With the camera solved, every point of the model has
 * a place in the photo, so the surface the camera could see wears the photo and
 * the rest is filled in from what is known: the other side of a symmetric object
 * from this side, the back of a part from its front, and whatever is left in the
 * part's own colours thereabouts, out of focus.
 *
 * The picture that results is the photo with a strip of small tiles under it, one a
 * part, because a file gets one picture and those faces need somewhere to point.
 */

export type SkinnedModel = {
    readonly mesh: Mesh;
    /** What the mesh's `uvs` point into. */
    readonly picture: PhotoPixels;
};

/** A tile holds this many colours each way, and a border no filter reaches across. */
const TILE_CELLS = 20;
const TILE_BORDER = 4;
const TILE = TILE_CELLS + TILE_BORDER * 2;

/** Longest edge of a painted triangle, as a share of the object. */
const EDGE_SHARE: Record<MeshDetail, number> = { low: 1 / 10, medium: 1 / 24, high: 1 / 40 };

/**
 * The same where the photo lies flat on the model. Nothing there is bent out of true by
 * being painted in one piece, and it is cut only to tell what is behind what.
 */
const FLAT_EDGE_SHARE: Record<MeshDetail, number> = { low: 1 / 6, medium: 1 / 12, high: 1 / 24 };
const MAX_TRIANGLES = 60_000;

/** How far behind the nearest surface still counts as that surface. */
const DEPTH_SLACK = 0.018;

/**
 * Faces turned further from the camera than this are not painted with what is there.
 *
 * At a thirtieth, one pixel was drawn out over thirty, and the side of a cricket bat
 * wore the grain of its edge as stripes. From a corner a chair's seat is seen this flat
 * and has to be painted; straight on, whatever is this flat is an edge.
 */
const MIN_FACING = 0.14;
const MIN_FACING_SQUARE = 0.35;

/** What curves away does so little by little, and is drawn out no more than its pattern bears. */
const MIN_FACING_ROUND = 0.25;
const ROUND_SHAPES: readonly string[] = ["lathe", "sphere", "cylinder", "capsule", "cone"];

/**
 * How near another part in front may come, as a share of the depth picture. The
 * parts are only nearly in place, so just beside an armrest the photo of the
 * cushion behind it is still armrest.
 */
const MARGIN_SHARE = 0.014;

/** The photo with room under it for tiles and, if asked, a second picture. */
function layOut(photo: PhotoPixels, below: PhotoPixels | null, tiles: readonly Vector3[][]) {
    const { width } = photo;
    const perRow = Math.max(1, Math.floor(width / TILE));
    const tilesTop = photo.height + (below?.height ?? 0);
    const height = tilesTop + Math.ceil(tiles.length / perRow) * TILE;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const cornerOf = (index: number) => [
        (index % perRow) * TILE,
        tilesTop + Math.floor(index / perRow) * TILE,
    ];
    const inTile = (place: number) => Math.min(TILE_CELLS - 1, Math.max(0, place - TILE_BORDER));

    data.set(photo.data);

    if (below !== null) {
        data.set(below.data, photo.data.length);
    }

    tiles.forEach((cells, index) => {
        const [left, top] = cornerOf(index);

        for (let y = 0; y < TILE; y += 1) {
            for (let x = 0; x < Math.min(width, TILE); x += 1) {
                data.set(
                    cells[inTile(y) * TILE_CELLS + inTile(x)],
                    ((top + y) * width + left + x) * 4,
                );
            }
        }
    });

    return {
        picture: { width, height, data },
        /** Where in the picture a place in a tile is, given as shares of the tile. */
        tileAt: (index: number, across: number, down: number): readonly [number, number] => {
            const [left, top] = cornerOf(index);
            const inside = (share: number) =>
                TILE_BORDER + 0.5 + Math.min(1, Math.max(0, share)) * (TILE_CELLS - 1);

            return [(left + inside(across)) / width, (top + inside(down)) / height];
        },
    };
}

/** Sweeps that carry colour across a tile. Each reaches one cell further. */
const SOFTENING_SWEEPS = 3;

/** Sweeps that even out what was empty, a tile's half width many times over. */
const SETTLING_SWEEPS = 40;

/** One place on a part, as shares of its own frame in the picture. */
type Sample = {
    readonly across: number;
    readonly down: number;
    readonly colour: Vector3;
    readonly weight: number;
};

/**
 * A part's own colours, roughly where they are on it.
 *
 * What the edge of a sawn part should look like is what is beside the edge. Taken pixel
 * by pixel that is a stripe for every pixel; taken from a part's whole surface it is one
 * grey for a tank that is light above and dark below. This is in between.
 */
function softTile(samples: readonly Sample[], fallback: Vector3): Vector3[] {
    const cells = TILE_CELLS * TILE_CELLS;
    let sums = Array.from({ length: cells }, () => [0, 0, 0, 0]);

    if (samples.length === 0) {
        return Array.from({ length: cells }, () => fallback);
    }

    for (const { across, down, colour, weight } of samples) {
        const cell = (share: number) =>
            Math.min(TILE_CELLS - 1, Math.max(0, Math.round(share * (TILE_CELLS - 1))));
        const sum = sums[cell(down) * TILE_CELLS + cell(across)];

        colour.forEach((value, channel) => {
            sum[channel] += value * weight;
        });
        sum[3] += weight;
    }

    // Sums and not averages are blended, so that a cell with a sliver of the part in it
    // counts for a sliver.
    const blend = (from: readonly number[][]) =>
        from.map((_, index) => {
            const [column, row] = [index % TILE_CELLS, Math.floor(index / TILE_CELLS)];
            const total = [0, 0, 0, 0];

            for (let y = Math.max(0, row - 1); y <= Math.min(TILE_CELLS - 1, row + 1); y += 1) {
                for (
                    let x = Math.max(0, column - 1);
                    x <= Math.min(TILE_CELLS - 1, column + 1);
                    x += 1
                ) {
                    const cell = from[y * TILE_CELLS + x];

                    for (let channel = 0; channel < 4; channel += 1) {
                        total[channel] += cell[channel];
                    }
                }
            }

            return total;
        });

    for (let sweep = 0; sweep < SOFTENING_SWEEPS; sweep += 1) {
        sums = blend(sums);
    }

    // Everywhere else, from whatever is nearest.
    const isEmpty = sums.map(([, , , weight]) => weight === 0);

    while (sums.some(([, , , weight]) => weight === 0)) {
        const further = blend(sums);

        sums = sums.map((sum, index) => (sum[3] > 0 ? sum : further[index]));
    }

    let colours = sums.map(([r, g, b, weight]): Vector3 => [r / weight, g / weight, b / weight]);

    // Nearest to one side and nearest to the other meet at an edge, and the back of a clock
    // was a fan of its case's colours. Settling it runs them into each other.
    for (let sweep = 0; sweep < SETTLING_SWEEPS; sweep += 1) {
        const settled = blend(colours.map((colour) => [...colour, 1]));

        colours = colours.map((colour, index): Vector3 => {
            const [r, g, b, weight] = settled[index];

            return isEmpty[index] ? [r / weight, g / weight, b / weight] : colour;
        });
    }

    return colours;
}

function colourUnder({ width, height, data }: PhotoPixels, u: number, v: number): Vector3 {
    const x = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
    const y = Math.min(height - 1, Math.max(0, Math.floor(v * height)));
    const at = (y * width + x) * 4;

    return [data[at], data[at + 1], data[at + 2]];
}

/** Every vertex's own colour, for the formats that carry no picture. */
function bake(uvs: Float32Array, picture: PhotoPixels): Uint8Array {
    const colors = new Uint8Array((uvs.length / 2) * 3);

    for (let vertex = 0; vertex < uvs.length / 2; vertex += 1) {
        colors.set(colourUnder(picture, uvs[vertex * 2], uvs[vertex * 2 + 1]), vertex * 3);
    }

    return colors;
}

/** The middle value of each channel: one glare or one shadow does not move it. */
function typicalColour(samples: readonly Vector3[], fallback: Vector3): Vector3 {
    if (samples.length === 0) {
        return fallback;
    }

    const middle = (channel: number) =>
        samples.map((sample) => sample[channel]).toSorted((a, b) => a - b)[
            Math.floor(samples.length / 2)
        ];

    return [middle(0), middle(1), middle(2)];
}

type Shape = { positions: number[]; normals: number[]; groups: { faces: number[] }[] };

/**
 * Cuts every edge longer than `longest` in half, until none is.
 *
 * Decided per edge and not per triangle, so the two triangles on an edge always
 * agree about it and a closed part stays closed.
 */
function divide(mesh: Mesh, longest: number): Shape {
    const positions = Array.from(mesh.positions);
    const normals = Array.from(mesh.normals);
    const apart = (a: number, b: number) =>
        Math.hypot(
            positions[a * 3] - positions[b * 3],
            positions[a * 3 + 1] - positions[b * 3 + 1],
            positions[a * 3 + 2] - positions[b * 3 + 2],
        );
    const isLong = (a: number, b: number) => apart(a, b) > longest;

    const groups = mesh.groups.map(({ firstIndex, indexCount }) => {
        const middles = new Map<string, number>();
        const middle = (a: number, b: number) => {
            const key = a < b ? `${a}:${b}` : `${b}:${a}`;
            const known = middles.get(key);

            if (known !== undefined) {
                return known;
            }

            const index = positions.length / 3;
            const normal = [0, 1, 2].map((axis) => normals[a * 3 + axis] + normals[b * 3 + axis]);
            const length = Math.hypot(...normal) || 1;

            for (let axis = 0; axis < 3; axis += 1) {
                positions.push((positions[a * 3 + axis] + positions[b * 3 + axis]) / 2);
                normals.push(normal[axis] / length);
            }

            middles.set(key, index);

            return index;
        };
        const waiting = Array.from(mesh.indices.subarray(firstIndex, firstIndex + indexCount));
        const faces: number[] = [];

        while (waiting.length > 0) {
            const [c, b, a] = [waiting.pop() ?? 0, waiting.pop() ?? 0, waiting.pop() ?? 0];
            const cuts = [isLong(a, b), isLong(b, c), isLong(c, a)];
            const count = cuts.filter(Boolean).length;

            if (count === 0) {
                faces.push(a, b, c);
            } else if (count === 3) {
                const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];

                waiting.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
            } else {
                // Turned until the first edge is a long one and the last is not.
                const turn = cuts.findIndex((cut, index) => cut && !cuts[(index + 2) % 3]);
                const [p, q, r] = [a, b, c, a, b].slice(turn, turn + 3);
                const pq = middle(p, q);

                if (count === 1) {
                    waiting.push(p, pq, r, pq, q, r);
                } else {
                    const qr = middle(q, r);

                    // Across the short way, or a thin strip along a chair's leg
                    // breaks into ever thinner slivers instead of short lengths.
                    waiting.push(pq, q, qr);
                    waiting.push(
                        ...(apart(pq, r) <= apart(p, qr)
                            ? [p, pq, r, pq, qr, r]
                            : [p, pq, qr, p, qr, r]),
                    );
                }
            }
        }

        return { faces };
    });

    return { positions, normals, groups };
}

/** Thin enough against its other two sides to be a panel cut to an outline. */
const PANEL_SHARE = 0.35;

/** A panel turned further from the camera than this shows too little of its outline. */
const PANEL_FACING = 0.4;

/** How far, as a share of the photo, an edge may be brought in: a square corner to an arch. */
const TRIM_SHARE = 0.2;

/** The direction a thin part faces: the one most of its surface does. */
function panelNormal({ positions }: Shape, faces: readonly number[]): Vector3 {
    const spread = [0, 1, 2].map(() => [0, 0, 0]);

    for (let face = 0; face < faces.length; face += 3) {
        const [a, b, c] = [0, 1, 2].map((corner) =>
            [0, 1, 2].map((axis) => positions[faces[face + corner] * 3 + axis]),
        );
        const [p, q] = [b, c].map((point) => point.map((value, axis) => value - a[axis]));
        const normal = [
            p[1] * q[2] - p[2] * q[1],
            p[2] * q[0] - p[0] * q[2],
            p[0] * q[1] - p[1] * q[0],
        ];
        const area = Math.hypot(...normal) || 1;

        for (let row = 0; row < 3; row += 1) {
            for (let column = 0; column < 3; column += 1) {
                spread[row][column] += (normal[row] * normal[column]) / area;
            }
        }
    }

    let normal = [0.5, 0.6, 0.7];

    for (let step = 0; step < 30; step += 1) {
        const next = spread.map((row) =>
            row.reduce((sum, value, axis) => sum + value * normal[axis], 0),
        );
        const length = Math.hypot(...next) || 1;

        normal = next.map((value) => value / length);
    }

    return [normal[0], normal[1], normal[2]];
}

/**
 * Cuts panels to the outline the photo gives them.
 *
 * The arched back of a plastic chair is described as a rectangle, and stood as
 * one. What sticks out past the object in the photo is brought in to its edge,
 * within the panel's own plane and by the same amount front and back, so the
 * panel stays as thick and as flat as it was, and closed.
 */
function trimPanels(
    shape: Shape,
    groups: readonly MeshGroup[],
    project: (point: Vector3) => Vector3,
    outline: OutlineMap,
): Shape {
    const positions = [...shape.positions];
    const normals = [...shape.normals];
    const limit = Math.max(outline.width, outline.height) * TRIM_SHARE;

    shape.groups.forEach(({ faces }, group) => {
        if (!["box", "rounded_box", "cushion"].includes(groups[group].shape)) {
            return;
        }

        const vertices = [...new Set(faces)];
        const normal = panelNormal(shape, faces);
        const turned = Math.hypot(normal[0], normal[2]);

        // Lying down: a seat is seen too much from the side to be cut by it.
        if (turned < 0.5) {
            return;
        }

        const right: Vector3 = [normal[2] / turned, 0, -normal[0] / turned];
        const up: Vector3 = [
            normal[1] * right[2] - normal[2] * right[1],
            normal[2] * right[0] - normal[0] * right[2],
            normal[0] * right[1] - normal[1] * right[0],
        ];
        const along = (vertex: number, direction: Vector3) =>
            direction.reduce(
                (sum, value, axis) => sum + value * shape.positions[vertex * 3 + axis],
                0,
            );
        const reach = [right, up, normal].map((direction) => {
            const values = vertices.map((vertex) => along(vertex, direction));

            return [Math.min(...values), Math.max(...values)] as const;
        });
        const [width, height, thickness] = reach.map(([low, high]) => high - low);

        if (thickness > Math.min(width, height) * PANEL_SHARE) {
            return;
        }

        const depth = (reach[2][0] + reach[2][1]) / 2;
        const step = Math.max(width, height) * 0.01;
        const moves = vertices.map((vertex) => {
            const lift = depth - along(vertex, normal);
            const at = (direction: Vector3, distance: number): Vector3 => {
                const [x, y, z] = [0, 1, 2].map(
                    (axis) =>
                        shape.positions[vertex * 3 + axis] +
                        normal[axis] * lift +
                        direction[axis] * distance,
                );

                return [x, y, z];
            };
            const here = project(at(right, 0));
            const [across, down] = wayBack(outline, here[0], here[1]);
            const beside = project(at(right, step));
            const above = project(at(up, step));
            const [a, b] = [(beside[0] - here[0]) / step, (above[0] - here[0]) / step];
            const [c, d] = [(beside[1] - here[1]) / step, (above[1] - here[1]) / step];

            return { across, down, a, b, c, d, area: a * d - b * c };
        });
        const inside = moves.filter(({ across, down }) => across === 0 && down === 0).length;

        if (inside < vertices.length / 2) {
            return;
        }

        const moved = new Set<number>();

        moves.forEach(({ across, down, a, b, c, d, area }, index) => {
            const distance = Math.hypot(across, down);
            // How much of the panel's true area the photo shows here.
            const facing = Math.abs(area) / Math.max(a * a + c * c, b * b + d * d);

            if (distance < 1.5 || distance > limit || facing < PANEL_FACING) {
                return;
            }

            const [sideways, upward] = [
                (across * d - b * down) / area,
                (a * down - across * c) / area,
            ];
            const vertex = vertices[index];

            moved.add(vertex);

            for (let axis = 0; axis < 3; axis += 1) {
                positions[vertex * 3 + axis] += right[axis] * sideways + up[axis] * upward;
            }
        });

        // The cut edge faces a new way; the flat of the panel does not.
        const turnedNormals = new Map<number, number[]>();

        for (let face = 0; face < faces.length; face += 3) {
            const triangle = [faces[face], faces[face + 1], faces[face + 2]];

            if (!triangle.some((vertex) => moved.has(vertex))) {
                continue;
            }

            const [p, q] = [1, 2].map((corner) =>
                [0, 1, 2].map(
                    (axis) =>
                        positions[triangle[corner] * 3 + axis] - positions[triangle[0] * 3 + axis],
                ),
            );
            const across = [
                p[1] * q[2] - p[2] * q[1],
                p[2] * q[0] - p[0] * q[2],
                p[0] * q[1] - p[1] * q[0],
            ];

            for (const vertex of triangle) {
                const sum = turnedNormals.get(vertex) ?? [0, 0, 0];

                turnedNormals.set(
                    vertex,
                    sum.map((value, axis) => value + across[axis]),
                );
            }
        }

        for (const [vertex, sum] of turnedNormals) {
            const length = Math.hypot(...sum);

            if (length > 1e-9) {
                sum.forEach((value, axis) => {
                    normals[vertex * 3 + axis] = value / length;
                });
            }
        }
    });

    return { positions, normals, groups: shape.groups };
}

/** How the photo was taken, as far as painting with it goes. */
export type PhotoStand = {
    readonly camera: PhotoCamera;
    /** What panels are trimmed to; `null` when the parts have their outlines already. */
    readonly edge: OutlineMap | null;
    /** The axis it looks straight along, when it shows one side of the object only. */
    readonly facing: 0 | 1 | 2 | null;
    /** The far side is like the near one, as a car's is and a clock's is not. */
    readonly isTwoSided: boolean;
    /** The colour of the line drawn round the object, if it was drawn with one. */
    readonly ink: Vector3 | null;
};

/**
 * How wide the rim of a part is, as a share of the depth picture. Its colours are all a side
 * wall or a back is painted from: round the corner from a car's roof is more roof and not the
 * window under it, and behind a clock's face is more case and not a blurred dial.
 */
const RIM_SHARE = 0.014;

/** A drawing's rim is a line and then a highlight, and the part begins beyond them. */
const INKED_RIM_SHARE = 0.035;

/** Nor is anything made of the ink it was drawn with. */
const INK_WEIGHT = 0.002;
const SAME_INK = 45;

/** A place to borrow a hidden triangle's picture from. */
type Borrow = {
    /** The triangle's own place, with nothing moved. */
    readonly own: boolean;
    readonly move: (point: Vector3, group: number) => Vector3;
    /** A reflection turns a triangle inside out. */
    readonly flips: boolean;
};

function triangleArea(positions: readonly number[], [a, b, c]: readonly number[]): number {
    const side = (to: number) =>
        [0, 1, 2].map((axis) => positions[to * 3 + axis] - positions[a * 3 + axis]);
    const [p, q] = [side(b), side(c)];

    return Math.hypot(
        p[1] * q[2] - p[2] * q[1],
        p[2] * q[0] - p[0] * q[2],
        p[0] * q[1] - p[1] * q[0],
    );
}

/** This much of what faces away being flat, a part has a back. */
const FLAT_BACK_SHARE = 0.6;

/** Whether a part is flat behind, seen along one axis: a case or a dial, and not a jug. */
function hasFlatBack({ positions }: Shape, faces: readonly number[], axis: 0 | 1 | 2): boolean {
    let [away, flat] = [0, 0];

    for (let face = 0; face < faces.length; face += 3) {
        const triangle = [faces[face], faces[face + 1], faces[face + 2]];
        const area = triangleArea(positions, triangle);
        const [p, q] = [1, 2].map((corner) =>
            [1, 2].map((step) => {
                const along = (axis + step) % 3;

                return positions[triangle[corner] * 3 + along] - positions[triangle[0] * 3 + along];
            }),
        );
        const behind = q[0] * p[1] - q[1] * p[0];

        if (behind > area * MIN_FACING_SQUARE) {
            away += area;
            flat += behind > area * 0.98 ? area : 0;
        }
    }

    return flat > away * FLAT_BACK_SHARE;
}

/**
 * The model `buildObjectMesh` built from a fitted object, wearing the photo it was
 * fitted to. The photo is taken as `bleedObject` leaves it: parts never land on
 * their picture to the pixel.
 */
export function skinParts(
    built: BuiltObject,
    { camera, edge, facing, isTwoSided, ink }: PhotoStand,
    photo: PhotoPixels,
    detail: MeshDetail,
): SkinnedModel {
    const { mesh, shift } = built;
    const size = Math.max(
        1,
        mesh.positions.reduce((most, value) => Math.max(most, Math.abs(value)), 0),
    );
    let longest = size * (facing === null ? EDGE_SHARE : FLAT_EDGE_SHARE)[detail];
    let shape = divide(mesh, longest);

    while (shape.groups.reduce((sum, { faces }) => sum + faces.length / 3, 0) > MAX_TRIANGLES) {
        longest *= 1.5;
        shape = divide(mesh, longest);

        if (longest > size) {
            break;
        }
    }

    const longer = Math.max(photo.width, photo.height);
    const depthScale = DEPTH_EDGE / longer;
    const project = photoProjection(built, camera, photo);

    if (edge !== null) {
        shape = trimPanels(shape, mesh.groups, project, edge);
    }

    const view = lookThrough(
        shape,
        (point) => {
            const [x, y, toward] = project(point);

            return [x * depthScale, y * depthScale, toward];
        },
        {
            width: Math.ceil(photo.width * depthScale),
            height: Math.ceil(photo.height * depthScale),
        },
    );
    const slack = (size / CENTIMETRES_TO_MILLIMETRES) * DEPTH_SLACK;
    const middles = shape.groups.map(({ faces }) => {
        const low = [Infinity, Infinity, Infinity];
        const high = [-Infinity, -Infinity, -Infinity];

        for (const index of faces) {
            for (let axis = 0; axis < 3; axis += 1) {
                low[axis] = Math.min(low[axis], shape.positions[index * 3 + axis]);
                high[axis] = Math.max(high[axis], shape.positions[index * 3 + axis]);
            }
        }

        return low.map((value, axis) => (value + high[axis]) / 2);
    });
    const origin = shift.map((value) => value * CENTIMETRES_TO_MILLIMETRES);
    const across = (axis: number, at: (group: number) => number): Borrow => ({
        own: false,
        move: ([x, y, z], group) => {
            const point: [number, number, number] = [x, y, z];

            point[axis] = 2 * at(group) - point[axis];

            return point;
        },
        flips: true,
    });
    const turned: Borrow = {
        own: false,
        move: ([x, y, z], group) => [2 * middles[group][0] - x, y, 2 * middles[group][2] - z],
        flips: false,
    };
    const borrows: readonly Borrow[] = [
        // Itself first: most of the front of the object is simply in the photo.
        { own: true, move: (point) => point, flips: false },
        ...(facing === null
            ? [across(0, () => origin[0]), turned]
            : [
                  ...(isTwoSided ? [across(facing, () => origin[facing])] : []),
                  across(facing, (group) => middles[group][facing]),
              ]),
    ];
    // A clock has no second dial behind it. What curves away does go on round.
    const isPlainBehind = shape.groups.map(
        ({ faces }) => facing !== null && !isTwoSided && hasFlatBack(shape, faces, facing),
    );
    const minFacing = mesh.groups.map((group) =>
        facing === null
            ? MIN_FACING
            : ROUND_SHAPES.includes(group.shape)
              ? MIN_FACING_ROUND
              : MIN_FACING_SQUARE,
    );
    /**
     * Whether one part may wear another's picture, which would otherwise put a seat's on a
     * leg. Straight on, the far wheel of a pair is right behind the near one.
     */
    const isLike = (a: number, b: number) =>
        facing === null
            ? mesh.groups[a].name === mesh.groups[b].name
            : sharedName(mesh.groups[a].name) === sharedName(mesh.groups[b].name);

    const margin = Math.max(1, Math.round(DEPTH_EDGE * MARGIN_SHARE));
    const beside = [-1, 0, 1].flatMap((row) =>
        [-1, 0, 1].map((column) => [column * margin, row * margin] as const),
    );
    /** Whether another part stands in front, close enough for its picture to be here instead. */
    const crowded = (column: number, row: number, group: number, toward: number) =>
        beside.some(([right, below]) => {
            const [x, y] = [column + right, row + below];
            const at = y * view.width + x;

            return (
                x >= 0 &&
                x < view.width &&
                y >= 0 &&
                at < view.depth.length &&
                view.group[at] !== NO_GROUP &&
                mesh.groups[view.group[at]].name !== mesh.groups[group].name &&
                view.depth[at] > toward + slack * 3
            );
        });

    const pixelsPerMillimetre = (camera.scale * longer) / 1000 / CENTIMETRES_TO_MILLIMETRES;
    const depthPixel = 1 / (pixelsPerMillimetre * depthScale * CENTIMETRES_TO_MILLIMETRES);

    /** Every vertex of a part as the camera would have seen it, moved where `borrow` moves it. */
    const projectAll = (vertices: readonly number[], group: number, { move }: Borrow) =>
        new Map(
            vertices.map((vertex) => [
                vertex,
                project(
                    move(
                        [
                            shape.positions[vertex * 3],
                            shape.positions[vertex * 3 + 1],
                            shape.positions[vertex * 3 + 2],
                        ],
                        group,
                    ),
                ),
            ]),
        );

    /** Whether the camera saw this triangle, given where its corners fall in the photo. */
    const isSeen = (
        [a, b, c]: readonly Vector3[],
        area: number,
        group: number,
        { flips, own }: Borrow,
    ) => {
        // Down is positive in a picture, so a face toward the camera runs negative.
        const covered =
            ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * (flips ? 1 : -1);
        const share = covered / (area * pixelsPerMillimetre ** 2);

        if (!(share >= minFacing[group])) {
            return false;
        }

        // A surface seen edge-on runs a long way back within one point of the
        // depth picture, and would be found behind itself.
        const allowed = slack + depthPixel / share;
        const [x, y, toward] = [0, 1, 2].map((axis) => (a[axis] + b[axis] + c[axis]) / 3);
        const isClear = (px: number, py: number, depth: number) => {
            const [column, row] = [Math.floor(px * depthScale), Math.floor(py * depthScale)];
            const at = row * view.width + column;

            return (
                column >= 0 &&
                column < view.width &&
                row >= 0 &&
                at < view.depth.length &&
                view.depth[at] <= depth + allowed &&
                (own || (view.group[at] !== NO_GROUP && isLike(view.group[at], group)))
            );
        };
        const clear =
            Number(isClear(x, y, toward)) +
            [a, b, c].filter((corner) =>
                isClear(
                    (corner[0] * 3 + x) / 4,
                    (corner[1] * 3 + y) / 4,
                    (corner[2] * 3 + toward) / 4,
                ),
            ).length;

        // Straight on, parts are where the photo has them. One that is partly behind another
        // is in the photo up to its edge, and a gap left there would be seen beside it.
        return facing === null
            ? clear >= 3 &&
                  !crowded(Math.floor(x * depthScale), Math.floor(y * depthScale), group, toward)
            : clear >= 1;
    };

    const painted = shape.groups.map(({ faces }, group) => {
        const vertices = [...new Set(faces)];
        const places = borrows.map((borrow) => projectAll(vertices, group, borrow));
        const triangles = Array.from({ length: faces.length / 3 }, (_, index) =>
            faces.slice(index * 3, index * 3 + 3),
        );
        const seenBy = triangles.map((triangle) => {
            const area = triangleArea(shape.positions, triangle);

            return borrows.map((borrow, index) =>
                isSeen(
                    triangle.map((vertex) => places[index].get(vertex) ?? [0, 0, 0]),
                    area,
                    group,
                    borrow,
                ),
            );
        });
        const corners: { vertex: number; borrow: number; at: readonly [number, number] }[] = [];
        const samples: Vector3[] = [];

        triangles.forEach((triangle, index) => {
            const found = seenBy[index].findIndex(
                (seen, borrow) => seen && (borrow === 0 || !isPlainBehind[group]),
            );
            let [middleX, middleY] = [0, 0];

            for (const vertex of triangle) {
                const [x, y] = places[Math.max(0, found)].get(vertex) ?? [0, 0];

                corners.push({ vertex, borrow: found, at: [x, y] });
                middleX += x / 3;
                middleY += y / 3;
            }

            if (found !== -1) {
                samples.push(colourUnder(photo, middleX / photo.width, middleY / photo.height));
            }
        });

        return { corners, colour: typicalColour(samples, mesh.groups[group].color) };
    });

    const frames = painted.map(({ corners }) => {
        const [xs, ys] = [0, 1].map((axis) => corners.map(({ at }) => at[axis]));
        const least = (values: readonly number[]) =>
            values.reduce((low, value) => Math.min(low, value), Infinity);
        const most = (values: readonly number[]) =>
            values.reduce((high, value) => Math.max(high, value), -Infinity);
        const [left, top] = [least(xs), least(ys)];

        return {
            left,
            top,
            width: Math.max(1, most(xs) - left),
            height: Math.max(1, most(ys) - top),
        };
    });
    const shown = painted.map((): Sample[] => []);
    const rim = Math.round(DEPTH_EDGE * (ink === null ? RIM_SHARE : INKED_RIM_SHARE));

    for (let at = 0; at < view.group.length; at += 1) {
        const group = view.group[at];

        if (group !== NO_GROUP) {
            const x = ((at % view.width) + 0.5) / depthScale;
            const y = (Math.floor(at / view.width) + 0.5) / depthScale;
            const { left, top, width, height } = frames[group];
            // Where something stands in front of it, a part goes on behind that.
            const isRim = [-rim, rim, -rim * view.width, rim * view.width].some(
                (step) =>
                    view.group[at + step] !== group &&
                    !(view.depth[at + step] > view.depth[at] - slack),
            );

            if (!isRim) {
                continue;
            }

            const colour = colourUnder(photo, x / photo.width, y / photo.height);
            const isInk = ink?.every((value, axis) => Math.abs(value - colour[axis]) <= SAME_INK);

            shown[group].push({
                across: (x - left) / width,
                down: (y - top) / height,
                colour,
                weight: isInk ? INK_WEIGHT : 1,
            });
        }
    }

    const { picture, tileAt } = layOut(
        photo,
        null,
        // From a corner, parts are only nearly in place, and what shows where one ought to be
        // may be its neighbour. One colour from the triangles known to be its own is safer.
        painted.map(({ colour }, group) => softTile(facing === null ? [] : shown[group], colour)),
    );

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const groups: MeshGroup[] = [];

    painted.forEach(({ corners }, group) => {
        const firstVertex = positions.length / 3;
        const firstIndex = indices.length;
        const made = new Map<string, number>();

        for (const { vertex, borrow, at } of corners) {
            const key = `${vertex}:${borrow}`;
            let index = made.get(key);

            if (index === undefined) {
                index = positions.length / 3;
                made.set(key, index);

                for (let axis = 0; axis < 3; axis += 1) {
                    positions.push(shape.positions[vertex * 3 + axis]);
                    normals.push(shape.normals[vertex * 3 + axis]);
                }

                uvs.push(
                    ...(borrow === -1
                        ? tileAt(
                              group,
                              (at[0] - frames[group].left) / frames[group].width,
                              (at[1] - frames[group].top) / frames[group].height,
                          )
                        : [at[0] / picture.width, at[1] / picture.height]),
                );
            }

            indices.push(index);
        }

        groups.push({
            ...mesh.groups[group],
            color: painted[group].colour,
            firstVertex,
            vertexCount: positions.length / 3 - firstVertex,
            firstIndex,
            indexCount: indices.length - firstIndex,
        });
    });

    const placed = Float32Array.from(uvs);

    return {
        mesh: {
            positions: Float32Array.from(positions),
            normals: Float32Array.from(normals),
            colors: bake(placed, picture),
            indices: Uint32Array.from(indices),
            uvs: placed,
            groups,
        },
        picture,
    };
}

/** Each pixel the mean of its surroundings, twice over, which is near enough a soft blur. */
function soften({ width, height, data }: PhotoPixels, reach: number): PhotoPixels {
    let source = data;

    for (let pass = 0; pass < 4; pass += 1) {
        const target = new Uint8ClampedArray(source.length).fill(255);
        const [lines, along, step, stride] =
            pass % 2 === 0 ? [height, width, 4, width * 4] : [width, height, width * 4, 4];

        for (let line = 0; line < lines; line += 1) {
            for (let channel = 0; channel < 3; channel += 1) {
                const at = (index: number) =>
                    line * stride + Math.min(along - 1, Math.max(0, index)) * step + channel;
                let sum = 0;

                for (let index = -reach; index <= reach; index += 1) {
                    sum += source[at(index)];
                }

                for (let index = 0; index < along; index += 1) {
                    target[at(index)] = sum / (reach * 2 + 1);
                    sum += source[at(index + reach + 1)] - source[at(index - reach)];
                }
            }
        }

        source = target;
    }

    return { width, height, data: source };
}

/**
 * A moulded solid wearing its photo.
 *
 * `faced` is for anything with a face: the far side gets the photo out of focus,
 * so a person has a shirt-coloured back and not a second face on it.
 */
export function skinMould({ mesh, back }: Mould, photo: PhotoPixels, faced: boolean): SkinnedModel {
    const { picture } = layOut(
        photo,
        faced
            ? soften(photo, Math.max(1, Math.round(Math.max(photo.width, photo.height) / 60)))
            : null,
        [],
    );
    const source = mesh.uvs ?? new Float32Array(back.length * 2);
    const uvs = Float32Array.from(source, (value, index) => {
        if (index % 2 === 0) {
            return value;
        }

        const below = faced && back[(index - 1) / 2] === 1 ? 1 : 0;

        return ((value + below) * photo.height) / picture.height;
    });
    const colors = bake(uvs, picture);
    const samples = Array.from({ length: Math.floor(back.length / 7) }, (_, index): Vector3 => {
        const at = index * 21;

        return [colors[at], colors[at + 1], colors[at + 2]];
    });

    return {
        mesh: {
            ...mesh,
            uvs,
            colors,
            groups: mesh.groups.map((group) => ({
                ...group,
                color: typicalColour(samples, group.color),
            })),
        },
        picture,
    };
}
