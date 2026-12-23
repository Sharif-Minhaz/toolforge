import type { Mesh, MeshDetail, ObjectSpec, PhotoPixels, Vector3 } from "../types";
import { CENTIMETRES_TO_MILLIMETRES, placeParts } from "./assemble";
import { computeNormals } from "./normals";

/**
 * A solid rounded out of the object's outline in the photo.
 *
 * For what is not put together from pieces: a brain, a person, a leaf, a loaf.
 * Blocked out in primitives those are an egg and a mannequin, however well the
 * parts are placed. Their outline is what makes them recognisable, and the photo
 * has it exactly, so the outline is kept and the body is blown up behind it like
 * a balloon: thick where the shape is wide, thin at its edges, closed all round.
 *
 * What it cannot know is the far side. It is the near side again.
 */

/** Grid cells along the outline's longer side. */
const GRID_CELLS: Record<MeshDetail, number> = { low: 64, medium: 112, high: 176 };

/** Sweeps of the smoothing solve; the surface stops moving well before. */
const SWEEPS_PER_CELL = 2.2;

/** The parts' own depth, kept within this range of what the outline alone suggests. */
const MIN_DEPTH_FACTOR = 0.35;
const MAX_DEPTH_FACTOR = 1.25;

/** Past this turn from the camera a point borrows its colour from further in. */
const FOLD_FROM = 1.12;

/** Height of the folds read from light and dark, as a share of the object. */
const RELIEF_SHARE = 0.022;

export type MouldInput = {
    readonly spec: ObjectSpec;
    readonly photo: PhotoPixels;
    /** From `cutOut`. */
    readonly object: Uint8Array;
    readonly detail: MeshDetail;
    /** Raise light and sink dark: right for folds and bark, wrong for a printed shirt. */
    readonly relief: boolean;
};

export type Mould = {
    readonly mesh: Mesh;
    /** Per vertex: which face of the solid it is on, for the skin. */
    readonly back: Uint8Array;
};

type Frame = { left: number; top: number; right: number; bottom: number };

function frameOf(object: Uint8Array, width: number): Frame {
    const frame: Frame = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };

    for (let pixel = 0; pixel < object.length; pixel += 1) {
        if (object[pixel] === 1) {
            const [x, y] = [pixel % width, Math.floor(pixel / width)];

            frame.left = Math.min(frame.left, x);
            frame.right = Math.max(frame.right, x + 1);
            frame.top = Math.min(frame.top, y);
            frame.bottom = Math.max(frame.bottom, y + 1);
        }
    }

    return frame;
}

/** Running sums, so the mean of any box of pixels is four look-ups. */
function summed(width: number, height: number, valueAt: (pixel: number) => number) {
    const sums = new Float64Array((width + 1) * (height + 1));

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            sums[(y + 1) * (width + 1) + x + 1] =
                valueAt(y * width + x) +
                sums[y * (width + 1) + x + 1] +
                sums[(y + 1) * (width + 1) + x] -
                sums[y * (width + 1) + x];
        }
    }

    /** Total over the box, with everything outside the picture counted as zero. */
    return (x: number, y: number, reach: number) => {
        const clampX = (value: number) => Math.min(width, Math.max(0, Math.round(value)));
        const clampY = (value: number) => Math.min(height, Math.max(0, Math.round(value)));
        const [x0, x1] = [clampX(x - reach), clampX(x + reach)];
        const [y0, y1] = [clampY(y - reach), clampY(y + reach)];

        return (
            sums[y1 * (width + 1) + x1] -
            sums[y0 * (width + 1) + x1] -
            sums[y1 * (width + 1) + x0] +
            sums[y0 * (width + 1) + x0]
        );
    };
}

/** The described object's extents along x, y and z, in centimetres. */
function describedSize(spec: ObjectSpec): number[] {
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];

    for (const { part, mirrored } of placeParts(spec.parts)) {
        part.position.forEach((value, axis) => {
            const centre = axis === 0 && mirrored ? -value : value;

            low[axis] = Math.min(low[axis], centre - part.size[axis] / 2);
            high[axis] = Math.max(high[axis], centre + part.size[axis] / 2);
        });
    }

    return high.map((value, axis) => value - low[axis]);
}

