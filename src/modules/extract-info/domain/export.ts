import { buildTimestampedFilename } from "@/modules/tools/domain/filenames";
import type { DownloadFile } from "@/modules/tools/types";
import { INFO_KINDS, type ExportRequest, type ExtractionSuccess, type InfoKind } from "../types";

/** The label each kind carries in the CSV's first column. Data, not copy: a file format's own words. */
const CSV_KIND: Record<InfoKind, string> = {
    email: "email",
    phone: "phone",
    number: "number",
};

/**
 * A CSV cell, quoted when it has to be. A cell that begins with `=` or `@` — or
 * a tab or carriage return — is what a spreadsheet reads as a formula; nothing
 * this tool finds can start with one (an email's first character must be a
 * letter, digit or underscore, and phones and numbers are digits), but the
 * writer refuses to rely on that and prefixes an apostrophe if one ever does.
 */
export function csvCell(value: string): string {
    const guarded = /^[=@\t\r]/.test(value) ? `'${value}` : value;

    return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

export function buildCsv(result: ExtractionSuccess): string {
    const rows = ["type,value,as_written,count"];

    for (const kind of INFO_KINDS) {
        for (const item of result[kind].items) {
            rows.push(
                [CSV_KIND[kind], item.normalized, item.written, String(item.count)]
                    .map(csvCell)
                    .join(","),
            );
        }
    }

    return `${rows.join("\n")}\n`;
}

/** One value per line, grouped under a plain heading per kind that has any. */
export function buildText(result: ExtractionSuccess): string {
    const blocks: string[] = [];

    for (const kind of INFO_KINDS) {
        const items = result[kind].items;

        if (items.length > 0) {
            blocks.push([CSV_KIND[kind], ...items.map((item) => item.normalized)].join("\n"));
        }
    }

    return blocks.length === 0 ? "" : `${blocks.join("\n\n")}\n`;
}

/** `toolforge-extracted-20261205T101500Z.csv` */
export function buildExportFilename(
    request: Pick<ExportRequest, "format" | "generatedAt">,
): string {
    return buildTimestampedFilename("extracted", request.generatedAt, request.format);
}

export function createExportFile(request: ExportRequest): DownloadFile {
    return {
        filename: buildExportFilename(request),
        mimeType: request.format === "csv" ? "text/csv;charset=utf-8" : "text/plain;charset=utf-8",
        content: request.format === "csv" ? buildCsv(request.result) : buildText(request.result),
    };
}

/** The values of one kind, one per line, for the copy button. */
export function valuesOf(result: ExtractionSuccess, kind: InfoKind): string {
    return result[kind].items.map((item) => item.normalized).join("\n");
}
