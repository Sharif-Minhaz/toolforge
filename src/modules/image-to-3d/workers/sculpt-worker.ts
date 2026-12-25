import { sculpt } from "../domain/sculpture";
import type { Sculpture } from "../types";

/**
 * Finds the surface in the sculptor's answer, off the main thread: two seconds of arithmetic
 * over seven million corners.
 */

export type SculptWorkerRequest = {
    /** Gzip in base64, as it arrived. */
    readonly volume: string;
    readonly seen: Uint8Array;
};

export type SculptWorkerResponse =
    | { readonly ok: true; readonly sculpture: Sculpture | null }
    | { readonly ok: false; readonly detail: string };

/**
 * The minimal worker surface this file depends on, declared locally, because
 * `lib.webworker` cannot be loaded alongside `lib.dom` in one program.
 */
type WorkerScope = {
    postMessage(message: SculptWorkerResponse, transfer?: Transferable[]): void;
    addEventListener(
        type: "message",
        listener: (event: MessageEvent<SculptWorkerRequest>) => void,
    ): void;
};

const scope = globalThis as unknown as WorkerScope;

async function unpack(volume: string): Promise<Uint8Array> {
    const packed = Uint8Array.from(atob(volume), (character) => character.charCodeAt(0));
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"));

    return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function work({ volume, seen }: SculptWorkerRequest): Promise<void> {
    const sculpture = sculpt(await unpack(volume), seen);

    scope.postMessage(
        { ok: true, sculpture },
        Object.values(sculpture?.nets ?? {}).flatMap(({ positions, quads, colors }) =>
            [positions, quads, colors].map(({ buffer }) => buffer as ArrayBuffer),
        ),
    );
}

scope.addEventListener("message", ({ data }) => {
    work(data).catch((caught: unknown) => {
        scope.postMessage({
            ok: false,
            detail: caught instanceof Error ? caught.message : String(caught),
        });
    });
});
