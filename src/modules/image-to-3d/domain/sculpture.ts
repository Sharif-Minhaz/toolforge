import type { Mesh, MeshDetail, PhotoPixels, Sculpture } from "../types";
import { scaleMesh } from "./assemble";
import { bleedObject, withoutFloorShade, withoutPinholes } from "./cut-out";
import { everySecond, type HeightGrid } from "./height-grid";
import type { FinishedModel } from "./photo-model";
import { FIT_SIDE, fitSculptCamera, uprightTilt } from "./sculpt-camera";
import { frameObject, framePhoto, seenInFrame, type SculptFrame } from "./sculpt-frame";
import { skinSculpture } from "./sculpt-skin";
import { colorsAt, readVolume } from "./sculpt-volume";
import { inModelAxes, surfaceNet } from "./surface-net";

/**
 * The better shape: the object as TripoSR sculpts it, on a borrowed graphics card.
 *
 * Boxes and cylinders cannot make a tank out of a photo of one's corner. A model that has
 * seen a great many objects can, and this is everything round it that is not the model:
 * the photo made ready for it, the surface found in its answer, and the photo put back on.
 */

export type SculptSubject = {
    readonly photo: PhotoPixels;
    /** The object without the shadow under it, and without holes where it has white print. */
    readonly object: Uint8Array;
    readonly frame: SculptFrame;
};

/** `null` when the object could not be told from what is behind it. */
export function sculptSubject(
    photo: PhotoPixels,
    outline: Uint8Array | null,
): SculptSubject | null {
    if (outline === null) {
        return null;
    }

    const object = withoutPinholes(withoutFloorShade(outline, photo), photo);
    const frame = frameObject(object, photo);

    return frame === null ? null : { photo, object, frame };
}

/** What the sculptor is sent, and what its answer is then fitted to. */
export type SculptRequest = {
    readonly input: PhotoPixels;
    readonly seen: Uint8Array;
};

export function sculptRequest({ photo, object, frame }: SculptSubject): SculptRequest {
    return {
        input: framePhoto(photo, object, frame),
        seen: seenInFrame(object, photo, frame, FIT_SIDE),
    };
}

/** Finds the surface at every smoothness. `null` when the sculptor's answer has none. */
export function sculpt(answer: Uint8Array, seen: Uint8Array): Sculpture | null {
    const volume = readVolume(answer);

    if (volume === null) {
        return null;
    }

    const netOf = (grid: HeightGrid) => {
        const net = surfaceNet(grid);

        return { ...net, colors: colorsAt(volume, inModelAxes(net.positions)) };
    };
    const nets = {
        low: netOf(everySecond(volume.medium)),
        medium: netOf(volume.medium),
        high: netOf(volume.fine),
    };

    if (Object.values(nets).some(({ quads }) => quads.length === 0)) {
        return null;
    }

    return { nets, camera: fitSculptCamera(nets.low, seen), tilt: uprightTilt(nets.low) };
}

/** The half that depends on the smoothness setting. */
export function finishSculpture(
    { nets, camera, tilt }: Sculpture,
    { photo, object, frame }: SculptSubject,
    {
        detail,
        name,
        heightMm,
    }: {
        readonly detail: MeshDetail;
        readonly name: string;
        readonly heightMm: number;
    },
): FinishedModel {
    const surface = bleedObject(photo, object);
    const { mesh, picture } = skinSculpture(nets[detail], { surface, object, frame, camera }, name);
    const upright = standUp(mesh, tilt);

    return {
        mesh: scaleMesh(upright, heightMm),
        picture,
        stats: {
            vertices: mesh.positions.length / 3,
            triangles: mesh.indices.length / 3,
            parts: 1,
            picturePixels: picture.width * picture.height,
        },
        view: { yaw: 0, pitch: tilt },
    };
}

/** Turned about the picture's own left and right until it stands on the floor, at y = 0. */
function standUp(mesh: Mesh, tilt: number): Mesh {
    const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
    const turned = (values: Float32Array) =>
        values.map((value, index) => {
            switch (index % 3) {
                case 1:
                    return value * cos + values[index + 1] * sin;
                case 2:
                    return value * cos - values[index - 1] * sin;
                default:
                    return value;
            }
        });
    const positions = turned(mesh.positions);
    const floor = positions.reduce(
        (least, value, index) => (index % 3 === 1 ? Math.min(least, value) : least),
        Infinity,
    );

    return {
        ...mesh,
        positions: positions.map((value, index) => (index % 3 === 1 ? value - floor : value)),
        normals: turned(mesh.normals),
    };
}
