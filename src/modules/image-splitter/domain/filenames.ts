import { buildTimestampedFilename, toFilenameStem } from "@/modules/tools/domain/filenames";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";
import type { SplitFormat, Tile } from "../types";

/** `holiday-r2c3.png` — the reader's name, and which cell of the grid this is. */
export function buildTileFilename(
    originalName: string,
    tile: Pick<Tile, "row" | "column">,
    format: SplitFormat,
): string {
    return `${toFilenameStem(originalName)}-r${tile.row}c${tile.column}.${RASTER_FORMAT_EXTENSIONS[format]}`;
}

/** `toolforge-tiles-20260805T101500Z.zip` — sortable and self-describing. */
export function buildArchiveFilename(generatedAt: Date): string {
    return buildTimestampedFilename("tiles", generatedAt, "zip");
}
