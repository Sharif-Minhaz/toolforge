import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";
import type { CombineFormat, CombineMode } from "../types";

/** `combined.png`, or `contact-sheet.jpg`: the result is a new picture, so it is not named after one input. */
export function buildOutputFilename(mode: CombineMode, format: CombineFormat): string {
    const stem = mode === "contact-sheet" ? "contact-sheet" : "combined";

    return `${stem}.${RASTER_FORMAT_EXTENSIONS[format]}`;
}
