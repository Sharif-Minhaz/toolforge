/**
 * How far inside or outside the object each corner of a cube of cells is.
 *
 * On the logarithm of TripoSR's density and measured from its surface, so above zero is
 * inside. Density falls off a cliff at the surface while its logarithm is nearly straight,
 * and a straight line is what the place it crosses zero is read from.
 */
export type HeightGrid = {
    /** Corners along each axis. The first axis runs fastest. */
    readonly side: number;
    readonly heights: Float32Array;
};

/** The object lies within this of the middle on every axis. */
export const VOLUME_REACH = 0.87;

/** A corner's place along any axis. */
export function cornerAt(index: number, side: number): number {
    return VOLUME_REACH * ((2 * index) / (side - 1) - 1);
}

/** Every second corner of a grid: the same object at half the fineness, for nothing. */
export function everySecond({ side, heights }: HeightGrid): HeightGrid {
    const half = (side - 1) / 2 + 1;
    const kept = new Float32Array(half ** 3);

    for (let z = 0; z < half; z += 1) {
        for (let y = 0; y < half; y += 1) {
            for (let x = 0; x < half; x += 1) {
                kept[(z * half + y) * half + x] = heights[(z * 2 * side + y * 2) * side + x * 2];
            }
        }
    }

    return { side: half, heights: kept };
}
