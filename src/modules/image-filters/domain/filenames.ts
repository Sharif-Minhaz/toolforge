import { toFilenameStem } from "@/modules/tools/domain/filenames";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";
import type { FilterId, FilterOutputFormat } from "../types";

/** `holiday-sepia.png` — the reader's name, plus which look it wears. */
export function buildOutputFilename(
    originalName: string,
    filter: FilterId,
    format: FilterOutputFormat,
): string {
    const suffix = filter === "none" ? "copy" : filter;

    return `${toFilenameStem(originalName)}-${suffix}.${RASTER_FORMAT_EXTENSIONS[format]}`;
}
