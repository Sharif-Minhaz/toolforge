import type { McpToolOutcome } from "@/modules/mcp/types";

import { humanise } from "./controls";

/**
 * What to do with a tool's answer.
 *
 * A registry outcome is a summary plus free-form JSON, because it was written
 * for a model. An editor wants something narrower: the one string a person would
 * paste, or the one file they would save. That choice is per tool and cannot be
 * derived, so it is a table — and the table is checked against every tool's real
 * output, so a renamed field fails a test instead of silently falling back to a
 * JSON dump.
 */

/** One labelled piece of an answer that has several, each copyable on its own. */
export type TextPart = { readonly label: string; readonly text: string };

export type OutputPlan =
    | {
          readonly kind: "text";
          readonly text: string;
          /**
           * Set when the answer is several things (English and Bangla, a public and a
           * private key). The page shows each under its own heading with its own Copy,
           * and `text` stays the whole answer for "copy everything".
           */
          readonly parts: readonly TextPart[];
          /** A VS Code language id, for the document the result may open in. */
          readonly language: string;
          readonly summary: string;
      }
    | {
          readonly kind: "file";
          readonly bytes: Uint8Array;
          readonly filename: string;
          readonly mime: string;
          readonly summary: string;
          /** Shown once beside the file; see the wire result. */
          readonly note?: string;
      }
    | { readonly kind: "refusal"; readonly reason: string; readonly summary: string };

type TextSpec = {
    /** Fields joined with a blank line, in order. A list field is joined by newlines. */
    readonly fields: readonly string[];
    readonly language: string;
};

type FileSpec = {
    readonly field: string;
    readonly mime: string;
    /** A literal name, or the field of the result that holds one. */
    readonly filename: string | { readonly field: string };
    readonly extension?: { readonly field: string };
    readonly encoding: "base64" | "text";
};

/** Tools whose answer is one thing worth pasting. Anything else falls back to JSON. */
export const TEXT_OUTPUTS: Readonly<Record<string, TextSpec>> = {
    toolforge_aes_crypt: { fields: ["output"], language: "plaintext" },
    toolforge_base64_convert: { fields: ["output"], language: "plaintext" },
    toolforge_bijoy_unicode_convert: { fields: ["text"], language: "plaintext" },
    toolforge_bson_convert: { fields: ["output"], language: "plaintext" },
    toolforge_curl_convert: { fields: ["output"], language: "plaintext" },
    toolforge_diff_compare: { fields: ["patch"], language: "diff" },
    toolforge_docker_compose_convert: { fields: ["output"], language: "yaml" },
    toolforge_hash_generate: { fields: ["hash"], language: "plaintext" },
    toolforge_hex_editor_dump: { fields: ["dump"], language: "plaintext" },
    toolforge_html_markdown_convert: { fields: ["output"], language: "markdown" },
    toolforge_json_format: { fields: ["output"], language: "json" },
    toolforge_jwt_sign: { fields: ["token"], language: "plaintext" },
    toolforge_lorem_generate: { fields: ["text"], language: "plaintext" },
    toolforge_morse_convert: { fields: ["text"], language: "plaintext" },
    toolforge_password_generate: { fields: ["password"], language: "plaintext" },
    toolforge_rsa_encrypt_crypt: { fields: ["output"], language: "plaintext" },
    toolforge_rsa_generate: { fields: ["publicKey", "privateKey"], language: "plaintext" },
    toolforge_secret_generate: { fields: ["secret"], language: "plaintext" },
    toolforge_slug_create: { fields: ["slug"], language: "plaintext" },
    toolforge_sort_lines: { fields: ["text"], language: "plaintext" },
    toolforge_sql_formatter_format: { fields: ["output"], language: "sql" },
    toolforge_text_case_convert: { fields: ["text"], language: "plaintext" },
    toolforge_url_convert: { fields: ["output"], language: "plaintext" },
    toolforge_uuid_generate: { fields: ["uuids"], language: "plaintext" },
    toolforge_qr_generate: { fields: ["svg"], language: "xml" },
};