/**
 * Depth over height, from the parts the model described.
 *
 * The photo may show the object from the front or from the side, and the answer
 * does not say which. Its width does: whichever of the object's two widths the
 * outline matches is the one in the picture, and the other is its depth.
 */
function depthShare([width, height, length]: readonly number[], outlineShare: number): number {
    const [front, side] = [width / height, length / height];

    return Math.abs(Math.log(front / outlineShare)) <= Math.abs(Math.log(side / outlineShare))
        ? side
        : front;
}

/**
 * A surface over the outline that is zero at its edge: the square root of the
 * solution of `∇²u = −4`, which over a circle is exactly a hemisphere.
 */
function inflate(inside: Uint8Array, columns: number, rows: number): Float64Array {
    const heights = new Float64Array(columns * rows);
    const sweeps = Math.ceil(Math.max(columns, rows) * SWEEPS_PER_CELL);
    // Over-relaxed Gauss–Seidel at the factor that suits a square this size.
    const relax = 2 / (1 + Math.sin(Math.PI / Math.max(columns, rows)));

    for (let sweep = 0; sweep < sweeps; sweep += 1) {
        for (let row = 1; row < rows - 1; row += 1) {
            for (let column = 1; column < columns - 1; column += 1) {
                const node = row * columns + column;

                if (inside[node] === 1) {
                    const settled =
                        (heights[node - 1] +
                            heights[node + 1] +
                            heights[node - columns] +
                            heights[node + columns] +
                            4) /
                        4;

                    heights[node] += relax * (settled - heights[node]);
                }
            }
        }
    }

    return heights.map((value) => Math.sqrt(Math.max(0, value)));
}

/**
 * Radius of the body at each node, in cells, had it been round there.
 *
 * On a circle a point `d` in from the edge stands `√(2Rd − d²)` high, so height
 * and distance give the radius back. Right at the edge both are nearly nothing,
 * so the nodes there take it from the ones further in.
 */
function bodyRadius(heights: Float64Array, inside: Uint8Array, columns: number): Float64Array {
    const distance = Float64Array.from(inside, (value) => (value === 1 ? Infinity : 0));
    const relaxFrom = (node: number, beside: number, step: number) => {
        distance[node] = Math.min(distance[node], distance[beside] + step);
    };

    for (let node = columns + 1; node < distance.length - columns - 1; node += 1) {
        relaxFrom(node, node - 1, 1);
        relaxFrom(node, node - columns, 1);
        relaxFrom(node, node - columns - 1, Math.SQRT2);
        relaxFrom(node, node - columns + 1, Math.SQRT2);
    }

    for (let node = distance.length - columns - 2; node > columns; node -= 1) {
        relaxFrom(node, node + 1, 1);
        relaxFrom(node, node + columns, 1);
        relaxFrom(node, node + columns + 1, Math.SQRT2);
        relaxFrom(node, node + columns - 1, Math.SQRT2);
    }

    const radius = heights.map((height, node) =>
        distance[node] >= 2 ? (height ** 2 + distance[node] ** 2) / (2 * distance[node]) : 0,
    );

    for (let pass = 0; pass < 5; pass += 1) {
        const before = Float64Array.from(radius);

        for (let node = columns + 1; node < radius.length - columns - 1; node += 1) {
            if (before[node] === 0) {
                radius[node] = Math.max(
                    before[node - 1],
                    before[node + 1],
                    before[node - columns],
                    before[node + columns],
                );
            }
        }
    }

    // Evened out along the edge, or neighbouring points fold by different amounts.
    for (let pass = 0; pass < 6; pass += 1) {
        const before = Float64Array.from(radius);

        for (let node = columns + 1; node < radius.length - columns - 1; node += 1) {
            const near = [-1, 0, 1].flatMap((row) =>
                [-1, 0, 1].map((column) => before[node + row * columns + column]),
            );
            const known = near.filter((value) => value > 0);

            if (before[node] > 0) {
                radius[node] = known.reduce((sum, value) => sum + value, 0) / known.length;
            }
        }
    }

    return radius;
}

