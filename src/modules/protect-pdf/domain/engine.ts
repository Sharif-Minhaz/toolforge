/**
 * The one place QPDF is loaded and run.
 *
 * QPDF is the reference implementation of the PDF encryption handlers — the
 * library most command-line tooling shells out to — compiled to WebAssembly. It
 * writes real AES-128 and AES-256 and reads what other programs wrote, which is
 * the whole reason to depend on it rather than implement the handler here: the
 * output has to be opened by Acrobat, Preview, pdf.js and Poppler, none of which
 * will tell us what they disliked. See `docs/case-studies/protect-pdf.md`.
 *
 * **One instance, shared, runs queued.** The first design gave every run a fresh
 * module, so no document or password could outlive its run. It does not hold up:
 * under Bun, instantiating the module over and over fails — a trap, "out of
 * bounds memory access", after somewhere between twenty and forty instances and
 * at a different count each time. One instance, reused, runs a hundred and fifty
 * back to back without a fault. The privacy argument for a fresh one was thin in
 * any case: the document sits in the page's own memory regardless. What matters
 * is that each run's input and output are unlinked from the virtual file system
 * when it ends, and that an instance that ever traps is thrown away rather than
 * reused.
 */

import { withFreshStart } from "./retry";

/** The slice of the Emscripten runtime this wrapper touches. The package's own typings stop at `callMain`. */
type QpdfRuntime = {
    callMain(args: string[]): number;
    FS: {
        /** Wires the standard streams. Each callback receives one byte at a time, or `null` on a flush. */
        init(
            stdin: (() => number | null) | null,
            stdout: (byte: number | null) => void,
            stderr: (byte: number | null) => void,
        ): void;
        writeFile(path: string, data: Uint8Array): void;
        readFile(path: string): Uint8Array;
        unlink(path: string): void;
    };
};

type QpdfFactory = (options: {
    noInitialRun: boolean;
    /**
     * Leaves the standard streams unwired so `FS.init` can be called with our own.
     * This build ignores the usual `print` and `printErr` options and binds
     * `console.log` and `console.error` outright, so the only way to read what
     * QPDF said is to give its file system a device to write to.
     */
    noFSInit: boolean;
    /** What QPDF calls itself in its messages; otherwise it names the host process's script. */
    thisProgram: string;
    locateFile: () => string;
}) => Promise<QpdfRuntime>;

export const INPUT_PATH = "/input.pdf";
export const OUTPUT_PATH = "/output.pdf";

export type QpdfRun = {
    /** QPDF's own exit status: 0 success, 2 error, 3 success with warnings. */
    readonly exitCode: number;
    readonly stdout: string;
    readonly stderr: string;
    /** The output file, when the run was asked to write one and did. */
    readonly output: Uint8Array | null;
};

/**
 * Where the module's `.wasm` lives, as a URL the bundler can follow.
 *
 * `new URL(relative, import.meta.url)` is the form both Turbopack and Bun
 * understand: the bundler emits the file as a static asset and rewrites the URL,
 * and under `bun test` it is simply a `file:` URL the Node branch of the module
 * reads from disk. Written relative to this file rather than as a package
 * specifier, because a bundler resolves an asset URL as a path.
 */
function wasmUrl(): URL {
    return new URL(
        "../../../../node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm",
        import.meta.url,
    );
}

/**
 * Runs `qpdf` once over one input and returns what it said and wrote.
 *
 * Never throws for a refusal: QPDF reports a bad password, a damaged file and a
 * file that is not a PDF through its exit status and its messages, and
 * `Emscripten` turns a non-zero exit into a thrown `ExitStatus` that is caught
 * here and returned as a number. Anything else thrown — the module failing to
 * load at all — is a programmer or environment error and is left to throw.
 */
export async function runQpdf(
    input: Uint8Array,
    args: readonly string[],
    writesOutput: boolean,
    extraFiles: Readonly<Record<string, string>> = {},
): Promise<QpdfRun> {
    // One at a time: the instance has one set of standard streams, and two runs
    // writing to them at once would read each other's messages.
    const result = queue.then(() =>
        withFreshStart(() => runOnShared(input, args, writesOutput, extraFiles), resetEngine),
    );

    queue = result.then(
        () => undefined,
        () => undefined,
    );

    return result;
}

