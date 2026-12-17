import type { Worker } from "tesseract.js";

import { describeError, logEvent } from "@/modules/observability/domain/logger";
import type { OcrEngineFailure, OcrLanguage, OcrProgress } from "../types/ocr";
import { rememberFetchedLanguage } from "./ocr-language-memory";
import { tesseractLanguages } from "./ocr-languages";
import { readOcrProgress, StallError, watchStall } from "./ocr-progress";

/**
 * Longest silence from the engine before a run fails. Tesseract reports
 * progress while it reads, but not while it downloads: the engine is one
 * 3.9 MB file with no progress events in between, which is 80 seconds on a
 * slow mobile connection. A worker that crashed, or a language file that never
 * arrived, settles nothing at all — this is what turns that into an answer.
 */
export const OCR_STALL_MS = 120_000;

type OcrRunOptions = {
    readonly onProgress?: (progress: OcrProgress) => void;
    /** Aborting terminates the worker; what follows is a failure to ignore. */
    readonly signal?: AbortSignal;
};

/**
 * Starts one Tesseract worker, lends it to `work`, and always terminates it.
 *
 * The engine (WebAssembly in a web worker) and its language data come from
 * jsDelivr on first use and are cached in IndexedDB after. `work` calls `alive`
 * between pictures so a long batch is not mistaken for a stall.
 */
export async function withOcrWorker(
    language: OcrLanguage,
    { onProgress, signal }: OcrRunOptions,
    work: (worker: Worker, alive: () => void) => Promise<void>,
): Promise<OcrEngineFailure | null> {
    let worker: Worker | undefined;
    const stop = () => void worker?.terminate();

    signal?.addEventListener("abort", stop, { once: true });

    try {
        await watchStall(OCR_STALL_MS, async (alive) => {
            const { createWorker, OEM } = await import("tesseract.js");

            // `createWorker` never settles when the engine or a language file
            // fails to load — `errorHandler` is the only thing told.
            const started = await new Promise<Worker>((resolve, reject) => {
                createWorker([...tesseractLanguages(language)], OEM.LSTM_ONLY, {
                    logger: (message) => {
                        alive();
                        onProgress?.(readOcrProgress(message));
                    },
                    errorHandler: (error: unknown) =>
                        reject(error instanceof Error ? error : new Error(String(error))),
                }).then(resolve, reject);
            });

            worker = started;
            // A started worker has the engine and every language file it asked
            // for, so this is the moment they are known to be on the device.
            rememberFetchedLanguage(language);

            await work(started, alive);
        });

        return null;
    } catch (caught: unknown) {
        const reason =
            caught instanceof StallError
                ? "stalled"
                : worker === undefined
                  ? "engine_unavailable"
                  : "recognition_failed";

        return { ok: false, reason, detail: describeError(caught) };
    } finally {
        signal?.removeEventListener("abort", stop);
        await worker?.terminate().catch((caught: unknown) => {
            logEvent("warn", "ocr.terminate_failed", { error: describeError(caught) });
        });
    }
}
