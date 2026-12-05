import { buildTimestampedFilename } from "@/modules/tools/domain/filenames";
import type { DownloadFile } from "@/modules/tools/types";
import type { MorseExportRequest } from "../types";

const MIME_TYPE = "text/plain;charset=utf-8";

/** `toolforge-morse-20261205T101500Z.txt` — says which side of the code is inside. */
export function buildMorseExportFilename(
    request: Pick<MorseExportRequest, "direction" | "generatedAt">,
): string {
    const label = request.direction === "to-morse" ? "morse" : "morse-decoded";

    return buildTimestampedFilename(label, request.generatedAt, "txt");
}

function withTrailingNewline(content: string): string {
    if (content.length === 0 || content.endsWith("\n")) {
        return content;
    }

    return `${content}\n`;
}

export function createMorseExportFile(request: MorseExportRequest): DownloadFile {
    return {
        filename: buildMorseExportFilename(request),
        mimeType: MIME_TYPE,
        content: withTrailingNewline(request.content),
    };
}
