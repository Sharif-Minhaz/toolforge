"use client";

import { useEffect, useRef, useState } from "react";

import { describeError, logEvent } from "@/modules/observability/domain/logger";

import { askForVolume, type SculptRefusal } from "../domain/sculpt-space";
import type { SculptRequest } from "../domain/sculpture";
import { encodeSquare } from "../domain/upload-image";
import type { Sculpture } from "../types";
import type { SculptWorkerRequest, SculptWorkerResponse } from "../workers/sculpt-worker";

/** Waking the sculptor, waiting for its answer, and making a surface of that. */
export type SculptPhase = "wake" | "shape" | "surface";

/** The last is this browser's own, and the rest are the sculptor's. */
export type SculptFailure = SculptRefusal | "surface_failed";

export type SculptRun =
    | { readonly status: "idle" }
    | { readonly status: "running"; readonly phase: SculptPhase; readonly seconds: number }
    | { readonly status: "failed"; readonly reason: SculptFailure };

const IDLE: SculptRun = { status: "idle" };

/** Asks the sculptor for a photo's shape and says how it is getting on. */
export function useSculptor() {
    const [run, setRun] = useState<SculptRun>(IDLE);
    const askingRef = useRef<AbortController | null>(null);
    const workerRef = useRef<Worker | null>(null);
    const clockRef = useRef<number | null>(null);

    function stop() {
        askingRef.current?.abort();
        askingRef.current = null;
        workerRef.current?.terminate();
        workerRef.current = null;

        if (clockRef.current !== null) {
            window.clearInterval(clockRef.current);
            clockRef.current = null;
        }
    }

    useEffect(
        () => () => {
            askingRef.current?.abort();
            workerRef.current?.terminate();

            if (clockRef.current !== null) {
                window.clearInterval(clockRef.current);
            }
        },
        [],
    );

    function fail(reason: SculptFailure, detail: string) {
        stop();
        setRun({ status: "failed", reason });
        logEvent("warn", "image_to_3d.sculpt_failed", { reason, detail });
    }

    function enter(phase: SculptPhase) {
        setRun((current) => (current.status === "running" ? { ...current, phase } : current));
    }

    /** Resolves when the worker has answered, and never once it has been stopped. */
    function findSurface(request: SculptWorkerRequest): Promise<SculptWorkerResponse> {
        return new Promise((resolve, reject) => {
            const worker = new Worker(new URL("../workers/sculpt-worker.ts", import.meta.url), {
                type: "module",
            });

            workerRef.current = worker;
            worker.addEventListener("message", ({ data }: MessageEvent<SculptWorkerResponse>) =>
                resolve(data),
            );
            worker.addEventListener("error", ({ message }) => reject(new Error(message)));
            worker.postMessage(request);
        });
    }

    async function start({ input, seen }: SculptRequest, onDone: (made: Sculpture) => void) {
        stop();

        const asking = new AbortController();

        askingRef.current = asking;
        setRun({ status: "running", phase: "shape", seconds: 0 });
        clockRef.current = window.setInterval(
            () =>
                setRun((current) =>
                    current.status === "running"
                        ? { ...current, seconds: current.seconds + 1 }
                        : current,
                ),
            1_000,
        );

        const picture = encodeSquare(input);

        if (picture === null) {
            fail("surface_failed", "the picture could not be written");

            return;
        }

        const answer = await askForVolume(picture, {
            request: (url, init) => fetch(url, { ...init, signal: asking.signal }),
            wait: (milliseconds) =>
                new Promise((resolve) => {
                    window.setTimeout(resolve, milliseconds);
                }),
            isCancelled: () => asking.signal.aborted,
            onPhase: enter,
        });

        // Cancelled, or a newer photo's run has taken over.
        if (asking.signal.aborted) {
            return;
        }

        if (!answer.ok) {
            fail(answer.reason, answer.detail);

            return;
        }

        enter("surface");

        try {
            const found = await findSurface({ volume: answer.volume, seen });

            if (!found.ok) {
                fail("surface_failed", found.detail);
            } else if (found.sculpture === null) {
                fail("no_shape", "the volume was empty");
            } else {
                stop();
                setRun(IDLE);
                onDone(found.sculpture);
            }
        } catch (caught) {
            fail("surface_failed", describeError(caught));
        }
    }

    function cancel() {
        stop();
        setRun(IDLE);
    }

    return { run, start, cancel } as const;
}
