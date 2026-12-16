import { toFilenameStem } from "@/modules/tools/domain/filenames";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";
import type { ScreenshotFormat } from "../types";

/** `checkout-page-edited.png` */
export function buildOutputFilename(originalName: string, format: ScreenshotFormat): string {
    return `${toFilenameStem(originalName)}-edited.${RASTER_FORMAT_EXTENSIONS[format]}`;
}
