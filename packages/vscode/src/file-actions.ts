import { createHash } from "node:crypto";

import { DEFAULT_STRIP_OPTIONS } from "@/modules/photo-exif/domain/constants";
import { readPhotoMetadata } from "@/modules/photo-exif/domain/read";
import { stripPhoto } from "@/modules/photo-exif/domain/strip";
import { PERMISSION_KEYS } from "@/modules/protect-pdf/types";

import {
    extensionOf,
    extensionsOf,
    findFileAction,
    isTextual,
    kindOfName,
    outputName,
    OUTPUT_SUFFIX,
    SAMPLE_BYTES,
    suggest,
    uniqueName,
    type FileAction,
    type FileActionId,
    type FileFacts,
    type ResizeChoice,
    type Suggestion,
} from "./core/files";
import { planOutput } from "./core/output";
import { findOperation } from "./core/registry";
import { protectFromPage, PROTECT_REASON_TEXT } from "./pdf";
import type { JobInput, JobOutcome, JobWork } from "./picture-jobs";

/**
 * The Explorer menu's behaviour, with every editor-facing thing passed in as a
 * port, so the whole of it — where a result is written, what it is called, what
 * is skipped and why — runs in a test against memory.
 *
 * **The original is never changed.** Each action writes a new file in the same
 * folder under a name that is not taken (`photo.png` → `photo-compressed.webp`),
 * so running it twice makes two files. A result that would not help — a
 * compression that does not make the picture smaller — is reported and not
 * written, rather than leaving a worse copy next to the original.
 */

/** Pictures bigger than this are refused before they are sent to the page (the message limit). */
export const MAX_PICTURE_BYTES = 40 * 1024 * 1024;

/** Text and documents read whole; past this a file is not something a menu should chew through. */
export const MAX_READ_BYTES = 20 * 1024 * 1024;

const MIME_OF_EXTENSION: Readonly<Record<string, string>> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
    avif: "image/avif",
};

const EXTENSION_OF_MIME: Readonly<Record<string, string>> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
};

/** What a skipped file says, in the domain's own words turned into a sentence. */
const SKIPPED_TEXT: Readonly<Record<string, string>> = {
    not_smaller: "it would not be smaller",
    decode_failed: "it could not be read as a picture",
    encode_failed: "it could not be written in that format",
    not_an_image: "it is not a picture",
    empty_file: "it is empty",
    too_large: "it is too large",
    too_many_pixels: "it has too many pixels",
    bad_size: "that size is not allowed",
    cancelled: "the ToolForge tab was closed",
    unreadable: "it could not be read",
    unsupported_format: "that format is not supported",
    malformed: "the file is malformed",
    empty: "it is empty",
};

export type PictureJobsPort = {
    readonly jobs: { run(input: JobInput): Promise<JobOutcome> };
    readonly close: () => void;
};

/** Everything the behaviour needs from the editor. `R` is whatever the editor calls a file. */
export type FilePorts<R> = {
    readonly nameOf: (file: R) => string;
    /** A file in the same folder as `file`. */
    readonly sibling: (file: R, name: string) => R;
    readonly size: (file: R) => Promise<number>;
    readonly read: (file: R) => Promise<Uint8Array>;
    readonly write: (file: R, bytes: Uint8Array) => Promise<void>;
    /** The names in the folder `file` is in. */
    readonly namesBeside: (file: R) => Promise<ReadonlySet<string>>;
    readonly askResize: () => Promise<ResizeChoice | undefined>;
    readonly askPassword: () => Promise<string | undefined>;
    readonly progress: (
        title: string,
        task: (report: (message: string) => void) => Promise<void>,
    ) => Promise<void>;
    /** Shows a message; resolves `true` when its one button was pressed. */
    readonly say: (text: string, kind: "info" | "warn", button?: string) => Promise<boolean>;
    readonly reveal: (file: R) => Promise<void>;
    readonly pictures: () => PictureJobsPort;
    readonly title: (action: FileAction) => string;
};

