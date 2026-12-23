import type { Mesh, MeshDetail, MeshGroup, PhotoPixels, Vector3 } from "../types";
import { CENTIMETRES_TO_MILLIMETRES, type BuiltObject } from "./assemble";
import { projectPoint, type PhotoCamera } from "./camera";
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
 * part's own average colour.
 *
 * The picture that results is the photo with a strip of plain swatches under it,
 * because a file gets one picture and the plain faces need somewhere to point.
 */

export type SkinnedModel = {
    readonly mesh: Mesh;
    /** What the mesh's `uvs` point into. */
    readonly picture: PhotoPixels;
};

const SWATCH = 16;

/** Longest edge of a painted triangle, as a share of the object. */
const EDGE_SHARE: Record<MeshDetail, number> = { low: 1 / 10, medium: 1 / 24, high: 1 / 40 };
const MAX_TRIANGLES = 60_000;

/** The depth picture's longer side. Coarser than the photo; it only answers "in front?". */
const DEPTH_EDGE = 420;

/** How far behind the nearest surface still counts as that surface. */
const DEPTH_SLACK = 0.018;

/** Faces turned further from the camera than this hold a smear, not a picture. */
const MIN_FACING = 0.03;

/**
 * How near another part in front may come, as a share of the depth picture. The
 * parts are only nearly in place, so just beside an armrest the photo of the
 * cushion behind it is still armrest.
 */
const MARGIN_SHARE = 0.014;

const NO_GROUP = -1;

/** The photo with room under it for swatches and, if asked, a second picture. */
function layOut(photo: PhotoPixels, below: PhotoPixels | null, swatches: readonly Vector3[]) {
    const { width } = photo;
    const perRow = Math.max(1, Math.floor(width / SWATCH));
    const swatchTop = photo.height + (below?.height ?? 0);
    const height = swatchTop + Math.ceil(swatches.length / perRow) * SWATCH;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);

    data.set(photo.data);

    if (below !== null) {
        data.set(below.data, photo.data.length);
    }

    swatches.forEach((color, index) => {
        const left = (index % perRow) * SWATCH;
        const top = swatchTop + Math.floor(index / perRow) * SWATCH;

        for (let y = top; y < top + SWATCH; y += 1) {
            for (let x = left; x < Math.min(width, left + SWATCH); x += 1) {
                data.set(color, (y * width + x) * 4);
            }
        }
    });

    return {
        picture: { width, height, data },
        swatchAt: (index: number): readonly [number, number] => [
            ((index % perRow) * SWATCH + SWATCH / 2) / width,
            (swatchTop + Math.floor(index / perRow) * SWATCH + SWATCH / 2) / height,
        ],
    };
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

type DepthPicture = {
    readonly width: number;
    readonly depth: Float32Array;
    readonly group: Int32Array;
};

/** Which surface is nearest the camera at every point of the picture. */
function lookThrough(
    shape: Shape,
    project: (point: Vector3) => Vector3,
    size: { readonly width: number; readonly height: number },
): DepthPicture {
    const { width, height } = size;
    const depth = new Float32Array(width * height).fill(-Infinity);
    const group = new Int32Array(width * height).fill(NO_GROUP);
    const count = shape.positions.length / 3;
    const points = Array.from({ length: count }, (_, index) =>
        project([
            shape.positions[index * 3],
            shape.positions[index * 3 + 1],
            shape.positions[index * 3 + 2],
        ]),
    );

    shape.groups.forEach(({ faces }, index) => {
        for (let face = 0; face < faces.length; face += 3) {
            const [a, b, c] = [
                points[faces[face]],
                points[faces[face + 1]],
                points[faces[face + 2]],
            ];
            const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

            if (Math.abs(area) < 1e-9) {
                continue;
            }

            const [x0, x1] = [Math.min(a[0], b[0], c[0]), Math.max(a[0], b[0], c[0])];
            const [y0, y1] = [Math.min(a[1], b[1], c[1]), Math.max(a[1], b[1], c[1])];

            for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(height - 1, y1); y += 1) {
                for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(width - 1, x1); x += 1) {
                    const [px, py] = [x + 0.5, y + 0.5];
                    const u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
                    const v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
                    const w = 1 - u - v;

                    if (u < 0 || v < 0 || w < 0) {
                        continue;
                    }

                    const toward = u * a[2] + v * b[2] + w * c[2];

                    if (toward > depth[y * width + x]) {
                        depth[y * width + x] = toward;
                        group[y * width + x] = index;
                    }
                }
            }
        }
    });

    return { width, depth, group };
}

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

