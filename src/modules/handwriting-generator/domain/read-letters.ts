import { describeError } from "@/modules/observability/domain/logger";
import { withOcrWorker } from "@/modules/tools/domain/ocr-engine";
import type { OcrProgress } from "@/modules/tools/types/ocr";
import type {
    AiReadResult,
    CleanPage,
    CleanResult,
    Letter,
    ReadFailureReason,
    WritingLanguage,
} from "../types";
import { cleanPhoto } from "./clean";
import { MIN_CONFIDENCE } from "./constants";
import { matchLetters } from "./match-letters";
import { pictureForAi, pictureForRecogniser } from "./page-picture";
import { withoutSpecks } from "./speck";
import { NOT_ONLY_WRITING, strayInkShare, trustedInPoorRead } from "./photo-yield";
import { SIDEWAYS_RATIO, sidewaysRatio } from "./tilt";
import type { LettersFound } from "./relabel-page";

export type LettersRead =
    | {
          readonly ok: true;
          readonly page: CleanPage;
          readonly letters: readonly Letter[];
          /** What was read off the photo, for the reader to correct. `null` when the words were given. */
          readonly draft: string | null;
          /** Whether the rows run up and down the photo rather than across it. */
          readonly sideways: boolean;
          /** Whether much of the ink is something other than writing: the desk, a binder, a drawing. */
          readonly notOnlyWriting: boolean;
      }
    | { readonly ok: false; readonly reason: ReadFailureReason; readonly detail?: string };

/** Sends the writing to the AI reader and brings back its words. */
export type AskAi = (picture: Blob) => Promise<AiReadResult>;

/** A photo's pixels, as `ImageData` holds them. */
export type PhotoPixels = {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;
};

/**
 * The two steps of reading that cost seconds on a dense page and need nothing
 * but arrays: cleaning the photo, and matching its ink to the words. Injected so
 * the page can run them in a worker, where they cannot freeze the tab.
 */
export type ReadEngine = {
    readonly clean: (pixels: PhotoPixels) => Promise<CleanResult>;
    readonly match: (page: CleanPage, transcript: string) => Promise<LettersFound>;
};

/** Both steps on the calling thread: for tests, and where no worker can be had. */
export const LOCAL_ENGINE: ReadEngine = {
    clean: async (pixels) => cleanPhoto(pixels),
    match: async (page, transcript) => matchLetters(page, transcript),
};

type ReadOptions = {
    /** What the photo says. Empty asks a recogniser instead. */
    readonly transcript: string;
    readonly language: WritingLanguage;
    /** Reads an unknown photo in place of the recogniser in this tab. */
    readonly askAi?: AskAi;
    readonly onProgress?: (progress: OcrProgress) => void;
    readonly signal?: AbortSignal;
    readonly engine?: ReadEngine;
};

type DraftRead =
    | { readonly ok: true; readonly text: string }
    | { readonly ok: false; readonly reason: ReadFailureReason; readonly detail?: string };

/**
 * The words of a recognised Bangla page that can be in it. English is loaded
 * beside Bangla, and it reads a Bangla stroke it cannot place as an `a` or a `7`.
 */
export function tidyBangla(text: string): string {
    return text
        .split("\n")
        .map((line) =>
            line
                .split(/\s+/u)
                .filter((word) => /\p{Script=Bengali}/u.test(word) && !/[A-Za-z0-9]/.test(word))
                .join(" "),
        )
        .filter((line) => line !== "")
        .join("\n");
}

async function draftFromAi(page: CleanPage, askAi: AskAi): Promise<DraftRead> {
    const picture = await pictureForAi(page);

    return picture === null
        ? { ok: false, reason: "recognition_failed", detail: "no canvas" }
        : askAi(picture);
}

async function draftFromRecogniser(
    page: CleanPage,
    { language, onProgress, signal }: ReadOptions,
): Promise<DraftRead> {
    const picture = await pictureForRecogniser(page, language);

    if (picture === null) {
        return { ok: false, reason: "recognition_failed", detail: "no canvas" };
    }

    let text = "";
    let confidence = 0;
    const failure = await withOcrWorker(language, { onProgress, signal }, async (worker) => {
        const { PSM } = await import("tesseract.js");

        // One block of text. Left to look for columns, it takes joined writing
        // for a drawing and reads nothing at all.
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });

        const { data } = await worker.recognize(picture, {}, { text: true });

        text = data.text.trim();
        confidence = data.confidence;
    }).catch((caught: unknown) => ({
        ok: false as const,
        reason: "recognition_failed" as const,
        detail: describeError(caught),
    }));

    if (failure !== null) {
        return failure;
    }

    const draft = language === "ben" ? tidyBangla(text) : text;

    // A page written with guesses looks like somebody else's mistakes in the
    // reader's hand, so a poor reading is refused and the words are asked for.
    return confidence < MIN_CONFIDENCE || draft === ""
        ? { ok: false, reason: "unreadable", detail: `confidence ${confidence}` }
        : { ok: true, text: draft };
}

/**
 * Finds every letter in a photo and says which it is.
 *
 * With a transcript nothing has to read the photo: matching the reader's own
 * words to the shapes is more reliable than reading handwriting, and needs no
 * download. Without one the words come from a recogniser, and are matched to the
 * ink the same way: the match survives a wrong letter here and there, and cuts
 * joined writing far better than a recogniser's own letter boxes do.
 */
export async function readLetters(pixels: PhotoPixels, options: ReadOptions): Promise<LettersRead> {
    const engine = options.engine ?? LOCAL_ENGINE;
    const cleaned = await engine.clean(pixels);

    if (!cleaned.ok) {
        return cleaned;
    }

    const { page } = cleaned;
    // One pass over the ink. Said, not acted on: a page of a few short lines
    // can look either way, and the reader can see which it is.
    const sideways =
        sidewaysRatio(page.data, page.width, page.height, page.stroke) > SIDEWAYS_RATIO;
    const notOnlyWriting = strayInkShare(page) > NOT_ONLY_WRITING;
    const given = options.transcript.trim() !== "";
    const words: DraftRead = given
        ? { ok: true, text: options.transcript }
        : options.askAi === undefined
          ? await draftFromRecogniser(page, options)
          : await draftFromAi(page, options.askAi);

    if (!words.ok) {
        return words;
    }

    const matched = await engine.match(page, words.text);

    if (matched.letters.length === 0) {
        return given
            ? { ok: false, reason: "no_letters" }
            : { ok: false, reason: "unreadable", detail: "no words matched" };
    }

    return {
        ok: true,
        page: matched.page,
        letters: trustedInPoorRead(withoutSpecks(matched.page, matched.letters)),
        draft: given ? null : words.text,
        sideways,
        notOnlyWriting,
    };
}
