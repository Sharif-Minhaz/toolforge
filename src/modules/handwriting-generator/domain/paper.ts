import { createSeededRandom } from "@/modules/tools/domain/seeded-random";
import type { InkGrid, PageGeometry, Paper, Rgb } from "../types";

/** Distance between the points the sheet's shape is worked out at, in pixels. */
const CELL = 16;

/* The sheet, its printed lines and the scanner behind it: pixels, not theme colours. */
const SHEET: Rgb = [252, 251, 246];
const RULE: Rgb = [168, 194, 222];
const MARGIN_RULE: Rgb = [226, 150, 150];
const SCANNER: Rgb = [146, 146, 150];

type PaperInput = {
    readonly ink: InkGrid;
    readonly colour: Rgb;
    readonly paper: Paper;
    readonly geometry: PageGeometry;
    /** Pixels per page unit. */
    readonly scale: number;
    /** 0 for a flat, clean page; 1 for a badly creased one. */
    readonly strength: number;
    readonly seed: string;
};

type Wave = {
    readonly kx: number;
    readonly ky: number;
    readonly phase: number;
    readonly size: number;
};

/** A fixed speckle in `[-1, 1)`, cheap enough to ask for at every pixel. */
function grain(x: number, y: number, salt: number): number {
    let hash = Math.imul(x, 374_761_393) ^ Math.imul(y, 668_265_263) ^ salt;

    hash = Math.imul(hash ^ (hash >>> 13), 1_274_126_177);

    return ((hash ^ (hash >>> 16)) >>> 0) / 2_147_483_648 - 1;
}

/** How much of a pixel at `position` a printed line of `width` covers. */
function ruled(position: number, spacing: number, offset: number, width: number): number {
    const from = Math.abs((((((position - offset) / spacing) % 1) + 1.5) % 1) - 0.5) * spacing;

    return Math.min(1, Math.max(0, width / 2 + 0.5 - from));
}

/**
 * Lays the ink on paper and photographs the paper.
 *
 * The sheet is a shallow surface of a few slow waves and one fold. Its height
 * moves what is printed on it, and its slope catches the light, so the bend and
 * the shading always agree; a ripple filter over a flat page has the one
 * without the other, which is why it looks like a filter.
 */