let queue: Promise<void> = Promise.resolve();

type Shared = {
    readonly runtime: QpdfRuntime;
    stdout: number[];
    stderr: number[];
};

let shared: Promise<Shared> | null = null;

/** Throws the shared instance away, so the next run builds a clean one. */
export function resetEngine(): void {
    shared = null;
}

async function createShared(): Promise<Shared> {
    const { default: createModule } = await import("@neslinesli93/qpdf-wasm");
    const instance: Shared = { runtime: null as unknown as QpdfRuntime, stdout: [], stderr: [] };

    const runtime = await (createModule as unknown as QpdfFactory)({
        noInitialRun: true,
        noFSInit: true,
        thisProgram: "qpdf",
        locateFile: () => wasmUrl().href,
    });

    runtime.FS.init(
        null,
        (byte) => {
            if (byte !== null) {
                instance.stdout.push(byte & 0xff);
            }
        },
        (byte) => {
            if (byte !== null) {
                instance.stderr.push(byte & 0xff);
            }
        },
    );

    return Object.assign(instance, { runtime });
}

async function runOnShared(
    input: Uint8Array,
    args: readonly string[],
    writesOutput: boolean,
    extraFiles: Readonly<Record<string, string>>,
): Promise<QpdfRun> {
    shared ??= createShared();

    let instance: Shared;

    try {
        instance = await shared;
    } catch (failure) {
        // A module that failed to load is not retried from a poisoned promise.
        shared = null;

        throw failure;
    }

    const { runtime } = instance;

    instance.stdout = [];
    instance.stderr = [];

    try {
        runtime.FS.writeFile(INPUT_PATH, input);

        for (const [path, contents] of Object.entries(extraFiles)) {
            runtime.FS.writeFile(path, new TextEncoder().encode(contents));
        }

        let exitCode: number;

        // In a Node host this build sets `process.exitCode` to QPDF's status
        // before throwing, and it ignores a `quit` override. Left alone, one
        // refused password would fail the test runner or server hosting it.
        const hostExitCode = typeof process === "undefined" ? undefined : process.exitCode;

        try {
            exitCode = runtime.callMain([...args]);
        } catch (thrown) {
            exitCode = exitStatusOf(thrown);
        } finally {
            if (typeof process !== "undefined") {
                // Bun ignores `undefined` here, and an unset code means 0 anyway.
                process.exitCode = hostExitCode ?? 0;
            }
        }

        let output: Uint8Array | null = null;

        if (writesOutput && (exitCode === 0 || exitCode === 3)) {
            try {
                output = runtime.FS.readFile(OUTPUT_PATH);
            } catch {
                output = null;
            }
        }

        const decoder = new TextDecoder();

        return {
            exitCode,
            stdout: decoder.decode(new Uint8Array(instance.stdout)).trim(),
            stderr: decoder.decode(new Uint8Array(instance.stderr)).trim(),
            output,
        };
    } catch (fault) {
        // A trap leaves the instance in an unknown state; the next run starts clean.
        shared = null;

        throw fault;
    } finally {
        for (const path of [INPUT_PATH, OUTPUT_PATH, ...Object.keys(extraFiles)]) {
            try {
                runtime.FS.unlink(path);
            } catch {
                // Not there: the run never wrote it.
            }
        }
    }
}

/**
 * Emscripten ends a run by throwing an `ExitStatus` that carries the program's
 * exit code. That, and only that, is a result. Anything else — a wasm trap, an
 * out-of-memory — is a fault in the environment and is rethrown: turning it
 * into "exit status 2" would report a crashed engine as a refused password.
 */
function exitStatusOf(thrown: unknown): number {
    if (
        typeof thrown === "object" &&
        thrown !== null &&
        "name" in thrown &&
        thrown.name === "ExitStatus" &&
        "status" in thrown &&
        typeof thrown.status === "number"
    ) {
        return thrown.status;
    }

    throw thrown;
}
