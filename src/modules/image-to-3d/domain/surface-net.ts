import { cornerAt, type HeightGrid } from "./height-grid";

/**
 * A surface made of four-sided faces, each vertex shared by the faces round it.
 *
 * In the object's own axes from here on: x to the right as the photo was taken, y up and z
 * toward the camera. Faces run anticlockwise seen from outside.
 */
export type QuadNet = {
    readonly positions: Float32Array;
    readonly quads: Uint32Array;
};

/** Loose bits with fewer vertices than this share of the object are crumbs. */
const CRUMB_SHARE = 0.01;

/** Further outside than any corner is. */
const EMPTY = -1e3;

/** The model's x, y and z are toward the camera, right and up. */
const TO_OBJECT = [2, 0, 1] as const;

/** The twelve edges of a cell, as pairs of its corners; bit 0 of a corner is x, 1 y, 2 z. */
const CELL_EDGES = [0, 1, 2].flatMap((axis) =>
    [0, 1, 2, 3, 4, 5, 6, 7]
        .filter((corner) => ((corner >> axis) & 1) === 0)
        .map((corner) => [corner, corner | (1 << axis)] as const),
);

/**
 * The surface between dense and empty, one vertex to a cell it passes through.
 *
 * Rather than marching cubes: it needs no table of 256 cases, makes no slivers, and comes
 * out in quads, which is what the skin is cut into. Its vertex is the middle of where the
 * surface crosses the cell's edges.
 */
export function surfaceNet(grid: HeightGrid): QuadNet {
    const { side } = grid;
    const heights = withEmptyRim(grid);
    const steps = [1, side, side * side];
    const offsets = Array.from(
        { length: 8 },
        (_, corner) =>
            (corner & 1) * steps[0] + ((corner >> 1) & 1) * steps[1] + (corner >> 2) * steps[2],
    );
    const vertexOf = new Int32Array(side ** 3).fill(-1);
    const positions: number[] = [];
    const quads: number[] = [];

    for (let z = 0; z < side - 1; z += 1) {
        for (let y = 0; y < side - 1; y += 1) {
            for (let x = 0; x < side - 1; x += 1) {
                const cell = (z * side + y) * side + x;
                const inside = offsets.reduce(
                    (count, offset) => count + (heights[cell + offset] > 0 ? 1 : 0),
                    0,
                );

                if (inside === 0 || inside === 8) {
                    continue;
                }

                const sum = [0, 0, 0];
                let crossings = 0;

                for (const [from, to] of CELL_EDGES) {
                    const [start, end] = [
                        heights[cell + offsets[from]],
                        heights[cell + offsets[to]],
                    ];

                    if (start > 0 === end > 0) {
                        continue;
                    }

                    crossings += 1;

                    for (let axis = 0; axis < 3; axis += 1) {
                        const [first, last] = [(from >> axis) & 1, (to >> axis) & 1];

                        sum[axis] += first + ((last - first) * start) / (start - end);
                    }
                }

                const [ahead, right, up] = [x, y, z].map((corner, axis) =>
                    cornerAt(corner + sum[axis] / crossings, side),
                );

                vertexOf[cell] = positions.length / 3;
                positions.push(right, up, ahead);
            }
        }
    }

    // A face for every edge of the grid the surface crosses, from the four cells round it.
    for (let corner = 0; corner < heights.length; corner += 1) {
        for (let axis = 0; axis < 3; axis += 1) {
            const isInside = heights[corner] > 0;

            if (isInside === heights[corner + steps[axis]] > 0) {
                continue;
            }

            const [across, up] = [steps[(axis + 1) % 3], steps[(axis + 2) % 3]];
            const round = [corner - across - up, corner - up, corner, corner - across].map(
                (cell) => vertexOf[cell],
            );

            quads.push(...(isInside ? round : round.toReversed()));
        }
    }

    return withoutCrumbs({
        positions: Float32Array.from(positions),
        quads: Uint32Array.from(quads),
    });
}

/**
 * The grid with its two outermost layers empty, so that the surface always closes and every
 * edge it crosses has a cell on all four sides.
 */
function withEmptyRim({ side, heights }: HeightGrid): Float32Array {
    const isRim = (index: number) => index < 2 || index > side - 3;

    return heights.map((height, index) =>
        isRim(index % side) ||
        isRim(Math.floor(index / side) % side) ||
        isRim(Math.floor(index / side ** 2))
            ? EMPTY
            : height,
    );
}

/** The net without the specks that float round it, which stand for nothing in the photo. */
function withoutCrumbs({ positions, quads }: QuadNet): QuadNet {
    const count = positions.length / 3;
    const parent = Uint32Array.from({ length: count }, (_, vertex) => vertex);
    const rootOf = (vertex: number) => {
        let root = vertex;

        while (parent[root] !== root) {
            parent[root] = parent[parent[root]];
            root = parent[root];
        }

        return root;
    };

    for (let corner = 0; corner < quads.length; corner += 1) {
        const [here, next] = [rootOf(quads[corner]), rootOf(quads[corner - (corner % 4)])];

        parent[here] = next;
    }

    const sizes = new Uint32Array(count);

    for (let vertex = 0; vertex < count; vertex += 1) {
        sizes[rootOf(vertex)] += 1;
    }

    const least = sizes.reduce((most, size) => Math.max(most, size), 0) * CRUMB_SHARE;
    const places = new Int32Array(count).fill(-1);
    const kept: number[] = [];

    for (let vertex = 0; vertex < count; vertex += 1) {
        if (sizes[rootOf(vertex)] >= least) {
            places[vertex] = kept.length / 3;
            kept.push(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]);
        }
    }

    return {
        positions: Float32Array.from(kept),
        quads: quads
            .filter((_, corner) => places[quads[corner - (corner % 4)]] >= 0)
            .map((vertex) => places[vertex]),
    };
}

/** Each vertex of a net in the model's own axes, to ask it about. */
export function inModelAxes(positions: Float32Array): Float32Array {
    return positions.map((_, index) => positions[index - (index % 3) + TO_OBJECT[index % 3]]);
}
