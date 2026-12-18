import { describeError } from "@/modules/observability/domain/logger";
import type { CleanPage, CleanResult } from "../types";
import { cleanPhoto } from "../domain/clean";
import { matchLetters } from "../domain/match-letters";
import type { PhotoPixels } from "../domain/read-letters";
import type { LettersFound } from "../domain/relabel-page";

/**
 * Reading a photo runs here rather than on the main thread because it is one
 * uninterrupted computation of up to ten seconds on a dense page (measured on a
 * desktop; a phone is slower), and on the main thread nothing paints while it
 * runs, not even the word that says it is running.
 *
 * Only the two pure steps live here: cleaning the photo and matching its ink to
 * the words. Asking a recogniser or the AI for the words needs a canvas and
 * stays on the page.
 */

export type ReaderRequest =
    | { readonly key: number; readonly kind: "clean"; readonly pixels: PhotoPixels }
    | {
          readonly key: number;
          readonly kind: "match";
          readonly page: CleanPage;
          readonly transcript: string;
      };

export type ReaderResponse =
    | { readonly key: number; readonly kind: "clean"; readonly result: CleanResult }
    | { readonly key: number; readonly kind: "match"; readonly result: LettersFound }
    /** The reader threw: a defect, reported so the page can say so rather than wait forever. */
    | { readonly key: number; readonly kind: "failed"; readonly error: string };

/**
 * The minimal worker surface this file depends on, declared locally.
 * `DedicatedWorkerGlobalScope` lives in `lib.webworker`, which cannot be loaded
 * alongside `lib.dom` in one program.
 */
type WorkerScope = {
    postMessage(message: ReaderResponse, transfer: Transferable[]): void;
    addEventListener(type: "message", listener: (event: MessageEvent<ReaderRequest>) => void): void;
};

const scope = globalThis as unknown as WorkerScope;

/** The page's arrays go back without a copy; nothing here needs them again. */
const buffersOf = (page: CleanPage): Transferable[] => [page.data.buffer, page.labels.buffer];

scope.addEventListener("message", (event) => {
    const request = event.data;

    try {
        if (request.kind === "clean") {
            const result = cleanPhoto(request.pixels);

            scope.postMessage(
                { key: request.key, kind: "clean", result },
                result.ok ? buffersOf(result.page) : [],
            );

            return;
        }

        const result = matchLetters(request.page, request.transcript);

        scope.postMessage({ key: request.key, kind: "match", result }, buffersOf(result.page));
    } catch (caught) {
        scope.postMessage({ key: request.key, kind: "failed", error: describeError(caught) }, []);
    }
});
