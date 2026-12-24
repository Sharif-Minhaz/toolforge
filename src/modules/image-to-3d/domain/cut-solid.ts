import { Earcut } from "three/src/extras/Earcut.js";

import type { MeshDetail, PartOutline, Vector3 } from "../types";
import type { Patch } from "./primitives";
import { signedArea, simplify, type Point } from "./trace";

/**
 * A part sawn out along its outline in the photo, as deep as it was described.
 *
 * The front, the back and every row between them are the same points in the same
 * order, brought in by different amounts. So the solid is closed however awkward the
 * outline is, and only the flat of it has to be divided into triangles at all.
 */

/** How far the outline may be straightened, in pixels of the photo it was read from. */
const SLACK_PIXELS: Record<MeshDetail, number> = { low: 2.6, medium: 1.1, high: 0.6 };

/** Rows a rounded edge is turned over in. */
const EDGE_ROWS: Record<MeshDetail, number> = { low: 1, medium: 3, high: 5 };

/** An outline turning more sharply than this has a corner there, and light breaks on it. */
const CREASE = Math.cos((32 * Math.PI) / 180);

/**
 * How much of the way across the outline an edge may turn over. The two sides of a
 * thin part are straightened separately, and nearer the middle they would cross.
 */
const MAX_INSET = 0.42;

/** Shares of that tried in turn, until what is left of the flat can still be divided. */
const INSET_SHARES = [1, 0.8, 0.6, 0.4, 0.2, 0];

/** Points in line with each other are dropped by the triangulator, and the solid opens. */
const JITTER_PIXELS = 0.004;

type Loop = { readonly start: number; readonly length: number };

type Flat = {
    readonly points: readonly Point[];
    readonly loops: readonly Loop[];
    /** Corners of the flat's triangles, anticlockwise. */
    readonly triangles: readonly number[];
};

/** A flat whose edge is turned over: how far each point comes in, and what is left between. */
type Turned = Pick<Flat, "triangles"> & { readonly inward: readonly Point[] };

function neighbours({ start, length }: Loop, at: number): [before: number, after: number] {
    const place = at - start;

    return [start + ((place + length - 1) % length), start + ((place + 1) % length)];
}

