import { getByteLength } from "@/modules/tools/domain/byte-size";

import type {
    DocBlock,
    PdfConversionNotes,
    PdfConversionResult,
    PdfConverterOptions,
    PdfPasteableFormat,
    PdfSourceFormat,
    PdfTruncation,
    SourceDocument,
} from "../types";
import { blocksText, documentText, firstHeadingText } from "./blocks";
import { MAX_PDF_BLOCKS, MAX_PDF_SOURCE_BYTES, MAX_PDF_TEXT_LENGTH } from "./constants";
import { readHtml } from "./read-html";
import { readMarkdown } from "./read-markdown";
import { readText } from "./read-text";
import { unsupportedScriptsIn } from "./scripts";

/**
 * The half of the orchestrator that reads text, and the pieces both halves share.
 *
 * The split into two files is a bundle decision with a behavioural consequence,
 * so it is worth stating. `convertText` is **pure and synchronous** and pulls in
 * only Marked and an HTML parser, which is what lets the page convert a pasted
 * document on the server and the island re-derive it during render — the shape
 * the Base64 tool uses, and the one that puts a result in the first paint.
 *
 * `convert-file.ts` beside it drags in Mammoth, an XML parser and an unzipper —
 * together far more than a page whose reader only ever pastes a README should
 * have to download. It is imported the moment a file is picked and not before.
 *
 * Both halves produce the same `SourceDocument` and the same notes, so
 * everything downstream — the renderer, the summary, the MCP adapter — has one
 * shape to read rather than six.
 */

/**
 * Which controls the reader is actually looking at.
 *
 * Ten options and eight formats, and most pairs are meaningless: a deck has no
 * page size to choose because the page *is* the slide, and a workbook has no
 * links to print. One predicate rather than a table per surface, so the panel
 * that disables a control and the tests that assert it cannot drift apart.
 */
export function appliesTo(option: keyof PdfConverterOptions, format: PdfSourceFormat): boolean {
    const slides = format === "pptx";
    const sheet = format === "xlsx";
    // Plain text has no markup at all, so it has no pictures to include, no
    // links to print, and no table whose header could repeat.
    const plain = format === "text";
    // A picture is placed on a page and that is all: it has a page size, a
    // direction and margins, and nothing inside it to set.
    const picture = format === "image";

    switch (option) {
        // A slide is a fixed rectangle with things placed on it. Re-flowing one
        // onto A4 would leave every shape at the wrong coordinates, so the deck
        // brings its own page and these three have nothing to decide.
        case "pageSize":
        case "orientation":
        case "margin":
            return !slides;

        case "fontSize":
            return !slides && !picture;

        // A picture is always one page, and "1 / 1" under a photo is noise.
        case "pageNumbers":
            return !picture;

        case "includeImages":
            // Nothing here reads pictures out of a workbook: a chart is a
            // drawing part rather than an image, and there is no way to draw one.
            // And leaving the picture out of a picture leaves nothing.
            return !sheet && !plain && !picture;

        case "showLinkUrls":
            return !sheet && !plain && !picture;

        case "includeSpeakerNotes":
            return slides;

        case "repeatHeaderRow":
            return !slides && !plain && !picture;

        case "separateSheets":
            return sheet;

        default:
            return true;
    }
}

/**
 * Options with everything the format cannot use put back to its default.
 *
 * A shared link naming an option the chosen format has no use for should open
 * on a working page rather than an error, and an MCP caller that passes
 * `includeSpeakerNotes` with a spreadsheet should get a spreadsheet rather than
 * a refusal. Coercion is the same answer in both places.
 */
export function coerceOptions(
    options: PdfConverterOptions,
    format: PdfSourceFormat,
    defaults: PdfConverterOptions,
): PdfConverterOptions {
    const coerced = { ...options };

    for (const key of Object.keys(options) as (keyof PdfConverterOptions)[]) {
        if (!appliesTo(key, format)) {
            Object.assign(coerced, { [key]: defaults[key] });
        }
    }

    return coerced;
}

/* ------------------------------------------------------------------- text --- */

export type PdfTextRequest = {
    readonly format: PdfPasteableFormat;
    readonly text: string;
    readonly options: PdfConverterOptions;
};

