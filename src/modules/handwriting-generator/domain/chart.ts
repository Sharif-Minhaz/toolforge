import { toBanglaDigits } from "@/modules/tools/domain/bangla-digits";
import type { SeededRandom } from "@/modules/tools/domain/seeded-random";
import type { ChartBlock, Point, Stroke } from "../types";
import { readNumber } from "./document";
import { arcPoints, drawLine, drift, hatch, wander } from "./sketch";
import { lineWidth, type Writer } from "./writer";

export type ChartFrame = {
    readonly left: number;
    readonly width: number;
    /** The rule the chart starts under, and the distance between rules. */
    readonly top: number;
    readonly pitch: number;
    readonly size: number;
};

type ChartPen = {
    readonly random: SeededRandom;
    readonly writer: Writer;
    readonly strokes: Stroke[];
};

/** Lines of the page a chart takes up, its title included. */
export function chartLines(block: ChartBlock): number {
    const title = block.title === "" ? 0 : 1;

    return isRound(block)
        ? title + Math.max(7, Math.ceil(block.points.length * 0.85) + 1)
        : title + 9;
}

function isRound({ chart }: ChartBlock): boolean {
    return chart === "pie" || chart === "doughnut";
}

/** How each slice or bar is shaded. Told apart by direction and closeness, not by colour. */
const SHADINGS = [
    { angle: Math.PI / 4, spacing: 9 },
    { angle: -Math.PI / 4, spacing: 9 },
    { angle: 0, spacing: 13 },
    { angle: Math.PI / 2, spacing: 13 },
    { angle: Math.PI / 4, spacing: 18, crossed: true },
    { angle: -Math.PI / 4, spacing: 20 },
    { angle: 0, spacing: 7 },
    { angle: Math.PI / 2, spacing: 20 },
] as const;

function shade(pen: ChartPen, outline: readonly Point[], index: number, width: number): void {
    const shading = SHADINGS[index % SHADINGS.length];
    const thin = width * 0.6;

    pen.strokes.push(...hatch(pen.random, outline, { ...shading, width: thin }));

    if ("crossed" in shading) {
        pen.strokes.push(
            ...hatch(pen.random, outline, {
                angle: shading.angle + Math.PI / 2,
                spacing: shading.spacing,
                width: thin,
            }),
        );
    }
}

/**
 * A few even steps that cover the values. A bar's length is its value, so its
 * axis starts at zero; a scatter of heights would be squeezed into one corner.
 */
export function axisTicks(values: readonly number[], fromZero = true): number[] {
    const low = Math.min(...(fromZero ? [0] : []), ...values);
    const high = Math.max(...(fromZero ? [0] : []), ...values);
    // One value, or several the same, still needs an axis with two ends.
    const span = high - low || Math.abs(high) || 1;
    const rough = span / 4;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step =
        ([1, 2, 2.5, 5, 10].find((multiple) => multiple * power >= rough * 0.999) ?? 10) * power;
    const first = Math.floor(low / step + 1e-9);
    const last = Math.max(first + 1, Math.ceil((low + span) / step - 1e-9));

    return Array.from({ length: last - first + 1 }, (_, index) =>
        Number(((first + index) * step).toPrecision(10)),
    );
}

export function writeNumber(value: number, bangla: boolean): string {
    const text = String(Number(value.toFixed(Math.abs(value) >= 100 ? 0 : 2)));

    return bangla ? toBanglaDigits(text) : text;
}

/** Words of a label, shrunk until they fit `room`. */
function fitLabel(writer: Writer, text: string, size: number, room: number) {
    const compose = (at: number) => {
        const words = text.split(/\s+/u).map((word) => writer.word(word, at));

        return { words, width: lineWidth(words) };
    };
    const label = compose(size);

    return label.width <= room ? label : compose(Math.max(size * 0.6, (size * room) / label.width));
}

export function drawChart(block: ChartBlock, frame: ChartFrame, pen: ChartPen): void {
    const { writer } = pen;
    const { left, width, pitch, size } = frame;
    let top = frame.top;

    if (block.title !== "") {
        const title = fitLabel(writer, block.title, size * 1.1, width);

        writer.line(title.words, left + (width - title.width) / 2, top + pitch);
        top += pitch;
    }

    if (isRound(block)) {
        drawRound(block, { ...frame, top }, pen);
    } else {
        drawAxes(block, { ...frame, top }, pen);
    }
}

