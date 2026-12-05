import type { PixelSize } from "@/modules/tools/types";
import { GRID_PRESETS, MAX_AXIS, MIN_AXIS } from "./constants";
import type { Tile } from "../types";

/** Holds a row or column count inside what the tool offers, as a whole number. */
export function clampAxis(value: number): number {
    return Math.min(MAX_AXIS, Math.max(MIN_AXIS, Math.round(value)));
}

/**
 * A count the picture can actually be cut into: never more tiles along an edge
 * than there are pixels on it, because a tile has to be at least one pixel wide.
 */
export function clampToSize(value: number, edge: number): number {
    return Math.min(clampAxis(value), Math.max(MIN_AXIS, edge));
}

/**
 * Where the cuts fall along one edge: `parts + 1` positions from 0 to `length`.
 *
 * Rounded from the exact fraction rather than using `floor(length / parts)` with
 * the remainder dumped on the last tile, so tile sizes differ by at most one
 * pixel and the extra pixels are spread rather than piled up. They still add up
 * to the whole edge — nothing is dropped and nothing overlaps.
 */
export function boundaries(length: number, parts: number): number[] {
    return Array.from({ length: parts + 1 }, (_, index) => Math.round((index * length) / parts));
}

/**
 * Every tile of a `columns × rows` grid over a picture, row by row from the top
 * left. The tiles partition the picture exactly: together they cover every pixel
 * once.
 */
export function planGrid(size: PixelSize, columns: number, rows: number): Tile[] {
    const across = boundaries(size.width, clampToSize(columns, size.width));
    const down = boundaries(size.height, clampToSize(rows, size.height));
    const tiles: Tile[] = [];

    for (let row = 0; row < down.length - 1; row += 1) {
        for (let column = 0; column < across.length - 1; column += 1) {
            tiles.push({
                index: tiles.length + 1,
                row: row + 1,
                column: column + 1,
                x: across[column],
                y: down[row],
                width: across[column + 1] - across[column],
                height: down[row + 1] - down[row],
            });
        }
    }

    return tiles;
}

/** Which named preset, if any, is the current grid. */
export function matchPreset(columns: number, rows: number): number {
    return GRID_PRESETS.findIndex((preset) => preset.columns === columns && preset.rows === rows);
}
