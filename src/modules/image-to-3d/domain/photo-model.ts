import { finishObjectSpec, tidyVessels } from "../validation/object-spec";
import type { Mesh, MeshDetail, MeshStats, ObjectSpec, PhotoPixels } from "../types";
import { buildObjectMesh } from "./assemble";
import type { ObjectPieces } from "./bars";
import { bleedObject, outlineReach, ownObject, strokeColour, withoutShadow } from "./cut-out";
import { agreement } from "./depth-picture";
import { mouldObject } from "./mould";
import { fitToPhoto, type PhotoMarks } from "./photo-fit";
import { mapOutline, sharpenBlocks, widenBacks } from "./photo-outline";
import { skinMould, skinParts, type PhotoStand } from "./photo-skin";
import { standSquare, type SquareView } from "./square-view";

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
    readonly way: "moulded" | "described" | PhotoStand;
};

export type FinishedModel = {
    readonly mesh: Mesh;
    readonly stats: MeshStats;
    /** What the mesh's `uvs` point into; `null` when every part is one colour. */
    readonly picture: PhotoPixels | null;
    /** Where the photo was taken from, in radians, to show the model from first. */
    readonly view: { readonly yaw: number; readonly pitch: number } | null;
};

/**
 * Covering its outline worse than this, a model was fitted to a camera that was not there.
 * The ones that came out right scored 0.97 and up, a teapot 0.91 and a violin 0.65.
 */
const MIN_AGREEMENT = 0.94;

/** Parts this near to where they would be seen straight on, as a share of the photo. */
const MAX_STRAYS = 0.1;

/** The slow half, done once an answer: settles the shape before any mesh is built. */
export function prepareModel(answer: PhotoSubject): PreparedModel {
    const { object, marks, photo } = answer;

    if (object.kind !== "built" && answer.outline !== null) {
        return {
            spec: finishObjectSpec(object),
            subject: answer,
            surface: bleedObject(photo, answer.outline),
            way: "moulded",
        };
    }

    const longer = Math.max(photo.width, photo.height);
    const boxes = marks.boxes.map(({ left, top, right, bottom }) => ({
        left: (left * longer) / 1000,
        top: (top * longer) / 1000,
        right: (right * longer) / 1000,
        bottom: (bottom * longer) / 1000,
    }));
    const outline =
        answer.outline === null
            ? null
            : withoutShadow(ownObject(answer.outline, photo, boxes), photo, boxes);
    const subject = { ...answer, outline };
    const ink = outline === null ? null : strokeColour(photo, outline);
    const straightOn = (view: SquareView): PreparedModel => ({
        spec: { ...view.spec, parts: tidyVessels(view.spec.parts) },
        subject,
        surface: view.object === null ? photo : bleedObject(photo, view.object),
        way: {
            camera: view.camera,
            edge: null,
            facing: view.facing,
            isTwoSided: view.isTwoSided,
            ink,
        },
    });
    const square = object.view === "square" ? standSquare(object, marks, photo, outline) : null;

    if (square !== null) {
        return straightOn(square);
    }

    const fit = fitToPhoto(object.pieces, {
        ...marks,
        ...(outline === null ? {} : { outline: outlineReach(outline, photo.width, photo.height) }),
    });
    const edge = fit === null || outline === null ? null : mapOutline(outline, photo);
    const spec = finishObjectSpec(
        fit === null
            ? object
            : {
                  ...object,
                  pieces:
                      edge === null
                          ? fit.pieces
                          : sharpenBlocks(
                                widenBacks(fit.pieces, fit.camera, edge),
                                fit.camera,
                                edge,
                            ),
              },
    );
    const built = fit === null ? null : buildObjectMesh(spec, "low");

    // A teapot photographed from a little above its side was called a corner, and turned
    // and tipped until it was a corner's worth of teapot.
    if (
        outline !== null &&
        (fit === null ||
            built === null ||
            agreement(built, fit.camera, photo, outline) < MIN_AGREEMENT)
    ) {
        const instead = standSquare(object, marks, photo, outline);

        if (instead !== null && instead.strays <= MAX_STRAYS) {
            return straightOn(instead);
        }
    }

    return {
        spec,
        subject,
        surface: outline === null ? photo : bleedObject(photo, outline),
        way:
            fit === null
                ? "described"
                : { camera: fit.camera, edge, facing: null, isTwoSided: true, ink },
    };
}

/** Whether it was built from a photo of one side, where nothing shows how deep a part goes. */
export function isStraightOn({ way }: PreparedModel): boolean {
    return typeof way !== "string" && way.facing !== null;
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

    const { mesh, picture } = skinParts(built, way, surface, detail);

    return {
        mesh,
        picture,
        stats: statsOf(mesh, picture),
        view: { yaw: way.camera.yaw, pitch: way.camera.pitch },
    };
}