function drawRound(block: ChartBlock, frame: ChartFrame, pen: ChartPen): void {
    const { random, writer, strokes } = pen;
    const { pitch, size, width } = frame;
    const line = writer.pen(size);
    const rows = chartLines({ ...block, title: "" });
    const radius = Math.min(pitch * 3, width * 0.26);
    const centre = { x: frame.left + radius * 1.25, y: frame.top + (rows * pitch) / 2 + 4 };
    const inner = block.chart === "doughnut" ? radius * 0.48 : 0;
    const total = block.points.reduce((sum, point) => sum + point.value, 0);
    const breathe = drift(random, radius * 0.025);
    // Twelve o'clock. The outline starts and ends there, where the two halves of a
    // hand-drawn circle never quite meet.
    const start = -Math.PI / 2;
    const outer = (angle: number) => radius + breathe((angle - start) * radius);
    const hole = (angle: number) => inner + breathe((angle - start) * inner + 900) * 0.6;

    strokes.push({
        points: arcPoints(centre, outer, start, start + Math.PI * 2 + 0.05),
        width: line,
        strength: 1,
    });

    if (inner > 0) {
        strokes.push({
            points: arcPoints(centre, hole, start, start + Math.PI * 2 + 0.07),
            width: line,
            strength: 1,
        });
    }

    let angle = start;

    for (const [index, point] of block.points.entries()) {
        const next = angle + (point.value / total) * Math.PI * 2;

        if (point.value > 0) {
            const rim = arcPoints(centre, outer, angle, next);
            const core = inner > 0 ? arcPoints(centre, hole, angle, next).toReversed() : [centre];

            if (point.value < total) {
                strokes.push(
                    drawLine(random, core[core.length - 1], rim[0], { width: line, wobble: 1.2 }),
                );
            }

            shade(pen, [...rim, ...core], index, line);
        }

        angle = next;
    }

    const legend = centre.x + radius * 1.45;
    const rowHeight = Math.min(pitch, ((rows - 0.5) * pitch) / block.points.length);
    const first = centre.y - (rowHeight * block.points.length) / 2;

    for (const [index, point] of block.points.entries()) {
        const baseline = first + rowHeight * (index + 0.72);
        const box = size * 1.5;
        const corner = { x: legend, y: baseline - box * 0.9 };
        const corners = [
            corner,
            { x: corner.x + box, y: corner.y },
            { x: corner.x + box, y: corner.y + box },
            { x: corner.x, y: corner.y + box },
        ].map(({ x, y }) => ({ x: x + wander(random), y: y + wander(random) }));

        for (const [side, from] of corners.entries()) {
            strokes.push(
                drawLine(random, from, corners[(side + 1) % 4], { width: line * 0.8, wobble: 0.8 }),
            );
        }

        shade(pen, corners, index, line);

        const share = writeNumber(
            Math.round((point.value / total) * 1000) / 10,
            block.banglaDigits,
        );
        const text = `${point.label} ${share}%`;
        const at = legend + box + size * 0.8;
        const label = fitLabel(writer, text, size * 0.9, frame.left + width - at);

        writer.line(label.words, at, baseline);
    }
}

