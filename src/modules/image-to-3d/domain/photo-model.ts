import { finishObjectSpec } from "../validation/object-spec";
import type { Mesh, MeshDetail, MeshStats, ObjectSpec, PhotoPixels } from "../types";
import { buildObjectMesh } from "./assemble";
import type { ObjectPieces } from "./bars";
import type { PhotoCamera } from "./camera";
import { bleedObject, outlineReach } from "./cut-out";
import { mouldObject } from "./mould";
import { fitToPhoto, type PhotoMarks } from "./photo-fit";
import { mapOutline, sharpenBlocks, widenBacks, type OutlineMap } from "./photo-outline";
import { skinMould, skinParts } from "./photo-skin";

/**
 * From an answer and its photo to a finished model, by whichever way suits it.
 *
 * Three ways, best first. A body with no parts to speak of is moulded from its
 * outline. An object built from pieces has them moved to where the photo shows
 * them. Both then wear the photo. When the photo cannot be cut out or nothing
 * fits it, the pieces stand as described, in one colour each.
 */

export type PhotoSubject = {
    readonly object: ObjectPieces;
    readonly marks: PhotoMarks;
    readonly photo: PhotoPixels;
    /** From `cutOut`. */
    readonly outline: Uint8Array | null;
};

export type PreparedModel = {
    readonly spec: ObjectSpec;
    readonly subject: PhotoSubject;
    /** The photo with its backdrop painted over, ready to be worn. */
    readonly surface: PhotoPixels;
    readonly way:
        | "moulded"
        | "described"
        | { readonly camera: PhotoCamera; readonly edge: OutlineMap | null };
};

export type FinishedModel = {
    readonly mesh: Mesh;
    readonly stats: MeshStats;
    /** What the mesh's `uvs` point into; `null` when every part is one colour. */
    readonly picture: PhotoPixels | null;
    /** Where the photo was taken from, in radians, to show the model from first. */
    readonly view: { readonly yaw: number; readonly pitch: number } | null;
};

/** The slow half, done once an answer: settles the shape before any mesh is built. */
export function prepareModel(subject: PhotoSubject): PreparedModel {
    const { object, marks, photo, outline } = subject;
    const surface = outline === null ? photo : bleedObject(photo, outline);

    if (object.kind !== "built" && outline !== null) {
        return { spec: finishObjectSpec(object), subject, surface, way: "moulded" };
    }

    const fit = fitToPhoto(object.pieces, {
        ...marks,
        ...(outline === null ? {} : { outline: outlineReach(outline, photo.width, photo.height) }),
    });

    const edge = fit === null || outline === null ? null : mapOutline(outline, photo);

    return fit === null
        ? { spec: finishObjectSpec(object), subject, surface, way: "described" }
        : {
              spec: finishObjectSpec({
                  ...object,
                  pieces:
                      edge === null
                          ? fit.pieces
                          : sharpenBlocks(
                                widenBacks(fit.pieces, fit.camera, edge),
                                fit.camera,
                                edge,
                            ),
              }),
              subject,
              surface,
              way: { camera: fit.camera, edge },
          };
}

function statsOf(mesh: Mesh, picture: PhotoPixels): MeshStats {
    return {
        vertices: mesh.positions.length / 3,
        triangles: mesh.indices.length / 3,
        parts: mesh.groups.length,
        picturePixels: picture.width * picture.height,
    };
}

/** The half that depends on the smoothness setting. `null` when nothing could be built. */
export function finishModel(
    { spec, subject, surface, way }: PreparedModel,
    detail: MeshDetail,
): FinishedModel | null {
    const { object, photo, outline } = subject;

    if (way === "moulded" && outline !== null) {
        const mould = mouldObject({
            spec,
            photo,
            object: outline,
            detail,
            relief: object.kind === "natural",
        });

        if (mould !== null) {
            const { mesh, picture } = skinMould(mould, surface, object.kind === "figure");

            return { mesh, picture, stats: statsOf(mesh, picture), view: { yaw: 0, pitch: 0 } };
        }
    }

    const built = buildObjectMesh(spec, detail);

    if (built === null) {
        return null;
    }

    if (typeof way === "string") {
        return { mesh: built.mesh, picture: null, stats: built.stats, view: null };
    }

    const { mesh, picture } = skinParts(built, way.camera, surface, way.edge, detail);

    return {
        mesh,
        picture,
        stats: statsOf(mesh, picture),
        view: { yaw: way.camera.yaw, pitch: way.camera.pitch },
    };
}
