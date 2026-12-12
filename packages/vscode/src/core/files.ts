/**
 * What the Explorer's "ToolForge" menu offers for a file, and what it is called
 * when it is written.
 *
 * Pure, so every rule here — which actions a file gets, which one is suggested
 * first, what the output is named — is tested without an editor. The host
 * (`src/files.ts`) only reads the file, runs the action and writes the result.
 *
 * **The original is never touched.** Every action writes a new file in the same
 * folder, named from the original, and never overwrites anything: a name that
 * is taken gets a number, so running the same action twice makes two files
 * rather than replacing the first.
 */

export const FILE_KINDS = ["image", "pdf", "json", "markdown", "html", "sql", "text"] as const;

export type FileKind = (typeof FILE_KINDS)[number];

/** Extensions per kind. Lower-case, no dot. A picture the page cannot decode is not listed. */
export const KIND_EXTENSIONS: Readonly<Record<FileKind, readonly string[]>> = {
    image: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"],
    pdf: ["pdf"],
    json: ["json"],
    markdown: ["md", "markdown"],
    html: ["html", "htm"],
    sql: ["sql"],
    text: ["txt", "log", "csv", "tsv", "xml", "yml", "yaml", "ini", "toml", "conf"],
};

export function extensionOf(name: string): string {
    const dot = name.lastIndexOf(".");

    return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function stemOf(name: string): string {
    const dot = name.lastIndexOf(".");

    return dot <= 0 ? name : name.slice(0, dot);
}

export function kindOfName(name: string): FileKind | null {
    const extension = extensionOf(name);

    return FILE_KINDS.find((kind) => KIND_EXTENSIONS[kind].includes(extension)) ?? null;
}

/** Whether a kind is read as text, so any text action applies. */
export function isTextual(kind: FileKind): boolean {
    return kind !== "image" && kind !== "pdf";
}

/**
 * Every action, in the order the menu lists them within its group.
 *
 * `extensions` narrows a kind where the action only makes sense for some of it:
 * converting to PNG is not offered on a PNG, and the metadata strip works on
 * JPEG bytes only.
 */
export type FileActionId =
    | "image.compress"
    | "image.toWebp"
    | "image.toPng"
    | "image.toJpeg"
    | "image.resize"
    | "image.stripMetadata"
    | "pdf.protect"
    | "text.toPdf"
    | "json.beautify"
    | "json.minify"
    | "markdown.toHtml"
    | "html.toMarkdown"
    | "sql.format"
    | "text.sortLines"
    | "text.base64Encode"
    | "text.base64Decode"
    | "file.checksum";

export type FileAction = {
    readonly id: FileActionId;
    readonly group: "image" | "document" | "text" | "file";
    readonly en: string;
    readonly bn: string;
    /** Kinds it applies to; `"textual"` means every kind that is read as text. */
    readonly kinds: readonly FileKind[] | "textual" | "any";
    /** Narrows `kinds` to these extensions. */
    readonly extensions?: readonly string[];
    /** Extensions it is hidden on (the file is already in that format). */
    readonly except?: readonly string[];
};

const TEXT_DOCUMENTS: readonly FileKind[] = ["text", "markdown", "html"];

export const FILE_ACTIONS: readonly FileAction[] = [
    { id: "image.compress", group: "image", en: "Compress", bn: "ছোট করুন", kinds: ["image"] },
    {
        id: "image.toWebp",
        group: "image",
        en: "Convert to WebP",
        bn: "WebP-তে রূপান্তর",
        kinds: ["image"],
        except: ["webp"],
    },
    {
        id: "image.toPng",
        group: "image",
        en: "Convert to PNG",
        bn: "PNG-তে রূপান্তর",
        kinds: ["image"],
        except: ["png"],
    },
    {
        id: "image.toJpeg",
        group: "image",
        en: "Convert to JPEG",
        bn: "JPEG-তে রূপান্তর",
        kinds: ["image"],
        except: ["jpg", "jpeg"],
    },
    { id: "image.resize", group: "image", en: "Resize…", bn: "আকার বদলান…", kinds: ["image"] },
    {
        id: "image.stripMetadata",
        group: "image",
        en: "Remove location and camera data",
        bn: "লোকেশন ও ক্যামেরার তথ্য সরান",
        kinds: ["image"],
        extensions: ["jpg", "jpeg", "png", "webp"],
    },
    {
        id: "pdf.protect",
        group: "document",
        en: "Protect with a password…",
        bn: "পাসওয়ার্ড দিয়ে সুরক্ষিত করুন…",
        kinds: ["pdf"],
    },
    {
        id: "text.toPdf",
        group: "document",
        en: "Convert to PDF",
        bn: "PDF-এ রূপান্তর",
        kinds: TEXT_DOCUMENTS,
    },
    {
        id: "markdown.toHtml",
        group: "document",
        en: "Convert to HTML",
        bn: "HTML-এ রূপান্তর",
        kinds: ["markdown"],
    },
    {
        id: "html.toMarkdown",
        group: "document",
        en: "Convert to Markdown",
        bn: "Markdown-এ রূপান্তর",
        kinds: ["html"],
    },
    { id: "json.beautify", group: "text", en: "Format JSON", bn: "JSON সাজান", kinds: ["json"] },
    { id: "json.minify", group: "text", en: "Minify JSON", bn: "JSON ছোট করুন", kinds: ["json"] },
    { id: "sql.format", group: "text", en: "Format SQL", bn: "SQL সাজান", kinds: ["sql"] },
    {
        id: "text.sortLines",
        group: "text",
        en: "Sort lines",
        bn: "লাইন সাজান",
        kinds: ["text", "sql"],
    },
    {
        id: "text.base64Encode",
        group: "text",
        en: "Encode as Base64",
        bn: "Base64-এ এনকোড",
        kinds: "textual",
    },
    {
        id: "text.base64Decode",
        group: "text",
        en: "Decode from Base64",
        bn: "Base64 থেকে ডিকোড",
        kinds: "textual",
    },
    {
        id: "file.checksum",
        group: "file",
        en: "Save a SHA-256 checksum",
        bn: "SHA-256 চেকসাম সংরক্ষণ",
        kinds: "any",
    },
];

export function findFileAction(id: string): FileAction | undefined {
    return FILE_ACTIONS.find((action) => action.id === id);
}

/** Every extension an action shows on, so the manifest's `when` clause and the host agree. */
export function extensionsOf(action: FileAction): readonly string[] {
    const kinds: readonly FileKind[] =
        action.kinds === "any"
            ? FILE_KINDS
            : action.kinds === "textual"
              ? FILE_KINDS.filter(isTextual)
              : action.kinds;
    const all = kinds.flatMap((kind) => KIND_EXTENSIONS[kind]);
    const narrowed =
        action.extensions === undefined
            ? all
            : all.filter((extension) => action.extensions?.includes(extension));

    return narrowed.filter((extension) => action.except?.includes(extension) !== true);
}

export function actionsFor(name: string): readonly FileAction[] {
    const extension = extensionOf(name);

    return FILE_ACTIONS.filter((action) => extensionsOf(action).includes(extension));
}

/** Every extension that gets a menu at all. */
export function menuExtensions(): readonly string[] {
    return FILE_KINDS.flatMap((kind) => KIND_EXTENSIONS[kind]);
}

/**
 * A name that is not in use: `a.pdf` stays `a.pdf` when free and becomes
 * `a-2.pdf`, `a-3.pdf`… when not. The number goes before the extension.
 */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
    if (!taken.has(name)) {
        return name;
    }

    const stem = stemOf(name);
    const extension = extensionOf(name);
    const dotted = extension === "" ? "" : `.${extension}`;

    for (let counter = 2; counter < 10_000; counter += 1) {
        const candidate = `${stem}-${counter}${dotted}`;

        if (!taken.has(candidate)) {
            return candidate;
        }
    }

    // Ten thousand copies of one result is not a case worth a nicer answer.
    return `${stem}-${Date.now()}${dotted}`;
}