function drawAxes(block: ChartBlock, frame: ChartFrame, pen: ChartPen): void {
    const { random, writer, strokes } = pen;
    const { pitch, size } = frame;
    const line = writer.pen(size);
    const small = size * 0.8;
    const scatter = block.chart === "scatter";
    const ticks = axisTicks(
        block.points.map((point) => point.value),
        !scatter,
    );
    const low = ticks[0];
    const high = ticks[ticks.length - 1];
    const tickLabels = ticks.map((tick) =>
        fitLabel(writer, writeNumber(tick, block.banglaDigits), small, frame.width * 0.2),
    );
    const gutter = Math.max(...tickLabels.map((label) => label.width)) + size * 0.9;
    const left = frame.left + gutter;
    const right = frame.left + frame.width - size;
    const top = frame.top + pitch * 1.1;
    const bottom = frame.top + pitch * 7.3;
    const yOf = (value: number) => bottom - ((value - low) / (high - low)) * (bottom - top);
    const floor = scatter ? bottom : yOf(0);
    const axis = { width: line, wobble: 1.6 };

    strokes.push(
        drawLine(random, { x: left, y: top - pitch * 0.4 }, { x: left, y: bottom }, axis),
        drawLine(random, { x: left, y: floor }, { x: right, y: floor }, axis),
    );

    for (const [index, tick] of ticks.entries()) {
        const y = yOf(tick);

        strokes.push(
            drawLine(
                random,
                { x: left - size * 0.35, y },
                { x: left + size * 0.2, y },
                {
                    width: line * 0.8,
                    wobble: 0.4,
                },
            ),
        );
        writer.line(
            tickLabels[index].words,
            left - size * 0.55 - tickLabels[index].width,
            y + small * 0.6,
        );
    }

    if (scatter) {
        drawScatter(block, { left, right, bottom, yOf, small }, pen);

        return;
    }

    const slot = (right - left) / block.points.length;
    const middle = (index: number) => left + slot * (index + 0.5);
    // With many points only every few are named; the names would run together.
    const every = Math.max(1, Math.ceil((small * 2.4) / slot));

    for (const [index, point] of block.points.entries()) {
        if (index % every === 0) {
            const label = fitLabel(writer, point.label, small, slot * every * 0.92);

            writer.line(label.words, middle(index) - label.width / 2, bottom + pitch * 0.85);
        }
    }

    if (block.chart === "bar") {
        for (const [index, point] of block.points.entries()) {
            const half = Math.min(slot * 0.32, 60);
            const base = floor;
            const tip = yOf(point.value) + wander(random);
            const corners = [
                { x: middle(index) - half, y: base },
                { x: middle(index) - half + wander(random) * 1.5, y: tip },
                { x: middle(index) + half + wander(random) * 1.5, y: tip + wander(random) },
                { x: middle(index) + half, y: base },
            ];

            for (let side = 0; side < 3; side += 1) {
                strokes.push(
                    drawLine(random, corners[side], corners[side + 1], {
                        width: line,
                        wobble: 1.2,
                    }),
                );
            }

            shade(pen, corners, index, line);

            const value = fitLabel(
                writer,
                writeNumber(point.value, block.banglaDigits),
                small,
                slot * 0.92,
            );

            writer.line(
                value.words,
                middle(index) - value.width / 2,
                // Over the axis for a loss: under the bar is where its name goes.
                Math.min(tip, base) - small * 0.5,
            );
        }

        return;
    }

    const spots = block.points.map((point, index) => ({ x: middle(index), y: yOf(point.value) }));

    for (let index = 1; index < spots.length; index += 1) {
        strokes.push(
            drawLine(random, spots[index - 1], spots[index], { width: line * 1.1, wobble: 1.4 }),
        );
    }

    for (const spot of spots) {
        strokes.push(dot(random, spot, line));
    }

    if (block.chart === "area" && spots.length > 1) {
        const base = floor;

        for (const spot of [spots[0], spots[spots.length - 1]]) {
            strokes.push(drawLine(random, spot, { x: spot.x, y: base }, axis));
        }

        shade(
            pen,
            [...spots, { x: spots[spots.length - 1].x, y: base }, { x: spots[0].x, y: base }],
            0,
            line,
        );
    }
}

/** A blob: the pen pressed down and turned once. */
function dot(random: SeededRandom, { x, y }: Point, line: number): Stroke {
    return {
        points: [
            { x: x + wander(random) * 0.6, y: y + wander(random) * 0.6 },
            { x: x + wander(random) * 1.2, y: y + wander(random) * 1.2 },
        ],
        width: line * 2.6,
        strength: 1,
    };
}

function drawScatter(
    block: ChartBlock,
    area: {
        readonly left: number;
        readonly right: number;
        readonly bottom: number;
        readonly yOf: (value: number) => number;
        readonly small: number;
    },
    { random, writer, strokes }: ChartPen,
): void {
    const xs = block.points.map((point) => readNumber(point.label) ?? 0);
    const ticks = axisTicks(xs, false);
    const low = ticks[0];
    const high = ticks[ticks.length - 1];
    const xOf = (value: number) =>
        area.left + ((value - low) / (high - low)) * (area.right - area.left - area.small * 2);
    const line = writer.pen(area.small);

    for (const tick of ticks) {
        const label = fitLabel(writer, writeNumber(tick, block.banglaDigits), area.small, 120);
        const x = xOf(tick);

        strokes.push(
            drawLine(
                random,
                { x, y: area.bottom - 4 },
                { x, y: area.bottom + 5 },
                {
                    width: line,
                    wobble: 0.4,
                },
            ),
        );
        writer.line(label.words, x - label.width / 2, area.bottom + area.small * 2.4);
    }

    for (const [index, point] of block.points.entries()) {
        const x = xOf(xs[index]);
        const y = area.yOf(point.value);
        const arm = area.small * 0.35;

        // Crosses: a dot drawn by hand is easily taken for a full stop.
        strokes.push(
            drawLine(
                random,
                { x: x - arm, y: y - arm },
                { x: x + arm, y: y + arm },
                {
                    width: line * 1.2,
                    wobble: 0.6,
                },
            ),
            drawLine(
                random,
                { x: x + arm, y: y - arm },
                { x: x - arm, y: y + arm },
                {
                    width: line * 1.2,
                    wobble: 0.6,
                },
            ),
        );
    }
}