function corner(points: readonly Point[], a: number, b: number, c: number): number {
    const [[ax, ay], [bx, by], [cx, cy]] = [points[a], points[b], points[c]];

    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** Whether the triangles cover the outline edge for edge, which is what closes the solid. */
function isWhole(triangles: readonly number[], loops: readonly Loop[]): boolean {
    const open = new Set<string>();

    for (let index = 0; index < triangles.length; index += 3) {
        for (const [from, to] of [
            [0, 1],
            [1, 2],
            [2, 0],
        ]) {
            const [a, b] = [triangles[index + from], triangles[index + to]];

            if (open.has(`${a}:${b}`)) {
                return false;
            }

            if (!open.delete(`${b}:${a}`)) {
                open.add(`${a}:${b}`);
            }
        }
    }

    const edges = loops.reduce((sum, { length }) => sum + length, 0);

    return (
        open.size === edges &&
        loops.every((loop) =>
            Array.from({ length: loop.length }, (_, step) => loop.start + step).every((at) =>
                open.has(`${at}:${neighbours(loop, at)[1]}`),
            ),
        )
    );
}

/** The flat between the loops as triangles, or `null` when they cannot be told apart. */
function divide(points: readonly Point[], loops: readonly Loop[]): number[] | null {
    const found = Earcut.triangulate(
        points.flat(),
        loops.slice(1).map(({ start }) => start),
    );
    const triangles: number[] = [];

    for (let index = 0; index < found.length; index += 3) {
        const [a, b, c] = [found[index], found[index + 1], found[index + 2]];

        triangles.push(...(corner(points, a, b, c) < 0 ? [a, c, b] : [a, b, c]));
    }

    return isWhole(triangles, loops) ? triangles : null;
}

function flatten(rings: readonly (readonly Point[])[], grain: number): Flat | null {
    const points: Point[] = [];
    const loops: Loop[] = [];

    for (const ring of rings) {
        const start = points.length;

        loops.push({ start, length: ring.length });
        ring.forEach(([x, y], index) => {
            // The golden ratio's multiples never fall in step with each other.
            const share = ((start + index) * 0.6180339887) % 1;

            points.push([
                x + (share - 0.5) * grain * JITTER_PIXELS,
                y + (((share * 7.13) % 1) - 0.5) * grain * JITTER_PIXELS,
            ]);
        });
    }

    const triangles = divide(points, loops);

    return triangles === null ? null : { points, loops, triangles };
}

/** As plain as the setting asks for, or as near to that as still closes. */
function readFlat(
    rings: readonly (readonly Point[])[],
    grain: number,
    detail: MeshDetail,
): Flat | null {
    for (const share of [1, 0.5, 0.25, 0]) {
        const plain = rings
            .map((ring) => simplify(ring, SLACK_PIXELS[detail] * share * grain))
            .filter((ring) => ring.length >= 3 && signedArea(ring) !== 0);
        const flat = plain.length === 0 ? null : flatten(plain, grain);

        if (flat !== null) {
            return flat;
        }
    }

    return null;
}

/** Brings the outline in all round, by as much as the edge asks and the part has room for. */
function turnEdge({ points, loops, triangles }: Flat, edge: number): Turned {
    const still = { triangles, inward: points.map((): Point => [0, 0]) };

    if (edge <= 0) {
        return still;
    }

    const inward = loops.flatMap((loop) =>
        Array.from({ length: loop.length }, (_, step): Point => {
            const at = loop.start + step;
            const [before, after] = neighbours(loop, at);
            const normals = [
                [before, at],
                [at, after],
            ].map(([from, to]) => {
                const [x, y] = [points[to][0] - points[from][0], points[to][1] - points[from][1]];
                const length = Math.hypot(x, y) || 1;

                return [-y / length, x / length];
            });
            const [x, y] = [normals[0][0] + normals[1][0], normals[0][1] + normals[1][1]];
            // The bevel keeps its width past a corner, up to a point on a sharp one.
            const reach = Math.max(0.5, (x * x + y * y) / 2);

            return [x / reach, y / reach];
        }),
    );
    const edges = loops.flatMap((loop) =>
        Array.from({ length: loop.length }, (_, step) => {
            const at = loop.start + step;

            return [at, neighbours(loop, at)[1]] as const;
        }),
    );
    const room = points.map(([x, y], at) => {
        const [dx, dy] = inward[at];
        let nearest = Infinity;

        for (const [from, to] of edges) {
            if (from === at || to === at) {
                continue;
            }

            const [ax, ay] = [points[from][0] - x, points[from][1] - y];
            const [ex, ey] = [points[to][0] - points[from][0], points[to][1] - points[from][1]];
            const across = dx * ey - dy * ex;

            if (Math.abs(across) < 1e-12) {
                continue;
            }

            const along = (ax * ey - ay * ex) / across;
            const share = (ax * dy - ay * dx) / across;

            if (along > 1e-9 && share >= 0 && share <= 1) {
                nearest = Math.min(nearest, along);
            }
        }

        return Math.min(edge, nearest * MAX_INSET);
    });
    // No deeper than beside it, or one long gap in the outline leaves a spike.
    let depths = room;

    for (let pass = 0; pass < 2; pass += 1) {
        const held = depths;

        depths = loops.flatMap((loop) =>
            Array.from({ length: loop.length }, (_, step) => {
                const at = loop.start + step;
                const [before, after] = neighbours(loop, at);

                return Math.min(held[at], (held[before] + held[at] + held[after]) / 3);
            }),
        );
    }

    for (const share of INSET_SHARES) {
        const moves = inward.map(([x, y], at): Point => [
            x * depths[at] * share,
            y * depths[at] * share,
        ]);
        const left = divide(
            points.map(([x, y], at) => [x + moves[at][0], y + moves[at][1]]),
            loops,
        );

        if (left !== null) {
            return { triangles: left, inward: moves };
        }
    }

    return still;
}

type Row = {
    /** Share of the way in the edge goes. */
    readonly inset: number;
    /** Centimetres toward the camera, on a part that does not narrow. */
    readonly lift: number;
};

function rowsOf(half: number, edge: number, detail: MeshDetail): Row[] {
    if (edge <= 0) {
        return [
            { inset: 0, lift: half },
            { inset: 0, lift: -half },
        ];
    }

    const turn = Math.min(edge, half);
    const steps = EDGE_ROWS[detail];
    const front = Array.from({ length: steps + 1 }, (_, step): Row => {
        const angle = ((step / steps) * Math.PI) / 2;

        return {
            inset: 1 - Math.sin(angle),
            lift: half - turn * (1 - Math.cos(angle)),
        };
    });
    const back = front.toReversed().map(({ inset, lift }) => ({ inset, lift: -lift }));

    // Turned right over, the two halves meet in one row.
    return [...front, ...(turn >= half ? back.slice(1) : back)];
}

/**
 * `null` when the outline cannot be divided, which leaves the caller its primitive.
 *
 * `taper` narrows the part toward its top the way the photo cannot show: away from
 * the camera. What it does across the picture is in the outline already.
 */
export function cutSolid(
    { faces, across, up, edge, grain }: PartOutline,
    depth: number,
    taper: number,
    detail: MeshDetail,
): Patch[] | null {
    const toward: Vector3 = [
        across[1] * up[2] - across[2] * up[1],
        across[2] * up[0] - across[0] * up[2],
        across[0] * up[1] - across[1] * up[0],
    ];
    const heights = faces.flatMap((rings) => rings[0].map(([, y]) => y));
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    const rows = rowsOf(depth / 2, edge, detail);
    const patches: Patch[] = [];

    for (const rings of faces) {
        const flat = readFlat(rings, grain, detail);

        if (flat === null) {
            return null;
        }

        const { points, loops } = flat;
        const { triangles, inward } = turnEdge(flat, edge);
        const push = (patch: Patch, at: number, { inset, lift }: Row) => {
            const x = points[at][0] + inward[at][0] * inset;
            const y = points[at][1] + inward[at][1] * inset;
            const z = lift * (1 + (taper - 1) * ((y - low) / (high - low || 1)));

            for (let axis = 0; axis < 3; axis += 1) {
                patch.positions.push(across[axis] * x + up[axis] * y + toward[axis] * z);
            }

            return patch.positions.length / 3 - 1;
        };

        for (const row of [rows[0], rows[rows.length - 1]]) {
            const cap: Patch = { positions: [], indices: [] };

            points.forEach((_, at) => push(cap, at, row));

            for (let index = 0; index < triangles.length; index += 3) {
                const [a, b, c] = triangles.slice(index, index + 3);

                cap.indices.push(...(row === rows[0] ? [a, b, c] : [a, c, b]));
            }

            patches.push(cap);
        }

        const side: Patch = { positions: [], indices: [] };

        for (const loop of loops) {
            const column = (at: number) => rows.map((row) => push(side, at, row));
            const columns = Array.from({ length: loop.length }, (_, step) => {
                const at = loop.start + step;
                const [before, after] = neighbours(loop, at);
                const [a, b, c] = [points[before], points[at], points[after]];
                const [p, q] = [
                    [b[0] - a[0], b[1] - a[1]],
                    [c[0] - b[0], c[1] - b[1]],
                ];
                const straight =
                    (p[0] * q[0] + p[1] * q[1]) / (Math.hypot(...p) * Math.hypot(...q) || 1);
                const arriving = column(at);

                return { arriving, leaving: straight < CREASE ? column(at) : arriving };
            });

            columns.forEach(({ leaving }, step) => {
                const { arriving } = columns[(step + 1) % columns.length];

                for (let row = 0; row < rows.length - 1; row += 1) {
                    side.indices.push(
                        leaving[row],
                        leaving[row + 1],
                        arriving[row + 1],
                        leaving[row],
                        arriving[row + 1],
                        arriving[row],
                    );
                }
            });
        }

        patches.push(side);
    }

    return patches;
}
