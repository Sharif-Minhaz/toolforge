import type { PhotoPixels, Vector3 } from "../types";
import { CENTIMETRES_TO_MILLIMETRES, type BuiltObject } from "./assemble";
import { projectPoint, type PhotoCamera } from "./camera";
import { depthInside } from "./cut-out";

/**
 * The model as the photo's own camera sees it: which part is in front at every point, and
 * whether the whole of it covers what the photo shows.
 */

/** The picture's longer side. Coarser than the photo; it only answers "in front?". */
export const DEPTH_EDGE = 420;

export const NO_GROUP = -1;

/** Millimetres on the grounded model to the photo's own pixels, and how near the camera. */
export function photoProjection(
    { shift }: BuiltObject,
    camera: PhotoCamera,
    { width, height }: Pick<PhotoPixels, "width" | "height">,
): (point: Vector3) => Vector3 {
    const longer = Math.max(width, height);

    return ([x, y, z]) => {
        const [across, down, toward] = projectPoint(camera, [
            x / CENTIMETRES_TO_MILLIMETRES - shift[0],
            y / CENTIMETRES_TO_MILLIMETRES - shift[1],
            z / CENTIMETRES_TO_MILLIMETRES - shift[2],
        ]);

        return [(across * longer) / 1000, (down * longer) / 1000, toward];
    };
}

export type DepthPicture = {
    readonly width: number;
    readonly depth: Float32Array;
    readonly group: Int32Array;
};

/** Which surface is nearest the camera at every point of the picture. */
export function lookThrough(
    shape: {
        readonly positions: ArrayLike<number>;
        readonly groups: readonly { readonly faces: ArrayLike<number> }[];
    },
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

/** An edge this far from the object's own, as a share of the photo, still agrees with it. */
const AGREES_WITHIN = 0.012;

/**
 * How well a model covers the object in its photo, from 0 to 1.
 *
 * Counted with some slack, or a chair whose legs are each a pixel out would score no better
 * than a teapot that is the wrong shape altogether.
 */
export function agreement(
    built: BuiltObject,
    camera: PhotoCamera,
    photo: Pick<PhotoPixels, "width" | "height">,
    object: Uint8Array,
): number {
    const scale = DEPTH_EDGE / Math.max(photo.width, photo.height);
    const [width, height] = [photo.width, photo.height].map((side) => Math.ceil(side * scale));
    const project = photoProjection(built, camera, photo);
    const { group } = lookThrough(
        { positions: built.mesh.positions, groups: [{ faces: built.mesh.indices }] },
        (point) => {
            const [x, y, toward] = project(point);

            return [x * scale, y * scale, toward];
        },
        { width, height },
    );
    const shown = Uint8Array.from({ length: width * height }, (_, at) => {
        const x = Math.min(photo.width - 1, Math.floor(((at % width) + 0.5) / scale));
        const y = Math.min(photo.height - 1, Math.floor((Math.floor(at / width) + 0.5) / scale));

        return object[y * photo.width + x];
    });
    const covered = Uint8Array.from(group, (index) => (index === NO_GROUP ? 0 : 1));
    /** The share of one that has the other within reach. */
    const near = (of: Uint8Array, to: Uint8Array) => {
        const away = depthInside(
            to.map((bit) => 1 - bit),
            width,
        );
        let [all, within] = [0, 0];

        of.forEach((bit, at) => {
            all += bit;
            within += bit === 1 && away[at] <= DEPTH_EDGE * AGREES_WITHIN ? 1 : 0;
        });

        return all === 0 ? 0 : within / all;
    };
    const [onObject, onModel] = [near(covered, shown), near(shown, covered)];

    return onObject + onModel === 0 ? 0 : (2 * onObject * onModel) / (onObject + onModel);
}
