import { cornerAt, type HeightGrid } from "@/modules/image-to-3d/domain/height-grid";
import { FINE_SIDE, MEDIUM_SIDE } from "@/modules/image-to-3d/domain/sculpt-volume";
import type { QuadNet } from "@/modules/image-to-3d/domain/surface-net";
import type { Mesh, Vector3 } from "@/modules/image-to-3d/types";

/** How far inside a solid a point is, negative outside. In the object's axes: right, up, near. */
export type Inside = (x: number, y: number, z: number) => number;

export const ball =
    (radius: number, [cx, cy, cz]: Vector3 = [0, 0, 0]): Inside =>
    (x, y, z) =>
        radius - Math.hypot(x - cx, y - cy, z - cz);

export const block =
    ([width, height, depth]: Vector3, [cx, cy, cz]: Vector3 = [0, 0, 0]): Inside =>
    (x, y, z) =>
        Math.min(
            width / 2 - Math.abs(x - cx),
            height / 2 - Math.abs(y - cy),
            depth / 2 - Math.abs(z - cz),
        );

export const both =
    (...solids: readonly Inside[]): Inside =>
    (x, y, z) =>
        Math.max(...solids.map((inside) => inside(x, y, z)));

/** The solid leaning back by so many degrees, as something seen from above comes out. */
export const leaning = (inside: Inside, degrees: number): Inside => {
    const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];

    return (x, y, z) => inside(x, y * cos + z * sin, z * cos - y * sin);
};

/** What is at each corner of a grid, in the model's axes: near runs fastest, then right, then up. */
function* cornersOf(side: number): Generator<[index: number, x: number, y: number, z: number]> {
    for (let index = 0; index < side ** 3; index += 1) {
        yield [
            index,
            cornerAt(Math.floor(index / side) % side, side),
            cornerAt(Math.floor(index / side ** 2), side),
            cornerAt(index % side, side),
        ];
    }
}

/** About as steep as TripoSR's own answers are, and no further from the surface than a byte tells. */
const heightOf = (depth: number) => Math.min(10, Math.max(-10, 40 * depth));

export function gridOf(inside: Inside, side: number): HeightGrid {
    const heights = new Float32Array(side ** 3);

    for (const [index, x, y, z] of cornersOf(side)) {
        heights[index] = heightOf(inside(x, y, z));
    }

    return { side, heights };
}

/** The sculptor's whole answer for a solid, as `spaces/image-to-3d/README.md` lays it out. */
export function volumeOf(
    inside: Inside,
    colorOf: (x: number, y: number, z: number) => Vector3 = () => [128, 128, 128],
): Uint8Array {
    const bytesOf = (side: number) =>
        Uint8Array.from(gridOf(inside, side).heights, (height) =>
            Math.round((height / 10) * 127 + 128),
        );
    const colors = new Uint8Array(MEDIUM_SIDE ** 3 * 3);

    for (const [index, x, y, z] of cornersOf(MEDIUM_SIDE)) {
        colors.set(colorOf(x, y, z), index * 3);
    }

    return concatenated([bytesOf(FINE_SIDE), bytesOf(MEDIUM_SIDE), colors]);
}

function concatenated(blocks: readonly Uint8Array[]): Uint8Array {
    const whole = new Uint8Array(blocks.reduce((sum, { length }) => sum + length, 0));

    blocks.reduce((from, block) => {
        whole.set(block, from);

        return from + block.length;
    }, 0);

    return whole;
}

/** A net as triangles, for the helpers that check a mesh is closed and faces outward. */
export function meshOf({ positions, quads }: QuadNet): Mesh {
    const indices: number[] = [];

    for (let face = 0; face < quads.length; face += 4) {
        const [a, b, c, d] = quads.subarray(face, face + 4);

        indices.push(a, b, c, a, c, d);
    }

    return {
        positions,
        normals: positions,
        colors: new Uint8Array(positions.length),
        indices: Uint32Array.from(indices),
        groups: [],
    };
}

/** How far a set of points reaches along each axis. */
export function reachOf(positions: Float32Array): number[] {
    return [0, 1, 2].map((axis) => {
        const along = positions.filter((_, index) => index % 3 === axis);

        return along.reduce((a, b) => Math.max(a, b)) - along.reduce((a, b) => Math.min(a, b));
    });
}