/** Tools whose answer is a file. These are saved through a dialog, never inserted. */
export const FILE_OUTPUTS: Readonly<Record<string, FileSpec>> = {
    toolforge_morse_audio: {
        field: "wav",
        mime: "audio/wav",
        filename: "morse.wav",
        encoding: "base64",
    },
    toolforge_pdf_converter_convert: {
        field: "pdfBase64",
        mime: "application/pdf",
        filename: { field: "filename" },
        encoding: "base64",
    },
    toolforge_image_to_3d_build: {
        field: "base64",
        mime: "model/gltf-binary",
        filename: { field: "filename" },
        encoding: "base64",
    },
    toolforge_photo_exif_strip: {
        field: "bytes",
        mime: "image/jpeg",
        filename: "clean-photo",
        extension: { field: "format" },
        encoding: "base64",
    },
};

type Record_ = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Record_ {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOf(value: unknown): string | null {
    if (typeof value === "string") {
        return value;
    }

    if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
        return value.join("\n");
    }

    return null;
}

export function decodeBase64(text: string): Uint8Array {
    return Uint8Array.from(Buffer.from(text, "base64"));
}

export function planOutput(toolName: string, outcome: McpToolOutcome): OutputPlan {
    if (!outcome.ok) {
        return { kind: "refusal", reason: outcome.reason, summary: outcome.summary };
    }

    const data = isRecord(outcome.data) ? outcome.data : null;
    const fileSpec = FILE_OUTPUTS[toolName];

    if (fileSpec !== undefined && data !== null) {
        const raw = stringOf(data[fileSpec.field]);

        if (raw !== null) {
            return {
                kind: "file",
                bytes:
                    fileSpec.encoding === "base64"
                        ? decodeBase64(raw)
                        : new TextEncoder().encode(raw),
                filename: filenameFor(fileSpec, data),
                mime: fileSpec.mime,
                summary: outcome.summary,
            };
        }
    }

    const textSpec = TEXT_OUTPUTS[toolName];

    if (textSpec !== undefined && data !== null) {
        const parts = textSpec.fields.map((field) => stringOf(data[field]));

        if (parts.every((part): part is string => part !== null)) {
            return {
                kind: "text",
                text: parts.join("\n\n"),
                parts:
                    parts.length > 1
                        ? parts.map((text, index) => ({
                              label: humanise(textSpec.fields[index] ?? ""),
                              text,
                          }))
                        : [],
                language: textSpec.language,
                summary: outcome.summary,
            };
        }
    }

    // No dedicated field: the structured answer, readable, rather than nothing.
    return {
        kind: "text",
        text: JSON.stringify(outcome.data, null, 2),
        parts: data === null ? [] : partsOfRecord(data),
        language: "json",
        summary: outcome.summary,
    };
}

/**
 * An answer that is a record becomes one labelled piece per field, so a tool that
 * returns English *and* Bangla shows two results rather than one JSON document. A
 * record with a single field is not split: there is nothing to separate.
 */
function partsOfRecord(data: Record_): readonly TextPart[] {
    const entries = Object.entries(data).filter(
        ([, value]) => value !== null && value !== undefined,
    );

    if (entries.length < 2) {
        return [];
    }

    return entries.map(([key, value]) => ({
        label: humanise(key),
        text:
            typeof value === "string"
                ? value
                : typeof value === "number" || typeof value === "boolean"
                  ? String(value)
                  : JSON.stringify(value, null, 2),
    }));
}

function filenameFor(spec: FileSpec, data: Record_): string {
    const base =
        typeof spec.filename === "string" ? spec.filename : stringOf(data[spec.filename.field]);
    const extension = spec.extension === undefined ? null : stringOf(data[spec.extension.field]);

    if (extension !== null) {
        return `${base ?? "result"}.${extension === "jpeg" ? "jpg" : extension}`;
    }

    return base ?? "result";
}
