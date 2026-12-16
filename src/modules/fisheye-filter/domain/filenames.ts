import { toFilenameStem } from "@/modules/tools/domain/filenames";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";
import type { FisheyeFormat, LensMode } from "../types";

/** `holiday-fisheye.jpg`, or `holiday-straight.jpg` for one with the bend taken out. */
export function buildOutputFilename(
    originalName: string,
    mode: LensMode,
    format: FisheyeFormat,
): string {
    const suffix = mode === "add" ? "fisheye" : "straight";

    return `${toFilenameStem(originalName)}-${suffix}.${RASTER_FORMAT_EXTENSIONS[format]}`;
}