type Created<R> = { readonly file: R; readonly note: string | null };
type Skipped = { readonly name: string; readonly why: string };

type Made =
    | {
          readonly ok: true;
          readonly bytes: Uint8Array;
          readonly extension: string;
          readonly suffix?: string;
          /** A name to use instead of the stem-and-suffix one (a checksum sits beside the whole file name). */
          readonly exactName?: string;
          readonly note?: string;
      }
    | { readonly ok: false; readonly why: string };

function why(reason: string): string {
    return SKIPPED_TEXT[reason] ?? reason;
}

const textOf = (bytes: Uint8Array): string => new TextDecoder("utf-8").decode(bytes);

const base64Of = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");

async function runOperation(
    operationName: string,
    args: Record<string, unknown>,
): Promise<ReturnType<typeof planOutput> | { kind: "unavailable"; why: string }> {
    const operation = findOperation(operationName);

    if (operation === undefined) {
        return { kind: "unavailable", why: "that tool is not available" };
    }

    const parsed = operation.schema.safeParse(args);

    if (!parsed.success) {
        return { kind: "unavailable", why: "its settings were not accepted" };
    }

    return planOutput(operation.name, await operation.run(parsed.data));
}

function refusalText(plan: Awaited<ReturnType<typeof runOperation>>): string {
    if (plan.kind === "unavailable") {
        return plan.why;
    }

    return plan.kind === "refusal" ? `${plan.summary} (${plan.reason})` : "no result came back";
}

async function textResult(
    operation: string,
    args: Record<string, unknown>,
    extension: string,
): Promise<Made> {
    const plan = await runOperation(operation, args);

    return plan.kind === "text"
        ? { ok: true, bytes: new TextEncoder().encode(plan.text), extension }
        : { ok: false, why: refusalText(plan) };
}

/** Text actions: the file read as text, one operation, one file out. */
async function makeText(id: FileActionId, name: string, bytes: Uint8Array): Promise<Made | null> {
    const text = textOf(bytes);
    const original = extensionOf(name);

    switch (id) {
        case "json.beautify":
            return textResult("toolforge_json_format", { mode: "beautify", input: text }, "json");
        case "json.minify":
            return textResult("toolforge_json_format", { mode: "minify", input: text }, "json");
        case "sql.format":
            return textResult("toolforge_sql_formatter_format", { sql: text }, "sql");
        case "text.sortLines":
            return textResult("toolforge_sort_lines", { text }, original);
        case "text.base64Encode":
            return textResult("toolforge_base64_convert", { mode: "encode", text }, "txt");
        case "text.base64Decode":
            return textResult("toolforge_base64_convert", { mode: "decode", text }, original);
        case "markdown.toHtml":
            return textResult(
                "toolforge_html_markdown_convert",
                { mode: "markdownToHtml", text },
                "html",
            );
        case "html.toMarkdown":
            return textResult(
                "toolforge_html_markdown_convert",
                { mode: "htmlToMarkdown", text },
                "md",
            );
        case "text.toPdf": {
            const plan = await runOperation("toolforge_pdf_converter_convert", {
                filename: name,
                content: text,
            });

            return plan.kind === "file"
                ? { ok: true, bytes: plan.bytes, extension: "pdf" }
                : { ok: false, why: refusalText(plan) };
        }
        default:
            return null;
    }
}

function makeStripped(bytes: Uint8Array): Made {
    const result = stripPhoto(bytes, DEFAULT_STRIP_OPTIONS);

    return result.ok
        ? { ok: true, bytes: result.bytes, extension: "" }
        : { ok: false, why: why(result.reason) };
}

