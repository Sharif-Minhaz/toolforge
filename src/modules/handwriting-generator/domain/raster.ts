import type { InkGrid, PageInk, Stamp, Stroke } from "../types";
import { SAMPLE_X_HEIGHT } from "./constants";

/*
 * The pen. Plain arithmetic on a grid rather than canvas calls: every copy of a
 * letter is bent differently, which a canvas transform cannot do, and the page
 * can be drawn and looked at without a browser.
 */

/** Ink does not add up where strokes cross; the darker one shows. */
function press(data: Uint8ClampedArray, index: number, value: number): void {
    if (value > data[index]) {
        data[index] = value;
    }
}

function stampLetter(target: InkGrid, stamp: Stamp, scale: number): void {
    const { sample, stretch, rotation, slant, bend, bendPhase, weight } = stamp;
    const unit = (stamp.size / SAMPLE_X_HEIGHT) * scale;
    const unitX = unit * stretch;
    const halfWidth = (sample.width * unitX) / 2;
    const centreX = stamp.x * scale + halfWidth;
    const baseline = stamp.baseline * scale;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const lean = Math.tan(slant);
    const above = sample.ascent * unit;
    const below = (sample.height - sample.ascent) * unit;
    const curve = bend * scale;
    const reachX = halfWidth + Math.abs(lean) * Math.max(above, below) + 2;
    const reachY = Math.max(above, below) + Math.abs(curve) + 2;
    const spreadX = Math.abs(cos) * reachX + Math.abs(sin) * reachY;
    const spreadY = Math.abs(cos) * reachY + Math.abs(sin) * reachX;
    // Below half size one sample per pixel would miss thin strokes altogether.
    const taps = unit < 0.75 ? 2 : 1;
    // Pressing harder widens the stroke's soft edge instead of darkening its middle.
    const gamma = 1 - weight * 0.6;
    const levels = Uint8ClampedArray.from(
        { length: 256 },
        (_, level) => 255 * (level / 255) ** gamma,
    );

    const read = (u: number, v: number): number => {
        const x0 = Math.floor(u);
        const y0 = Math.floor(v);

        if (x0 < -1 || y0 < -1 || x0 >= sample.width || y0 >= sample.height) {
            return 0;
        }

        const at = (x: number, y: number) =>
            x < 0 || y < 0 || x >= sample.width || y >= sample.height
                ? 0
                : sample.data[y * sample.width + x];
        const fx = u - x0;
        const fy = v - y0;

        return (
            (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
            (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
        );
    };

    const fromX = Math.max(0, Math.floor(centreX - spreadX));
    const toX = Math.min(target.width - 1, Math.ceil(centreX + spreadX));
    const fromY = Math.max(0, Math.floor(baseline - spreadY));
    const toY = Math.min(target.height - 1, Math.ceil(baseline + spreadY));

    for (let y = fromY; y <= toY; y += 1) {
        for (let x = fromX; x <= toX; x += 1) {
            let sum = 0;

            for (let tap = 0; tap < taps * taps; tap += 1) {
                const dx = x + ((tap % taps) + 0.5) / taps - centreX;
                const dy = y + (Math.floor(tap / taps) + 0.5) / taps - baseline;
                const localY = dy * cos - dx * sin;
                const localX = dx * cos + dy * sin + localY * lean;
                const across = (localX + halfWidth) / (halfWidth * 2);
                const bent = localY - curve * Math.sin(across * Math.PI + bendPhase);

                sum += read((localX + halfWidth) / unitX - 0.5, bent / unit + sample.ascent - 0.5);
            }

            if (sum > 0) {
                press(target.data, y * target.width + x, levels[Math.round(sum / (taps * taps))]);
            }
        }
    }
}

function drawStroke(target: InkGrid, stroke: Stroke, scale: number): void {
    const radius = Math.max(0.45, (stroke.width * scale) / 2);
    const level = 255 * stroke.strength;

    for (let index = 1; index < stroke.points.length; index += 1) {
        const ax = stroke.points[index - 1].x * scale;
        const ay = stroke.points[index - 1].y * scale;
        const bx = stroke.points[index].x * scale;
        const by = stroke.points[index].y * scale;
        const lengthSquared = (bx - ax) ** 2 + (by - ay) ** 2;
        const reach = radius + 1;
        const fromX = Math.max(0, Math.floor(Math.min(ax, bx) - reach));
        const toX = Math.min(target.width - 1, Math.ceil(Math.max(ax, bx) + reach));
        const fromY = Math.max(0, Math.floor(Math.min(ay, by) - reach));
        const toY = Math.min(target.height - 1, Math.ceil(Math.max(ay, by) + reach));

        for (let y = fromY; y <= toY; y += 1) {
            for (let x = fromX; x <= toX; x += 1) {
                const px = x + 0.5 - ax;
                const py = y + 0.5 - ay;
                const along =
                    lengthSquared === 0
                        ? 0
                        : Math.min(
                              1,
                              Math.max(0, (px * (bx - ax) + py * (by - ay)) / lengthSquared),
                          );
                const distance = Math.hypot(px - along * (bx - ax), py - along * (by - ay));
                const cover = Math.min(1, radius + 0.5 - distance);

                if (cover > 0) {
                    press(target.data, y * target.width + x, cover * level);
                }
            }
        }
    }
}

/** The ink of one page, on nothing. `scale` is pixels per page unit. */
export function inkPage(
    page: PageInk,
    size: { readonly width: number; readonly height: number },
    scale: number,
): InkGrid {
    const width = Math.round(size.width * scale);
    const height = Math.round(size.height * scale);
    const target = { width, height, data: new Uint8ClampedArray(width * height) };

    for (const stroke of page.strokes) {
        drawStroke(target, stroke, scale);
    }

    for (const stamp of page.stamps) {
        stampLetter(target, stamp, scale);
    }

    return target;
}
