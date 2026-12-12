import { base64ToBytes } from "@/modules/tools/domain/base64";
import type { JsonValue } from "@/modules/tools/types/json-document";

import type { McpToolOutcome } from "@/modules/mcp/types";

/**
 * A tool's outcome, as something a chat can show.
 *
 * Platform-neutral on purpose: this decides *what* is said — the answer, any
 * files, whether the answer is code — and each platform decides how that is
 * dressed (Telegram's HTML, Discord's fences). The wording is the tool's own,
 * in English, for the reason `mcp/domain/result.ts` gives: a refusal keeps its
 * domain name so the same input refused twice says the same word twice.
 */

export type ReplyFile = {
    readonly filename: string;
    readonly mime: string;
    readonly bytes: Uint8Array;
    /** How a platform should send it: a picture, a sound, or a plain document. */
    readonly kind: "photo" | "audio" | "document";
};

export type Reply = {
    readonly ok: boolean;
    /** The domain's refusal name, or `null` on success. */
    readonly reason: string | null;
    /** One line stating the outcome. */
    readonly summary: string;
    /** The answer itself: an output string, or the rest of the data as JSON. */
    readonly body: string;
    /** True when `body` is a JSON rendering rather than the tool's own text. */
    readonly isJson: boolean;
    readonly files: readonly ReplyFile[];
};

/** Keys that hold *the answer* when a tool has one, most specific first. */
const ANSWER_KEYS = [
    "output",
    "formatted",
    "text",
    "result",
    "hash",
    "slug",
    "password",
    "secret",
    "token",
    "uuid",
    "converted",
    "code",
    "dump",
    "markdown",
    "html",
    "sql",
    "yaml",
    "json",
] as const;

/** Keys that carry a whole file, with how to send it. */
type Blob = {
    readonly key: string;
    readonly mime: (data: Readonly<Record<string, JsonValue>>) => string;
    readonly filename: (data: Readonly<Record<string, JsonValue>>) => string;
    readonly kind: ReplyFile["kind"];
    /** Also a text answer, so it stays in the body rather than being dropped from it. */
    readonly isText?: boolean;
};

const BLOBS: readonly Blob[] = [
    {
        key: "wav",
        mime: () => "audio/wav",
        filename: () => "morse.wav",
        kind: "audio",
    },
    {
        key: "pdfBase64",
        mime: () => "application/pdf",
        filename: (data) => stringOf(data.filename) ?? "document.pdf",
        kind: "document",
    },
    {
        key: "base64",
        mime: (data) => modelMime(stringOf(data.format)),
        filename: (data) => stringOf(data.filename) ?? "model.glb",
        kind: "document",
    },
    {
        key: "bytes",
        mime: (data) => imageMime(stringOf(data.format)),
        filename: (data) => `stripped.${stringOf(data.format) ?? "bin"}`,
        kind: "document",
    },
];

/** A picture the person asked for in text form, delivered as a file as well. */
const TEXT_FILES: readonly {
    readonly key: string;
    readonly filename: string;
    readonly mime: string;
}[] = [{ key: "svg", filename: "qr.svg", mime: "image/svg+xml" }];

export function renderOutcome(outcome: McpToolOutcome): Reply {
    if (!outcome.ok) {
        return {
            ok: false,
            reason: outcome.reason,
            summary: outcome.summary,
            body: refusalDetail(outcome.data),
            isJson: false,
            files: [],
        };
    }

    const data = asObject(outcome.data);
    const files: ReplyFile[] = [];
    const dropped = new Set<string>();

    for (const blob of BLOBS) {
        const value = data[blob.key];

        if (typeof value !== "string") {
            continue;
        }

        const bytes = base64ToBytes(value);

        if (bytes === null) {
            continue;
        }

        files.push({
            filename: blob.filename(data),
            mime: blob.mime(data),
            bytes,
            kind: blob.kind,
        });
        dropped.add(blob.key);
    }

    for (const textFile of TEXT_FILES) {
        const value = data[textFile.key];

        if (typeof value === "string") {
            files.push({
                filename: textFile.filename,
                mime: textFile.mime,
                bytes: new TextEncoder().encode(value),
                kind: "document",
            });
            dropped.add(textFile.key);
        }
    }

    const reversal = decryptionBlock(data);

    if (reversal !== null) {
        return {
            ok: true,
            reason: null,
            summary: outcome.summary,
            body: reversal,
            isJson: false,
            files,
        };
    }

    const answerKey = ANSWER_KEYS.find((key) => typeof data[key] === "string");

    if (answerKey !== undefined && files.length === 0) {
        return {
            ok: true,
            reason: null,
            summary: outcome.summary,
            body: String(data[answerKey]),
            isJson: false,
            files,
        };
    }

    const rest = Object.fromEntries(Object.entries(data).filter(([key]) => !dropped.has(key)));

    return {
        ok: true,
        reason: null,
        summary: outcome.summary,
        body: Object.keys(rest).length === 0 ? "" : JSON.stringify(rest, null, 2),
        isJson: Object.keys(rest).length > 0,
        files,
    };
}

/**
 * An encryption's answer is more than its ciphertext: without the salt and the
 * IV that were drawn for it, nobody can ever open it again. They are shown as
 * the options a decryption takes, ahead of the ciphertext, so the whole block
 * can be copied and sent back after the passphrase.
 */
function decryptionBlock(data: Readonly<Record<string, JsonValue>>): string | null {
    const output = stringOf(data.output);
    const ivHex = stringOf(data.ivHex);

    if (data.direction !== "encrypt" || output === null || ivHex === null) {
        return null;
    }

    const saltHex = stringOf(data.saltHex);
    const options = [
        "--direction decrypt",
        typeof data.mode === "string" ? `--mode ${data.mode}` : null,
        typeof data.keySize === "number" ? `--key-size ${data.keySize}` : null,
        saltHex === null ? null : `--salt-hex ${saltHex}`,
        `--iv-hex ${ivHex}`,
    ].filter((line): line is string => line !== null);

    return [...options, output].join("\n");
}

function asObject(value: JsonValue): Readonly<Record<string, JsonValue>> {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : { value };
}

function stringOf(value: JsonValue | undefined): string | null {
    return typeof value === "string" && value.length > 0 ? value : null;
}

function imageMime(format: string | null): string {
    switch (format) {
        case "jpeg":
        case "jpg":
            return "image/jpeg";
        case "png":
            return "image/png";
        case "webp":
            return "image/webp";
        default:
            return "application/octet-stream";
    }
}

function modelMime(format: string | null): string {
    switch (format) {
        case "glb":
            return "model/gltf-binary";
        case "stl":
            return "model/stl";
        default:
            return "text/plain";
    }
}

/** The lines under a refusal: which arguments were wrong, in the tool's words. */
function refusalDetail(data: JsonValue | undefined): string {
    if (data === undefined || typeof data !== "object" || data === null || Array.isArray(data)) {
        return "";
    }

    const issues = data.issues;

    if (!Array.isArray(issues)) {
        return "";
    }

    return issues
        .map((issue) => {
            if (typeof issue !== "object" || issue === null || Array.isArray(issue)) {
                return null;
            }

            const path =
                typeof issue.path === "string" && issue.path.length > 0 ? issue.path : null;
            const message = typeof issue.message === "string" ? issue.message : null;

            return message === null ? null : path === null ? message : `${path}: ${message}`;
        })
        .filter((line): line is string => line !== null)
        .join("\n");
}