async function makeProtected(bytes: Uint8Array, password: string): Promise<Made> {
    const plan = await protectFromPage({
        type: "protectPdf",
        requestId: 0,
        filename: "file.pdf",
        pdfBase64: base64Of(bytes),
        currentPassword: "",
        password,
        algorithm: "aes256",
        restrict: false,
        ownerPassword: null,
        permissions: Object.fromEntries(PERMISSION_KEYS.map((key) => [key, true])),
    });

    if (plan.kind === "file") {
        return { ok: true, bytes: plan.bytes, extension: "pdf" };
    }

    return {
        ok: false,
        why:
            plan.kind === "refusal"
                ? (PROTECT_REASON_TEXT[plan.reason as keyof typeof PROTECT_REASON_TEXT] ??
                  plan.summary)
                : "no file came back",
    };
}

function checksumOf(name: string, bytes: Uint8Array): Made {
    const digest = createHash("sha256").update(bytes).digest("hex");

    // The format `sha256sum -c` reads, so the file works with the standard tool.
    return {
        ok: true,
        bytes: new TextEncoder().encode(`${digest}  ${name}\n`),
        extension: "sha256",
        exactName: `${name}.sha256`,
    };
}

function workFor(id: FileActionId, resize: ResizeChoice | undefined): JobWork | null {
    switch (id) {
        case "image.compress":
            return { kind: "compress" };
        case "image.toWebp":
            return { kind: "convert", format: "webp" };
        case "image.toPng":
            return { kind: "convert", format: "png" };
        case "image.toJpeg":
            return { kind: "convert", format: "jpeg" };
        case "image.resize":
            return resize === undefined
                ? null
                : resize.kind === "width"
                  ? { kind: "resize", width: resize.pixels, percent: null }
                  : { kind: "resize", width: null, percent: resize.percent };
        default:
            return null;
    }
}

async function makeOne<R>(
    ports: FilePorts<R>,
    id: FileActionId,
    file: R,
    work: JobWork | null,
    pictures: PictureJobsPort | null,
    password: string | undefined,
    position: { readonly index: number; readonly count: number },
): Promise<Made> {
    const name = ports.nameOf(file);
    const isPicture = work !== null && pictures !== null;

    if ((await ports.size(file)) > (isPicture ? MAX_PICTURE_BYTES : MAX_READ_BYTES)) {
        return { ok: false, why: why("too_large") };
    }

    const bytes = await ports.read(file);

    if (isPicture) {
        const outcome = await pictures.jobs.run({
            name,
            mime: MIME_OF_EXTENSION[extensionOf(name)] ?? "application/octet-stream",
            base64: base64Of(bytes),
            work,
            ...position,
        });

        if (!outcome.ok) {
            return { ok: false, why: why(outcome.reason) };
        }

        return {
            ok: true,
            bytes: outcome.bytes,
            extension: EXTENSION_OF_MIME[outcome.mime] ?? "png",
            suffix: id === "image.resize" ? `-${outcome.width}w` : undefined,
        };
    }

    switch (id) {
        case "image.stripMetadata":
            return makeStripped(bytes);
        case "pdf.protect":
            return password === undefined
                ? { ok: false, why: "no password" }
                : makeProtected(bytes, password);
        case "file.checksum":
            return checksumOf(name, bytes);
        default:
            break;
    }

    const kind = kindOfName(name);

    if (kind !== null && isTextual(kind)) {
        return (
            (await makeText(id, name, bytes)) ?? { ok: false, why: "that action is not available" }
        );
    }

    return { ok: false, why: "that action is not available" };
}

async function writeResult<R>(
    ports: FilePorts<R>,
    file: R,
    id: FileActionId,
    made: Extract<Made, { ok: true }>,
): Promise<Created<R>> {
    const original = ports.nameOf(file);
    const taken = await ports.namesBeside(file);
    const extension = made.extension === "" ? extensionOf(original) : made.extension;
    const name =
        made.exactName === undefined
            ? outputName(original, made.suffix ?? OUTPUT_SUFFIX[id], extension, taken)
            : uniqueName(made.exactName, taken);
    const target = ports.sibling(file, name);

    await ports.write(target, made.bytes);

    return { file: target, note: made.note ?? null };
}