/**
 * The name of a result: `report.pdf` → `report-protected.pdf`, and
 * `report-protected-2.pdf` when that is taken. Never the original's name.
 */
export function outputName(
    original: string,
    suffix: string,
    extension: string,
    taken: ReadonlySet<string>,
): string {
    const name = uniqueName(`${stemOf(original)}${suffix}.${extension}`, taken);

    // A conversion to the file's own format with no suffix would land on the original.
    return name === original ? uniqueName(`${stemOf(original)}-copy.${extension}`, taken) : name;
}

/** A suffix per action, so two different results of one file are told apart by name. */
export const OUTPUT_SUFFIX: Readonly<Record<FileActionId, string>> = {
    "image.compress": "-compressed",
    "image.toWebp": "",
    "image.toPng": "",
    "image.toJpeg": "",
    "image.resize": "-resized",
    "image.stripMetadata": "-clean",
    "pdf.protect": "-protected",
    "text.toPdf": "",
    "json.beautify": "-formatted",
    "json.minify": "-min",
    "markdown.toHtml": "",
    "html.toMarkdown": "",
    "sql.format": "-formatted",
    "text.sortLines": "-sorted",
    "text.base64Encode": "-base64",
    "text.base64Decode": "-decoded",
    "file.checksum": "",
};

