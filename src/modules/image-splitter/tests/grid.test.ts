import { describe, expect, test } from "bun:test";

import { GRID_PRESETS, MAX_AXIS, DEFAULT_OPTIONS } from "@/modules/image-splitter/domain/constants";
import { buildArchiveFilename, buildTileFilename } from "@/modules/image-splitter/domain/filenames";
import {
    boundaries,
    clampAxis,
    clampToSize,
    matchPreset,
    planGrid,
} from "@/modules/image-splitter/domain/grid";
import { clampQuality, qualityApplies } from "@/modules/image-splitter/domain/options";
import { extractTile } from "@/modules/image-splitter/domain/tile";
import { SPLIT_FORMATS, type PixelGrid } from "@/modules/image-splitter/types";
import { splitSearchParamsSchema } from "@/modules/image-splitter/validation/split-options";
import { RASTER_FORMAT_EXTENSIONS } from "@/modules/tools/domain/image-codec";

/** Every pixel carries its own coordinates, so a mis-copied byte names where it came from. */
function labelled(width: number, height: number): PixelGrid {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            data.set([x % 256, y % 256, (x * 7 + y * 13) % 256, 255], (y * width + x) * 4);
        }
    }

    return { width, height, data };
}

describe("boundaries", () => {
    test("starts at 0, ends at the length, and has one more cut than parts", () => {
        expect(boundaries(100, 4)).toEqual([0, 25, 50, 75, 100]);
        expect(boundaries(10, 1)).toEqual([0, 10]);
    });

    test("spreads the remainder instead of piling it on the last tile", () => {
        const cuts = boundaries(10, 3);
        const sizes = cuts.slice(1).map((cut, index) => cut - cuts[index]);

        expect(cuts[cuts.length - 1]).toBe(10);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
        expect(sizes.reduce((total, size) => total + size, 0)).toBe(10);
    });

    test("tile sizes never differ by more than one pixel, for any length and count", () => {
        for (let length = 1; length <= 60; length += 1) {
            for (let parts = 1; parts <= Math.min(10, length); parts += 1) {
                const cuts = boundaries(length, parts);
                const sizes = cuts.slice(1).map((cut, index) => cut - cuts[index]);

                expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
                expect(Math.min(...sizes)).toBeGreaterThanOrEqual(1);
                expect(sizes.reduce((total, size) => total + size, 0)).toBe(length);
            }
        }
    });
});

describe("clamps", () => {
    test("an axis stays within the tool's range and is whole", () => {
        expect(clampAxis(0)).toBe(1);
        expect(clampAxis(99)).toBe(MAX_AXIS);
        expect(clampAxis(2.6)).toBe(3);
    });

    test("never more tiles along an edge than it has pixels", () => {
        expect(clampToSize(8, 3)).toBe(3);
        expect(clampToSize(4, 1)).toBe(1);
        expect(clampToSize(4, 0)).toBe(1);
    });
});

describe("planGrid", () => {
    test("numbers the tiles row by row from the top left", () => {
        const tiles = planGrid({ width: 90, height: 60 }, 3, 2);

        expect(tiles.map((tile) => [tile.index, tile.row, tile.column])).toEqual([
            [1, 1, 1],
            [2, 1, 2],
            [3, 1, 3],
            [4, 2, 1],
            [5, 2, 2],
            [6, 2, 3],
        ]);
    });

    test("the tiles cover every pixel exactly once", () => {
        for (const [width, height, columns, rows] of [
            [100, 70, 3, 3],
            [97, 53, 4, 4],
            [10, 10, 10, 10],
            [1000, 1, 5, 1],
            [7, 11, 3, 2],
        ] as const) {
            const tiles = planGrid({ width, height }, columns, rows);
            const covered = new Uint8Array(width * height);

            for (const tile of tiles) {
                for (let y = tile.y; y < tile.y + tile.height; y += 1) {
                    for (let x = tile.x; x < tile.x + tile.width; x += 1) {
                        covered[y * width + x] += 1;
                    }
                }
            }

            expect(covered.every((count) => count === 1)).toBe(true);
        }
    });

    test("a grid asking for more tiles than pixels is cut down to what fits", () => {
        const tiles = planGrid({ width: 3, height: 2 }, 10, 10);

        expect(tiles).toHaveLength(6);
        expect(tiles.every((tile) => tile.width === 1 && tile.height === 1)).toBe(true);
    });

    test("1 × 1 is the whole picture", () => {
        expect(planGrid({ width: 40, height: 30 }, 1, 1)).toEqual([
            { index: 1, row: 1, column: 1, x: 0, y: 0, width: 40, height: 30 },
        ]);
    });
});

