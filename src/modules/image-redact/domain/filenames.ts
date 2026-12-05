import { toFilenameStem } from "@/modules/tools/domain/filenames";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";
import type { RedactFormat } from "../types";

/** `receipt-redacted.png` — the reader's own name, plus what was done to it. */
export function buildOutputFilename(originalName: string, format: RedactFormat): string {
    return `${toFilenameStem(originalName)}-redacted.${RASTER_FORMAT_EXTENSIONS[format]}`;
}