async function report<R>(
    ports: FilePorts<R>,
    created: readonly Created<R>[],
    skipped: readonly Skipped[],
    total: number,
    ports_: { name: (file: R) => string },
): Promise<void> {
    const first = created[0];

    if (first === undefined) {
        await ports.say(
            `ToolForge: nothing was saved. ${skipped.map((entry) => `${entry.name}: ${entry.why}`).join("; ")}`,
            "warn",
        );

        return;
    }

    const names = created.map((entry) => ports_.name(entry.file));
    const saved =
        names.length === 1
            ? `ToolForge: saved ${names[0] ?? ""} next to the original.`
            : `ToolForge: saved ${names.length} of ${total} files next to the originals.`;
    const left =
        skipped.length === 0
            ? ""
            : ` Skipped ${skipped.map((entry) => `${entry.name} (${entry.why})`).join(", ")}.`;
    const note = created.find((entry) => entry.note !== null)?.note;

    if (
        await ports.say(
            `${saved}${left}${note === null || note === undefined ? "" : ` ${note}`}`,
            "info",
            "Reveal",
        )
    ) {
        await ports.reveal(first.file);
    }
}

/** Runs one action on every file it applies to, then says what happened. */
export async function runFileAction<R>(
    ports: FilePorts<R>,
    id: FileActionId,
    files: readonly R[],
): Promise<void> {
    const action = findFileAction(id);

    if (action === undefined) {
        return;
    }

    const applicable = files.filter((file) =>
        extensionsOf(action).includes(extensionOf(ports.nameOf(file))),
    );

    if (applicable.length === 0) {
        await ports.say(
            `ToolForge: "${ports.title(action)}" does not apply to the selected file.`,
            "warn",
        );

        return;
    }

    // Asked once, before any work, so a batch does not stop to ask per file.
    const resize = id === "image.resize" ? await ports.askResize() : undefined;
    const password = id === "pdf.protect" ? await ports.askPassword() : undefined;

    if (
        (id === "image.resize" && resize === undefined) ||
        (id === "pdf.protect" && password === undefined)
    ) {
        return;
    }

    const created: Created<R>[] = [];
    const skipped: Skipped[] = [];
    const work = workFor(id, resize);

    await ports.progress(`ToolForge: ${ports.title(action)}`, async (reportProgress) => {
        const pictures = work === null ? null : ports.pictures();

        try {
            for (const [index, file] of applicable.entries()) {
                const name = ports.nameOf(file);

                reportProgress(`${index + 1} / ${applicable.length} · ${name}`);

                const made = await makeOne(ports, id, file, work, pictures, password, {
                    index,
                    count: applicable.length,
                });

                if (made.ok) {
                    created.push(await writeResult(ports, file, id, made));
                } else {
                    skipped.push({ name, why: made.why });
                }
            }
        } finally {
            pictures?.close();
        }
    });

    await report(ports, created, skipped, applicable.length, { name: ports.nameOf });
}

/** What is cheap to learn about a file, so the first suggestion can be a good one. */
export async function factsOf<R>(ports: FilePorts<R>, file: R): Promise<FileFacts> {
    const name = ports.nameOf(file);
    const kind = kindOfName(name);
    const size = await ports.size(file);
    let sample: string | null = null;
    let hasGps: boolean | null = null;

    if (kind !== null && isTextual(kind) && size <= MAX_READ_BYTES) {
        sample = textOf((await ports.read(file)).subarray(0, SAMPLE_BYTES));
    }

    if (kind === "image" && ["jpg", "jpeg"].includes(extensionOf(name)) && size <= MAX_READ_BYTES) {
        const read = await readPhotoMetadata(await ports.read(file));

        hasGps = read.ok ? read.findings.includes("location") : null;
    }

    return { name, size, sample, hasGps };
}

export async function suggestionsFor<R>(
    ports: FilePorts<R>,
    file: R,
): Promise<readonly Suggestion[]> {
    return suggest(await factsOf(ports, file));
}