describe("extractTile", () => {
    test("copies the exact bytes the tile selects, pixel for pixel", () => {
        const source = labelled(23, 17);
        const tile = { index: 5, row: 2, column: 2, x: 8, y: 6, width: 7, height: 5 };
        const out = extractTile(source, tile);

        expect([out.width, out.height]).toEqual([7, 5]);

        for (let y = 0; y < 5; y += 1) {
            for (let x = 0; x < 7; x += 1) {
                const from = ((tile.y + y) * source.width + tile.x + x) * 4;
                const to = (y * 7 + x) * 4;

                expect([...out.data.slice(to, to + 4)]).toEqual([
                    ...source.data.slice(from, from + 4),
                ]);
            }
        }
    });

    test("putting every tile back gives the picture byte for byte", () => {
        for (const [width, height, columns, rows] of [
            [100, 70, 3, 3],
            [97, 53, 4, 4],
            [9, 9, 2, 2],
        ] as const) {
            const source = labelled(width, height);
            const rebuilt = new Uint8ClampedArray(source.data.length);

            for (const tile of planGrid(source, columns, rows)) {
                const piece = extractTile(source, tile);

                for (let row = 0; row < piece.height; row += 1) {
                    rebuilt.set(
                        piece.data.subarray(row * piece.width * 4, (row + 1) * piece.width * 4),
                        ((tile.y + row) * width + tile.x) * 4,
                    );
                }
            }

            expect([...rebuilt]).toEqual([...source.data]);
        }
    });

    test("never writes to the source", () => {
        const source = labelled(10, 10);
        const before = [...source.data];

        extractTile(source, { index: 1, row: 1, column: 1, x: 2, y: 2, width: 4, height: 4 });

        expect([...source.data]).toEqual(before);
    });
});

describe("presets", () => {
    test("every preset is a grid the tool can offer", () => {
        for (const preset of GRID_PRESETS) {
            expect(clampAxis(preset.columns)).toBe(preset.columns);
            expect(clampAxis(preset.rows)).toBe(preset.rows);
        }
    });

    test("finds the preset a grid matches, and -1 for a custom one", () => {
        expect(matchPreset(3, 1)).toBe(0);
        expect(matchPreset(4, 4)).toBe(4);
        expect(matchPreset(5, 2)).toBe(-1);
    });

    test("the default is a preset", () => {
        expect(matchPreset(DEFAULT_OPTIONS.columns, DEFAULT_OPTIONS.rows)).toBeGreaterThanOrEqual(
            0,
        );
    });
});

describe("filenames", () => {
    test("names the cell, in the reader's own stem", () => {
        expect(buildTileFilename("holiday.jpg", { row: 2, column: 3 }, "png")).toBe(
            "holiday-r2c3.png",
        );
    });

    test("uses each format's extension", () => {
        for (const format of SPLIT_FORMATS) {
            expect(buildTileFilename("x.bin", { row: 1, column: 1 }, format)).toBe(
                `x-r1c1.${RASTER_FORMAT_EXTENSIONS[format]}`,
            );
        }
    });

    test("stamps the archive with the instant", () => {
        expect(buildArchiveFilename(new Date("2026-08-05T10:15:00.000Z"))).toBe(
            "toolforge-tiles-20260805T101500Z.zip",
        );
    });
});

describe("options", () => {
    test("quality is dead for PNG only", () => {
        expect(qualityApplies("png")).toBe(false);
        expect(qualityApplies("jpeg")).toBe(true);
        expect(qualityApplies("webp")).toBe(true);
        expect(clampQuality(1)).toBe(10);
        expect(clampQuality(500)).toBe(100);
    });

    test("search params degrade one field at a time", () => {
        expect(splitSearchParamsSchema.parse({ columns: "3", rows: "99", format: "jpeg" })).toEqual(
            {
                columns: 3,
                rows: undefined,
                format: "jpeg",
                quality: undefined,
            },
        );
        expect(splitSearchParamsSchema.parse({})).toEqual({});
    });
});