export function layOnPaper({
    ink,
    colour,
    paper,
    geometry,
    scale,
    strength,
    seed,
}: PaperInput): Uint8ClampedArray {
    const { width, height } = ink;
    const random = createSeededRandom(`${seed}:paper`);
    const out = new Uint8ClampedArray(width * height * 4);
    const salt = Math.floor(random() * 2 ** 31);
    const turn = () => random() * Math.PI * 2;
    // Lengths in page units, so the download is the preview, only sharper.
    const wave = (length: number, size: number): Wave => {
        const angle = turn();

        return {
            kx: (Math.cos(angle) * Math.PI * 2) / length,
            ky: (Math.sin(angle) * Math.PI * 2) / length,
            phase: turn(),
            size,
        };
    };
    const waves = [
        wave(1500 + random() * 500, 9),
        wave(800 + random() * 300, 4.5),
        wave(420 + random() * 160, 1.6),
    ];
    const tilt = (random() * 2 - 1) * 0.011 * strength;
    const fold = geometry.height * (0.46 + random() * 0.08);
    const foldDepth = strength * (0.35 + random() * 0.4);
    const lightAngle = turn();
    const light = { x: Math.cos(lightAngle), y: Math.sin(lightAngle) };

    const columns = Math.ceil(width / CELL) + 2;
    const rows = Math.ceil(height / CELL) + 2;
    const shiftX = new Float32Array(columns * rows);
    const shiftY = new Float32Array(columns * rows);
    const shade = new Float32Array(columns * rows);

    if (strength > 0) {
        for (let row = 0; row < rows; row += 1) {
            for (let column = 0; column < columns; column += 1) {
                const x = (column * CELL) / scale;
                const y = (row * CELL) / scale;
                let slopeX = 0;
                let slopeY = 0;
                let dx = 0;
                let dy = 0;

                for (const { kx, ky, phase, size } of waves) {
                    const at = kx * x + ky * y + phase;

                    dx += Math.sin(at) * size * 0.6;
                    dy += Math.sin(at + 1.1) * size;
                    slopeX += Math.cos(at) * kx * size;
                    slopeY += Math.cos(at) * ky * size;
                }

                const index = row * columns + column;
                const cx = x - geometry.width / 2;
                const cy = y - geometry.height / 2;

                shiftX[index] = (dx * strength + cy * tilt) * scale;
                shiftY[index] = (dy * strength - cx * tilt) * scale;
                shade[index] = (slopeX * light.x + slopeY * light.y) * 1.5 * strength;
            }
        }
    }

    const between = (field: Float32Array, x: number, y: number): number => {
        const gx = Math.floor(x / CELL);
        const gy = Math.floor(y / CELL);
        const fx = x / CELL - gx;
        const fy = y / CELL - gy;
        const index = gy * columns + gx;

        return (
            (field[index] * (1 - fx) + field[index + 1] * fx) * (1 - fy) +
            (field[index + columns] * (1 - fx) + field[index + columns + 1] * fx) * fy
        );
    };
    const inkAt = (x: number, y: number): number =>
        x < 0 || y < 0 || x >= width || y >= height ? 0 : ink.data[y * width + x];

    const pitch = geometry.pitch * scale;
    const top = geometry.top * scale;
    const printed = Math.max(1, 1.3 * scale);
    const marginAt = (geometry.left - 22) * scale;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const sx = strength > 0 ? x + between(shiftX, x, y) : x;
            const sy = strength > 0 ? y + between(shiftY, x, y) : y;
            const at = (y * width + x) * 4;
            const speck = grain(x, y, salt);

            out[at + 3] = 255;

            const inside = Math.min(sx, sy, width - 1 - sx, height - 1 - sy);

            if (inside < 0) {
                // Past the edge of the sheet: the scanner's lid, darkest against the paper.
                const depth = 1 - 0.35 * Math.exp(inside / (5 * scale));

                for (let channel = 0; channel < 3; channel += 1) {
                    out[at + channel] = SCANNER[channel] * depth + speck * 3;
                }

                continue;
            }

            let rule = 0;
            let margin = 0;

            if (paper !== "plain") {
                const gap = paper === "grid" ? pitch / 2 : pitch;

                if (sy > top - pitch * 1.5 || paper === "grid") {
                    rule = ruled(sy, gap, top, printed);
                }

                if (paper === "grid") {
                    rule = Math.max(rule, ruled(sx, gap, marginAt, printed)) * 0.75;
                } else {
                    margin = Math.min(1, Math.max(0, printed / 2 + 0.5 - Math.abs(sx - marginAt)));
                }
            }

            const x0 = Math.floor(sx);
            const y0 = Math.floor(sy);
            const fx = sx - x0;
            const fy = sy - y0;
            const cover =
                ((inkAt(x0, y0) * (1 - fx) + inkAt(x0 + 1, y0) * fx) * (1 - fy) +
                    (inkAt(x0, y0 + 1) * (1 - fx) + inkAt(x0 + 1, y0 + 1) * fx) * fy) /
                255;
            let lit = 1;

            if (strength > 0) {
                const crease = (sy / scale - fold) / 7;
                const edge = Math.exp(-inside / (26 * scale));

                lit =
                    1 +
                    between(shade, x, y) -
                    // One side of a fold faces the light, the other turns away from it.
                    Math.sign(crease) * Math.exp(-Math.abs(crease)) * 0.07 * foldDepth -
                    Math.exp(-crease * crease * 14) * 0.1 * foldDepth -
                    edge * 0.16 * strength +
                    speck * 0.016 * strength;
            }

            // A pen skips on the paper's tooth, so full ink is never a flat colour.
            const depth = cover * (0.94 - 0.06 * grain(x >> 1, y >> 1, salt + 1));

            for (let channel = 0; channel < 3; channel += 1) {
                let value = SHEET[channel];

                value += (RULE[channel] - value) * rule * 0.8;
                value += (MARGIN_RULE[channel] - value) * margin * 0.8;
                value += (colour[channel] - value) * depth;
                out[at + channel] = value * lit;
            }
        }
    }

    return out;
}
