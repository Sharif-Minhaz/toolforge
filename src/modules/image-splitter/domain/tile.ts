import type { PixelGrid, Tile } from "../types";

/**
 * Copies one tile's rectangle out of a picture, as a straight row-wise copy.
 *
 * No interpolation, no colour conversion, no rounding: byte `n` of the tile is
 * a byte of the source, offset. That is what lets a test assert that cutting is
 * lossless — and that putting the tiles back together gives the picture — which
 * a `drawImage` with a source rectangle cannot promise, because a driver is free
 * to resample it. The only loss anywhere in the tool is the encoder's.
 *
 * Deliberately not shared with the Image Resizer's crop: lifting that one would
 * move two types used by seventeen files of an unrelated tool, to save these
 * eight lines.
 */
export function extractTile(source: PixelGrid, tile: Tile): PixelGrid {
    const rowBytes = tile.width * 4;
    const data = new Uint8ClampedArray(tile.height * rowBytes);

    for (let row = 0; row < tile.height; row += 1) {
        const from = ((tile.y + row) * source.width + tile.x) * 4;

        data.set(source.data.subarray(from, from + rowBytes), row * rowBytes);
    }

    return { width: tile.width, height: tile.height, data };
}
