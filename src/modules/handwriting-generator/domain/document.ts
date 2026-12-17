import { westernDigit } from "@/modules/tools/domain/bangla-digits";
import {
    CHART_KINDS,
    type ChartBlock,
    type ChartKind,
    type ChartPoint,
    type DocumentBlock,
    type DocumentProblem,
    type DocumentProblemReason,
    type TableBlock,
} from "../types";
import { isBangla } from "./units";
import {
    MAX_BARS,
    MAX_CHART_LABEL,
    MAX_PLOT_POINTS,
    MAX_SLICES,
    MAX_TABLE_COLUMNS,
} from "./constants";

/*
 * The text box holds plain text with two borrowed pieces of Markdown: a table
 * of `|` rows, and a fenced block named after a chart. Anything else that looks
 * like Markdown, bar `#` and `- `, is written exactly as typed.
 */

const FENCE = /^\s*```\s*(\p{L}+)?\s*(.*?)\s*$/u;

const TABLE_ROW = /^\s*\|.*$/;

const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

export function maxPoints(kind: ChartKind): number {
    switch (kind) {
        case "pie":
        case "doughnut":
            return MAX_SLICES;
        case "bar":
            return MAX_BARS;
        default:
            return MAX_PLOT_POINTS;
    }
}

function isChartKind(name: string): name is ChartKind {
    return (CHART_KINDS as readonly string[]).includes(name);
}

/** A number in either set of digits, with grouping commas and a trailing % allowed. */
export function readNumber(text: string): number | null {
    const western = [...text.trim()].map((char) => westernDigit(char) ?? char).join("");
    const plain = western
        .replace(/,(?=\d)/g, "")
        .replace(/\s*%$/, "")
        .replace("−", "-");

    return /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(plain) ? Number(plain) : null;
}

type ChartRead =
    | { readonly ok: true; readonly block: ChartBlock }
    | { readonly ok: false; readonly reason: DocumentProblemReason; readonly line: number };

function readChart(
    chart: ChartKind,
    title: string,
    rows: readonly string[],
    firstLine: number,
): ChartRead {
    const points: ChartPoint[] = [];

    for (const [index, row] of rows.entries()) {
        const line = firstLine + index;

        if (row.trim() === "") {
            continue;
        }

        // The last colon, so a label such as "10:30" keeps its own.
        const split = row.lastIndexOf(":");

        if (split <= 0) {
            return { ok: false, reason: "chart_bad_row", line };
        }

        const label = row.slice(0, split).trim().slice(0, MAX_CHART_LABEL);
        const raw = row.slice(split + 1);
        const value = readNumber(raw);

        if (value === null || (chart === "scatter" && readNumber(label) === null)) {
            return { ok: false, reason: "chart_bad_number", line };
        }

        if (value < 0 && (chart === "pie" || chart === "doughnut")) {
            return { ok: false, reason: "chart_negative", line };
        }

        points.push({ label, value });

        if (points.length > maxPoints(chart)) {
            return { ok: false, reason: "chart_too_many", line };
        }
    }

    if (points.length === 0) {
        return { ok: false, reason: "chart_empty", line: firstLine - 1 };
    }

    if ((chart === "pie" || chart === "doughnut") && points.every((point) => point.value === 0)) {
        return { ok: false, reason: "chart_nothing_to_share", line: firstLine - 1 };
    }

    // The words decide too: an axis in 0–9 looks wrong under Bangla names, whichever
    // digits the values were typed in.
    const banglaDigits = isBangla([title, ...rows].join(" "));

    return { ok: true, block: { kind: "chart", chart, title, points, banglaDigits } };
}

function readTable(rows: readonly string[]): TableBlock {
    const ruled = rows.length > 1 && TABLE_RULE.test(rows[1]);
    const cells = rows
        .filter((row, index) => !(index === 1 && ruled))
        .map((row) =>
            row
                .trim()
                .replace(/^\||\|$/g, "")
                .split("|")
                .map((cell) => cell.trim()),
        );
    const columns = Math.max(...cells.map((row) => row.length));

    return {
        kind: "table",
        hasHeader: ruled,
        rows: cells.map((row) => [...row, ...Array<string>(columns - row.length).fill("")]),
    };
}

export type ParsedDocument = {
    readonly blocks: readonly DocumentBlock[];
    /** Where a chart or a table could not be read. It is left out of `blocks`. */
    readonly problems: readonly DocumentProblem[];
};

export function parseDocument(text: string): ParsedDocument {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    const blocks: DocumentBlock[] = [];
    const problems: DocumentProblem[] = [];
    let at = 0;

    while (at < lines.length) {
        const line = lines[at];
        const fence = FENCE.exec(line);
        const kind = fence?.[1]?.toLowerCase();

        if (fence !== null && kind !== undefined && isChartKind(kind)) {
            const end = lines.findIndex((row, index) => index > at && /^\s*```\s*$/.test(row));

            if (end === -1) {
                problems.push({ reason: "chart_unclosed", line: at + 1 });
                break;
            }

            const read = readChart(kind, fence[2], lines.slice(at + 1, end), at + 2);

            if (read.ok) {
                blocks.push(read.block);
            } else {
                problems.push({ reason: read.reason, line: read.line });
            }

            at = end + 1;
            continue;
        }

        if (TABLE_ROW.test(line)) {
            let end = at;

            while (end < lines.length && TABLE_ROW.test(lines[end])) {
                end += 1;
            }

            const table = readTable(lines.slice(at, end));

            if (table.rows[0].length > MAX_TABLE_COLUMNS) {
                problems.push({ reason: "table_too_wide", line: at + 1 });
            } else {
                blocks.push(table);
            }

            at = end;
            continue;
        }

        const heading = /^\s*#{1,6}\s+(.+)$/.exec(line);
        const bullet = /^\s*[-*•]\s+(.+)$/.exec(line);

        if (line.trim() === "") {
            blocks.push({ kind: "blank" });
        } else if (heading !== null) {
            blocks.push({ kind: "heading", text: heading[1] });
        } else if (bullet !== null) {
            blocks.push({ kind: "bullet", text: bullet[1] });
        } else {
            blocks.push({ kind: "text", text: line });
        }

        at += 1;
    }

    while (blocks.at(-1)?.kind === "blank") {
        blocks.pop();
    }

    return { blocks, problems };
}

/**
 * Puts a ready-made table or chart on lines of its own after the line the caret
 * is on, so inserting one never lands in the middle of a sentence or inside
 * another block. Returns where the caret should go next.
 */
export function insertBlock(
    text: string,
    caret: number,
    block: string,
): { readonly text: string; readonly caret: number } {
    const lines = text.split("\n");
    let at = text.slice(0, caret).split("\n").length - 1;

    for (let line = 0; line <= at; line += 1) {
        const name = FENCE.exec(lines[line])?.[1]?.toLowerCase();

        if (name === undefined || !isChartKind(name)) {
            continue;
        }

        const end = lines.findIndex((row, index) => index > line && /^\s*```\s*$/.test(row));

        if (end >= at) {
            at = end;
            break;
        }
    }

    while (TABLE_ROW.test(lines[at]) && at + 1 < lines.length && TABLE_ROW.test(lines[at + 1])) {
        at += 1;
    }

    const before = lines
        .slice(0, at + 1)
        .join("\n")
        .trimEnd();
    const after = lines
        .slice(at + 1)
        .join("\n")
        .replace(/^\n+/, "");
    const head = `${before === "" ? "" : `${before}\n\n`}${block}\n`;

    return { text: after === "" ? head : `${head}\n${after}`, caret: head.length };
}
