import { toFilenameStem } from "@/modules/tools/domain/filenames";

/** `report-protected.pdf` — the reader's own name, plus what was done to it. */
export function buildOutputFilename(originalName: string): string {
    return `${toFilenameStem(originalName)}-protected.pdf`;
}
