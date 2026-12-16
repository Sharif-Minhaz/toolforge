import { tidyExtractedText, decodePlainText } from "@/modules/tools/domain/document-text";
import { fileExtensionOf } from "@/modules/tools/domain/file-signature";
import type { ReaderFileFailureReason } from "../types";
import { MAX_FILE_BYTES, TEXT_FILE_EXTENSIONS } from "./constants";

export type OpenFileResult =
    | { readonly ok: true; readonly text: string }
    | { readonly ok: false; readonly reason: ReaderFileFailureReason };

type FileFacts = { readonly name: string; readonly size: number };

/** Whether a file is worth reading at all, from its name and size. */
export function checkTextFile(file: FileFacts): ReaderFileFailureReason | null {
    if (file.size === 0) {
        return "empty_file";
    }

    if (!(TEXT_FILE_EXTENSIONS as readonly string[]).includes(fileExtensionOf(file.name))) {
        return "unsupported_type";
    }

    return file.size > MAX_FILE_BYTES ? "too_large" : null;
}

export async function openTextFile(name: string, bytes: Uint8Array): Promise<OpenFileResult> {
    const decoded = decodePlainText(bytes);
    const isMarkdown = fileExtensionOf(name).startsWith("m");
    // Loaded on demand: most readers paste, and never need the Markdown reader.
    const text = tidyExtractedText(
        isMarkdown ? (await import("./plain-text")).markdownToText(decoded) : decoded,
    );

    return text === "" ? { ok: false, reason: "no_words" } : { ok: true, text };
}