/**
 * The model `buildObjectMesh` built from a fitted object, wearing the photo it was
 * fitted to. The photo is taken as `bleedObject` leaves it: parts never land on
 * their picture to the pixel.
 */
export function skinParts(
    built: BuiltObject,
    camera: PhotoCamera,
    photo: PhotoPixels,
    outline: OutlineMap | null,
    detail: MeshDetail,
): SkinnedModel {
    const { mesh, shift } = built;
    const size = Math.max(
        1,
        mesh.positions.reduce((most, value) => Math.max(most, Math.abs(value)), 0),
    );
    let longest = size * EDGE_SHARE[detail];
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
    /** Millimetres on the grounded model to the photo's own pixels. */
    const project = ([x, y, z]: Vector3): Vector3 => {
        const [across, down, toward] = projectPoint(camera, [
            x / CENTIMETRES_TO_MILLIMETRES - shift[0],
            y / CENTIMETRES_TO_MILLIMETRES - shift[1],
            z / CENTIMETRES_TO_MILLIMETRES - shift[2],
        ]);

        return [(across * longer) / 1000, (down * longer) / 1000, toward];
    };

    if (outline !== null) {
        shape = trimPanels(shape, mesh.groups, project, outline);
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
    const centres = shape.groups.map(({ faces }) => {
        const low = [Infinity, Infinity];
        const high = [-Infinity, -Infinity];

        for (const index of faces) {
            [0, 2].forEach((axis, slot) => {
                low[slot] = Math.min(low[slot], shape.positions[index * 3 + axis]);
                high[slot] = Math.max(high[slot], shape.positions[index * 3 + axis]);
            });
        }

        return [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2] as const;
    });
    const middleX = shift[0] * CENTIMETRES_TO_MILLIMETRES;
    const borrows: readonly Borrow[] = [
        // Itself first: most of the front of the object is simply in the photo.
        { own: true, move: (point) => point, flips: false },
        { own: false, move: ([x, y, z]) => [2 * middleX - x, y, z], flips: true },
        {
            own: false,
            move: ([x, y, z], group) => [2 * centres[group][0] - x, y, 2 * centres[group][1] - z],
            flips: false,
        },
    ];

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
        const facing =
            ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * (flips ? 1 : -1);
        const share = facing / (area * pixelsPerMillimetre ** 2);

        if (!(share >= MIN_FACING)) {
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
                // Borrowing from another part would put a seat's picture on a leg.
                (own || mesh.groups[view.group[at]]?.name === mesh.groups[group].name)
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

        return (
            clear >= 3 &&
            !crowded(Math.floor(x * depthScale), Math.floor(y * depthScale), group, toward)
        );
    };

    const painted = shape.groups.map(({ faces }, group) => {
        const vertices = [...new Set(faces)];
        const places = borrows.map((borrow) => projectAll(vertices, group, borrow));
        const corners: { vertex: number; borrow: number; at: readonly [number, number] }[] = [];
        const samples: Vector3[] = [];

        for (let face = 0; face < faces.length; face += 3) {
            const triangle = [faces[face], faces[face + 1], faces[face + 2]];
            const area = triangleArea(shape.positions, triangle);
            const found = borrows.findIndex((borrow, index) =>
                isSeen(
                    triangle.map((vertex) => places[index].get(vertex) ?? [0, 0, 0]),
                    area,
                    group,
                    borrow,
                ),
            );
            let [across, down] = [0, 0];

            for (const vertex of triangle) {
                const [x, y] = places[found]?.get(vertex) ?? [0, 0];

                corners.push({ vertex, borrow: found, at: [x, y] });
                across += x / 3;
                down += y / 3;
            }

            if (found !== -1) {
                samples.push([across, down, 0]);
            }
        }

        return { corners, samples };
    });

    const swatches = painted.map(({ samples }, group) =>
        typicalColour(
            samples.map(([x, y]) => colourUnder(photo, x / photo.width, y / photo.height)),
            mesh.groups[group].color,
        ),
    );
    const { picture, swatchAt } = layOut(photo, null, swatches);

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
                        ? swatchAt(group)
                        : [at[0] / picture.width, at[1] / picture.height]),
                );
            }

            indices.push(index);
        }

        groups.push({
            ...mesh.groups[group],
            color: swatches[group],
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