export function convertText(request: PdfTextRequest): PdfConversionResult {
    const { format, text, options } = request;

    if (text.trim().length === 0) {
        return { ok: false, reason: "empty_source" };
    }

    if (text.length > MAX_PDF_TEXT_LENGTH || getByteLength(text) > MAX_PDF_SOURCE_BYTES) {
        return { ok: false, reason: "too_large" };
    }

    const read = readPasteable(format, text, options);

    return finishFlow({
        format,
        blocks: read.blocks,
        title: read.title ?? firstHeadingText(read.blocks),
        droppedImageTypes: read.droppedImageTypes,
        truncated: [],
        strippedMdx: read.strippedMdx,
    });
}

/**
 * The three notations, each to the reader that will not reinterpret it.
 *
 * `text` goes to its own reader rather than to Marked with the extensions off,
 * because there is no "off" that stops a leading `#` becoming a heading. See
 * `read-text.ts`.
 */
function readPasteable(
    format: PdfPasteableFormat,
    text: string,
    options: PdfConverterOptions,
): {
    readonly blocks: readonly DocBlock[];
    readonly title: string | null;
    readonly droppedImageTypes: readonly string[];
    readonly strippedMdx: PdfConversionNotes["strippedMdx"];
} {
    if (format === "text") {
        return { ...readText(text), droppedImageTypes: [], strippedMdx: [] };
    }

    if (format === "html") {
        return { ...readHtml(text, options), title: null, strippedMdx: [] };
    }

    return readMarkdown(text, { ...options, mdx: format === "mdx" });
}

/* ----------------------------------------------------------------- shared --- */

export type FlowInput = {
    readonly format: PdfSourceFormat;
    readonly blocks: readonly DocBlock[];
    readonly title: string | null;
    readonly droppedImageTypes: readonly string[];
    readonly truncated: readonly PdfTruncation[];
    readonly strippedMdx: PdfConversionNotes["strippedMdx"];
};

export function finishFlow(input: FlowInput): PdfConversionResult {
    if (input.blocks.length === 0) {
        return { ok: false, reason: "no_content" };
    }

    if (input.blocks.length > MAX_PDF_BLOCKS) {
        return { ok: false, reason: "too_many_blocks" };
    }

    return {
        ok: true,
        format: input.format,
        document: { layout: "flow", title: input.title, blocks: input.blocks },
        notes: {
            droppedImageTypes: input.droppedImageTypes,
            truncated: input.truncated,
            unsupportedScripts: unsupportedScriptsIn(blocksText(input.blocks)),
            strippedMdx: input.strippedMdx,
        },
    };
}

/* --------------------------------------------------------------- describe --- */

export type DocumentSummary = {
    readonly layout: SourceDocument["layout"];
    /** Blocks for a flowed document, slides for a deck, one for a picture. */
    readonly units: number;
    readonly words: number;
    readonly tables: number;
    readonly images: number;
};

/**
 * What the reader is told before pressing anything.
 *
 * A conversion that only ever produces a file is a conversion nobody can check
 * — so the panel says how much came out of the document *before* the PDF is
 * built, which is also the moment a wrong format or an empty sheet is cheapest
 * to notice.
 */
export function describeDocument(document: SourceDocument): DocumentSummary {
    if (document.layout === "picture") {
        return { layout: "picture", units: 1, words: 0, tables: 0, images: 1 };
    }

    if (document.layout === "slides") {
        const shapes = document.slides.flatMap((slide) => slide.shapes);

        return {
            layout: "slides",
            units: document.slides.length,
            words: countWords(documentText(document)),
            tables: shapes.filter((shape) => shape.kind === "table").length,
            images: shapes.filter((shape) => shape.kind === "image").length,
        };
    }

    return {
        layout: "flow",
        units: document.blocks.length,
        words: countWords(documentText(document)),
        tables: document.blocks.filter((block) => block.kind === "table").length,
        images: document.blocks.filter((block) => block.kind === "image").length,
    };
}

function countWords(text: string): number {
    const trimmed = text.trim();

    return trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
}

/** True when a document carried anything the reader ought to be told about. */
export function hasNotes(notes: PdfConversionNotes): boolean {
    return (
        notes.droppedImageTypes.length > 0 ||
        notes.truncated.length > 0 ||
        notes.unsupportedScripts.length > 0 ||
        notes.strippedMdx.length > 0
    );
}
