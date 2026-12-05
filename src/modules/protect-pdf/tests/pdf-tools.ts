import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Poppler, as a witness that is not us.
 *
 * `pdfinfo` and `pdftotext` are an independent implementation of the PDF
 * encryption handlers. If QPDF wrote a file and our own parser agreed it was fine,
 * that proves a program agrees with itself; Poppler opening it — or refusing the
 * wrong password — proves the file is a PDF. The tests that use it skip where
 * Poppler is not installed, and say so.
 */
export function popplerAvailable(): boolean {
    return spawnSync("pdfinfo", ["-v"]).error === undefined;
}

type Poppler = { readonly status: number; readonly stdout: string };

export function withPdfOnDisk<T>(bytes: Uint8Array, inspect: (path: string) => T): T {
    const directory = mkdtempSync(join(tmpdir(), "protect-pdf-"));

    try {
        const path = join(directory, "file.pdf");

        writeFileSync(path, bytes);

        return inspect(path);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}

function run(command: string, args: string[]): Poppler {
    const result = spawnSync(command, args, { encoding: "utf8" });

    return { status: result.status ?? -1, stdout: result.stdout ?? "" };
}

/** `pdfinfo`, with the owner or user password if given. */
export function pdfinfo(path: string, password?: { user?: string; owner?: string }): Poppler {
    const args = [
        ...(password?.user === undefined ? [] : ["-upw", password.user]),
        ...(password?.owner === undefined ? [] : ["-opw", password.owner]),
        path,
    ];

    return run("pdfinfo", args);
}

/** `pdftotext`, writing to standard output. */
export function pdftotext(path: string, userPassword?: string): Poppler {
    return run("pdftotext", [
        ...(userPassword === undefined ? [] : ["-upw", userPassword]),
        path,
        "-",
    ]);
}

/** Ghostscript: a second independent reader, and one that takes a password of any length. */
export function ghostscriptAvailable(): boolean {
    return spawnSync("gs", ["--version"]).error === undefined;
}

/**
 * The text Ghostscript finds, or an empty string when it could not open the file.
 * Used where Poppler cannot help: its command-line tools keep `-upw` in a
 * 32-byte buffer, so a longer password fails there whatever it is.
 */
export function ghostscriptText(path: string, password: string): string {
    const result = spawnSync(
        "gs",
        [
            "-q",
            "-dNOPAUSE",
            "-dBATCH",
            "-sDEVICE=txtwrite",
            `-sPDFPassword=${password}`,
            "-o",
            "-",
            path,
        ],
        // An empty stdin: given a wrong password Ghostscript asks for another one
        // and would wait for an answer that never comes.
        { encoding: "utf8", input: "", timeout: 20_000 },
    );

    return result.status === 0 ? (result.stdout ?? "") : "";
}