/** `null` when the outline is too small to have an inside. */
export function mouldObject(input: MouldInput): Mould | null {
    const { spec, photo, object, detail } = input;
    const { width, height, data } = photo;
    const frame = frameOf(object, width);
    const [wide, tall] = [frame.right - frame.left, frame.bottom - frame.top];

    if (!(wide > 2 && tall > 2)) {
        return null;
    }

    const cell = Math.max(wide, tall) / GRID_CELLS[detail];
    // Two spare nodes round the outline, so its edge never meets the grid's.
    const columns = Math.ceil(wide / cell) + 5;
    const rows = Math.ceil(tall / cell) + 5;
    const pictureX = (column: number) => frame.left + (column - 2) * cell;
    const pictureY = (row: number) => frame.top + (row - 2) * cell;
    const covered = summed(width, height, (pixel) => object[pixel]);
    const reach = Math.max(1, cell * 0.75);
    const boxArea = (Math.round(reach * 2) || 1) ** 2;

    // How much of each node's surroundings is object; the outline is where that is half.
    const cover = new Float64Array(columns * rows);
    const inside = new Uint8Array(columns * rows);

    for (let node = 0; node < cover.length; node += 1) {
        const [column, row] = [node % columns, Math.floor(node / columns)];
        const share = covered(pictureX(column), pictureY(row), reach) / boxArea;

        // Never exactly half, which would put a triangle's corner on its own edge.
        cover[node] = Math.abs(share - 0.5) < 0.02 ? 0.52 : share;
        inside[node] = cover[node] > 0.5 ? 1 : 0;
    }

    const heights = inflate(inside, columns, rows);
    const tallest = heights.reduce((most, value) => Math.max(most, value), 0);

    if (tallest <= 0) {
        return null;
    }

    const described = describedSize(spec);
    const radius = bodyRadius(heights, inside, columns);
    const wanted = (depthShare(described, wide / tall) * tall) / cell / 2 / tallest;
    const factor = Math.min(MAX_DEPTH_FACTOR, Math.max(MIN_DEPTH_FACTOR, wanted));

    // The body without its folds, which is what a picture wraps round.
    const even = Float64Array.from(heights);

    if (input.relief) {
        const light = summed(width, height, (pixel) =>
            object[pixel] === 1
                ? (data[pixel * 4] * 0.3 +
                      data[pixel * 4 + 1] * 0.59 +
                      data[pixel * 4 + 2] * 0.11) /
                  255
                : 0,
        );
        const mean = (x: number, y: number, box: number) =>
            light(x, y, box) / Math.max(1, covered(x, y, box));
        const size = Math.max(columns, rows);

        for (let node = 0; node < heights.length; node += 1) {
            if (inside[node] === 1) {
                const [x, y] = [pictureX(node % columns), pictureY(Math.floor(node / columns))];
                const raised = mean(x, y, cell) - mean(x, y, cell * 7);
                // Nothing at the edge, where the two faces have to meet.
                const room = Math.min(1, heights[node] / (tallest * 0.35));

                heights[node] += Math.max(-1, Math.min(1, raised * 5)) * RELIEF_SHARE * size * room;
                heights[node] = Math.max(0.2, heights[node]);
            }
        }
    }

    const heightCm = spec.heightCm > 0 ? spec.heightCm : described[1];
    const scale = (heightCm * CENTIMETRES_TO_MILLIMETRES) / tall;
    const points: Vector3[] = [];
    const uvs: [number, number][] = [];
    const radii: number[] = [];
    const evenDepths: number[] = [];
    const vertexOf = new Map<string, number>();

    /** `depth` in grid cells; the outline's own points sit at zero. */
    const vertex = (key: string, column: number, row: number, depth: number, evenDepth: number) => {
        const known = vertexOf.get(key);

        if (known !== undefined) {
            return known;
        }

        const [x, y] = [pictureX(column), pictureY(row)];

        vertexOf.set(key, points.length);
        points.push([
            (x - (frame.left + frame.right) / 2) * scale,
            (frame.bottom - y) * scale,
            depth * cell * factor * scale,
        ]);
        uvs.push([x, y]);
        evenDepths.push(evenDepth * cell * factor * scale);
        radii.push(radius[Math.round(row) * columns + Math.round(column)] * cell);

        return points.length - 1;
    };
    const nodeVertex = (node: number) =>
        vertex(`${node}`, node % columns, Math.floor(node / columns), heights[node], even[node]);
    const edgeVertex = (a: number, b: number) => {
        const [first, second] = a < b ? [a, b] : [b, a];
        const share = (0.5 - cover[first]) / (cover[second] - cover[first]);
        const between = (from: number, to: number) => from + (to - from) * share;

        return vertex(
            `${first}:${second}`,
            between(first % columns, second % columns),
            between(Math.floor(first / columns), Math.floor(second / columns)),
            0,
            0,
        );
    };
    const front: number[] = [];

    /** The part of one triangle that lies within the outline, wound as given. */
    const clip = (corners: readonly number[]) => {
        const kept: number[] = [];

        for (const [index, corner] of corners.entries()) {
            const next = corners[(index + 1) % 3];

            if (inside[corner] === 1) {
                kept.push(nodeVertex(corner));
            }

            if (inside[corner] !== inside[next]) {
                kept.push(edgeVertex(corner, next));
            }
        }

        for (let corner = 2; corner < kept.length; corner += 1) {
            front.push(kept[0], kept[corner - 1], kept[corner]);
        }
    };

    for (let row = 0; row < rows - 1; row += 1) {
        for (let column = 0; column < columns - 1; column += 1) {
            const node = row * columns + column;

            // Rows run down the picture and the model stands up, hence the order.
            clip([node, node + columns, node + columns + 1]);
            clip([node, node + columns + 1, node + 1]);
        }
    }

    if (front.length === 0) {
        return null;
    }

    const count = points.length;
    const positions = new Float32Array(count * 6);
    const picture = new Float32Array(count * 4);
    const back = new Uint8Array(count * 2).fill(1, count);
    // The two faces share the outline while normals are worked out, so light
    // runs round the edge instead of breaking there.
    const joined = new Uint32Array(front.length * 2);
    const indices = new Uint32Array(front.length * 2);

    const placeAt = (depthOf: (index: number) => number) => {
        for (const [index, [x, y]] of points.entries()) {
            positions.set([x, y, depthOf(index)], index * 3);
            positions.set([x, y, -depthOf(index)], (count + index) * 3);
        }
    };

    for (let corner = 0; corner < front.length; corner += 3) {
        const face = [front[corner], front[corner + 1], front[corner + 2]];
        const behind = [face[0], face[2], face[1]];

        indices.set(face, corner);
        joined.set(face, corner);
        indices.set(
            behind.map((index) => index + count),
            front.length + corner,
        );
        joined.set(
            behind.map((index) => (points[index][2] === 0 ? index : index + count)),
            front.length + corner,
        );
    }

    placeAt((index) => evenDepths[index]);

    const evenNormals = computeNormals(positions, joined);

    placeAt((index) => points[index][2]);

    const normals = computeNormals(positions, joined);

    for (const [index, point] of points.entries()) {
        if (point[2] === 0) {
            normals.copyWithin((count + index) * 3, index * 3, index * 3 + 3);
        }
    }

    // Seen from the front, a side is a sliver of the photo, and laid along the
    // side it is a smear. So the picture folds back on itself there: round the
    // edge the photo runs inward again at the pace it ran outward.
    for (const [index, [x, y]] of uvs.entries()) {
        const [across, up] = [evenNormals[index * 3], evenNormals[index * 3 + 1]];
        const turned = Math.asin(Math.min(1, Math.hypot(across, up)));
        const fold =
            turned > FOLD_FROM ? ((turned - FOLD_FROM) * radii[index]) / Math.hypot(across, up) : 0;
        const at = [(x - across * fold) / width, (y + up * fold) / height];

        picture.set(at, index * 2);
        picture.set(at, (count + index) * 2);
    }

    // Rounding the outline trims it a little; the model still stands on zero.
    const floor = points.reduce((lowest, point) => Math.min(lowest, point[1]), Infinity);

    for (let offset = 1; offset < positions.length; offset += 3) {
        positions[offset] -= floor;
    }

    return {
        mesh: {
            positions,
            normals,
            colors: new Uint8Array(positions.length),
            indices,
            uvs: picture,
            groups: [
                {
                    name: spec.name,
                    shape: "moulded",
                    mirrored: false,
                    interior: false,
                    color: spec.parts[0]?.color ?? [160, 160, 160],
                    firstVertex: 0,
                    vertexCount: count * 2,
                    firstIndex: 0,
                    indexCount: indices.length,
                },
            ],
        },
        back,
    };
}