/**
 * Facts the host gathers cheaply so the first suggestion can be a good one.
 * `sample` is the start of a text file, never more than `SAMPLE_BYTES`.
 */
export type FileFacts = {
    readonly name: string;
    readonly size: number;
    readonly sample: string | null;
    /** For a JPEG: whether it carries a GPS position. `null` when not looked at. */
    readonly hasGps: boolean | null;
};

export const SAMPLE_BYTES = 64 * 1024;

const BASE64_LINE = /^[A-Za-z0-9+/=\s]{16,}$/;

/** A big picture is worth shrinking before anything else; the bar is where a photo stops being "small". */
export const LARGE_IMAGE_BYTES = 400 * 1024;

/**
 * The actions for a file, most useful first, with the one-line reason for the
 * ones that were put ahead of the default order. Ordering only: nothing is
 * hidden, so a suggestion that is wrong costs a glance, not a missing option.
 */
export type Suggestion = { readonly action: FileAction; readonly reason: string | null };

export function suggest(facts: FileFacts): readonly Suggestion[] {
    const available = actionsFor(facts.name);
    const extension = extensionOf(facts.name);
    const first: { id: FileActionId; reason: string }[] = [];

    if (kindOfName(facts.name) === "image") {
        if (facts.hasGps === true) {
            first.push({
                id: "image.stripMetadata",
                reason: "carries a GPS position; remove it before sharing",
            });
        }

        if (facts.size >= LARGE_IMAGE_BYTES) {
            first.push({
                id: "image.compress",
                reason: `${Math.round(facts.size / 1024)} KB; smaller is faster to share`,
            });
        }

        if (extension === "png" && facts.size >= LARGE_IMAGE_BYTES) {
            first.push({
                id: "image.toWebp",
                reason: "a large PNG is usually much smaller as WebP",
            });
        }

        if (extension === "bmp" || extension === "gif") {
            first.push({
                id: "image.toWebp",
                reason: `${extension.toUpperCase()} is a large format`,
            });
        }
    }

    if (facts.sample !== null) {
        const sample = facts.sample;

        if (extension === "json" && sample.trim().length > 0 && !sample.includes("\n")) {
            first.push({ id: "json.beautify", reason: "a single line; easier to read formatted" });
        }

        if (extension === "json" && sample.includes("\n  ")) {
            first.push({ id: "json.minify", reason: "already indented; minify to shrink it" });
        }

        const lines = sample.split(/\r?\n/).filter((line) => line.trim().length > 0);

        if (lines.length > 0 && lines.every((line) => BASE64_LINE.test(line))) {
            first.push({ id: "text.base64Decode", reason: "looks like Base64" });
        }

        if (extension === "txt" && lines.length >= 10) {
            first.push({ id: "text.sortLines", reason: `${lines.length}+ lines` });
        }
    }

    const ordered: Suggestion[] = [];
    const seen = new Set<FileActionId>();

    for (const wanted of first) {
        const action = available.find((candidate) => candidate.id === wanted.id);

        if (action !== undefined && !seen.has(action.id) && wanted.reason.length > 0) {
            ordered.push({ action, reason: wanted.reason });
            seen.add(action.id);
        }
    }

    for (const action of available) {
        if (!seen.has(action.id)) {
            ordered.push({ action, reason: null });
        }
    }

    return ordered;
}

/** A size choice for the resize prompt: a width in pixels, or a share of the original. */
export type ResizeChoice =
    | { readonly kind: "width"; readonly pixels: number }
    | { readonly kind: "percent"; readonly percent: number };

export const RESIZE_CHOICES: readonly ResizeChoice[] = [
    { kind: "percent", percent: 50 },
    { kind: "percent", percent: 25 },
    { kind: "width", pixels: 1920 },
    { kind: "width", pixels: 1280 },
    { kind: "width", pixels: 800 },
];

/** The width to resize to, or `null` when the choice would not make the picture smaller. */
export function resizeWidth(choice: ResizeChoice, originalWidth: number): number | null {
    const width =
        choice.kind === "width"
            ? choice.pixels
            : Math.max(1, Math.round((originalWidth * choice.percent) / 100));

    return width >= originalWidth ? null : width;
}
