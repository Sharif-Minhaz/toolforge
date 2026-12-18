"use client";

import { useEffect, useRef, useState } from "react";

import { describeError, logEvent } from "@/modules/observability/domain/logger";
import type { CleanPage, CleanResult } from "../types";
import { LOCAL_ENGINE, type PhotoPixels, type ReadEngine } from "../domain/read-letters";
import type { LettersFound } from "../domain/relabel-page";
import type { ReaderRequest, ReaderResponse } from "../workers/reader-worker";

type Waiting = {
    readonly settle: (response: ReaderResponse) => void;
    /** The same work on this thread, for when the worker dies with it. */
    readonly fallback: () => void;
};

/**
 * Reads photos in a worker, and on this thread only when there is no worker to
 * be had.
 *
 * Reading does not get faster in a worker; the tab stops freezing while it
 * runs, which on a dense page was ten seconds with nothing painted.
 *
 * The photo and the page are copied in rather than transferred: if the worker
 * dies halfway, the work is done again here, and that needs them intact. The
 * copy is a few megabytes, once per press. What comes back is transferred.
 */
export function useReadEngine(): ReadEngine {
    const workerRef = useRef<Worker | null>(null);
    /** Latched once a worker proves unusable, so it is not rebuilt for every photo. */
    const degradedRef = useRef(false);
    const waitingRef = useRef(new Map<number, Waiting>());
    const sequenceRef = useRef(0);

    useEffect(() => {
        const waiting = waitingRef.current;

        return () => {
            workerRef.current?.terminate();
            workerRef.current = null;
            waiting.clear();
        };
    }, []);

    /** Gives up on the worker and answers everything it still owed on this thread. */
    function degrade(reason: string) {
        logEvent("error", "handwriting.worker_failed", { error: reason });
        degradedRef.current = true;
        workerRef.current?.terminate();
        workerRef.current = null;

        const owed = [...waitingRef.current.values()];

        waitingRef.current.clear();
        owed.forEach(({ fallback }) => fallback());
    }

    function workerOrNull(): Worker | null {
        if (degradedRef.current) {
            return null;
        }

        if (workerRef.current !== null) {
            return workerRef.current;
        }

        try {
            const worker = new Worker(new URL("../workers/reader-worker.ts", import.meta.url), {
                type: "module",
            });

            worker.addEventListener("message", (event: MessageEvent<ReaderResponse>) => {
                const waiting = waitingRef.current.get(event.data.key);

                waitingRef.current.delete(event.data.key);
                waiting?.settle(event.data);
            });
            worker.addEventListener("error", (event) => degrade(event.message));
            workerRef.current = worker;

            return worker;
        } catch (caught) {
            degrade(describeError(caught));

            return null;
        }
    }

    /** Posts one request, or runs `local` when there is no worker. */
    function ask<T>(
        request: (key: number) => ReaderRequest,
        pick: (response: ReaderResponse) => T | null,
        local: () => Promise<T>,
    ): Promise<T> {
        const worker = workerOrNull();

        if (worker === null) {
            return local();
        }

        sequenceRef.current += 1;

        const key = sequenceRef.current;

        return new Promise<T>((resolve, reject) => {
            waitingRef.current.set(key, {
                settle: (response) => {
                    const answer = pick(response);

                    if (answer !== null) {
                        resolve(answer);
                    } else {
                        reject(
                            new Error(
                                response.kind === "failed" ? response.error : "unexpected answer",
                            ),
                        );
                    }
                },
                fallback: () => void local().then(resolve, reject),
            });
            worker.postMessage(request(key));
        });
    }

    // One engine for the life of the component: the functions read the refs, so
    // a photo read now and one read later share the worker.
    const [engine] = useState<ReadEngine>(() => ({
        clean: (pixels: PhotoPixels) =>
            ask<CleanResult>(
                (key) => ({ key, kind: "clean", pixels }),
                (response) => (response.kind === "clean" ? response.result : null),
                () => LOCAL_ENGINE.clean(pixels),
            ),
        match: (page: CleanPage, transcript: string) =>
            ask<LettersFound>(
                (key) => ({ key, kind: "match", page, transcript }),
                (response) => (response.kind === "match" ? response.result : null),
                () => LOCAL_ENGINE.match(page, transcript),
            ),
    }));

    return engine;
}
