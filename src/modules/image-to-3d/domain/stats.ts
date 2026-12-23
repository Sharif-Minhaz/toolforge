import type { MeshStats, ModelFormat } from "../types";

/** What a photo comes to as a JPEG at `PICTURE_JPEG_QUALITY`, near enough. */
const PICTURE_BYTES_PER_PIXEL = 0.16;

/**
 * Roughly how large the download will be, for the line under the format picker.
 *
 * An order of magnitude, not a promise: the ZIP's own overhead and the
 * per-part headers are ignored. STL is the odd one because it shares no
 * vertices at all — fifty bytes per triangle, whatever the mesh looked like
 * going in.
 */
export function estimateBytes(stats: MeshStats, format: ModelFormat): number {
    const picture = (stats.picturePixels ?? 0) * PICTURE_BYTES_PER_PIXEL;
    const pictured = stats.picturePixels !== undefined;

    switch (format) {
        case "stl":
            return 84 + stats.triangles * 50;
        case "glb":
            // Six floats of attributes per vertex, three indices per triangle,
            // and a node, mesh and material of JSON per part.
            return (
                512 +
                stats.vertices * (pictured ? 32 : 24) +
                stats.triangles * 12 +
                stats.parts * 400 +
                picture
            );
        case "ply":
            return 512 + stats.vertices * 27 + stats.triangles * 13;
        case "obj":
            // Text, and the digits dominate: two lines per vertex at roughly
            // this width, plus a face line whose indices grow with the mesh.
            return (
                512 +
                stats.vertices * (pictured ? 86 : 64) +
                stats.triangles * (pictured ? 48 : 30) +
                stats.parts * 120 +
                picture
            );
    }
}
