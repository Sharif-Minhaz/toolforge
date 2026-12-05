import { INPUT_PATH, OUTPUT_PATH } from "./engine";
import type { PermissionKey, Permissions, ProtectAlgorithm } from "../types";

/**
 * Where the job file is written in the engine's virtual file system.
 */
export const JOB_PATH = "/job.json";

/**
 * QPDF's own job description, as JSON.
 *
 * The command line has no safe way to carry a password. A password beginning
 * `-` is read as an option (`-dash`, `--help`), one beginning `@` as the name of
 * an arguments file, and `--` ends the encryption options early. The JSON form
 * passes every password as a string value and nothing else, so the odd ones —
 * those, spaces, quotes, backslashes, Bangla — all round-trip. The passwords
 * never become part of a process argument list either.
 */
type KeyOptions = Record<string, string>;

/**
 * Only what is *denied* is written; QPDF's default is to allow. `print` has
 * three states, not two: nothing, low resolution only, or full — so it is the
 * pair of print permissions together that decides it.
 */
export function restrictions(permissions: Permissions): KeyOptions {
    const options: KeyOptions = {};

    if (!permissions.print) {
        options.print = "none";
    } else if (!permissions.printHighQuality) {
        options.print = "low";
    }

    const denied: Record<
        Exclude<PermissionKey, "print" | "printHighQuality" | "accessibility">,
        string
    > = {
        copy: "extract",
        edit: "modifyOther",
        annotate: "annotate",
        forms: "form",
        assemble: "assemble",
    };

    for (const [permission, option] of Object.entries(denied)) {
        if (!permissions[permission as keyof typeof denied]) {
            options[option] = "n";
        }
    }

    return options;
}

export type EncryptJob = {
    readonly currentPassword: string | null;
    readonly userPassword: string;
    readonly ownerPassword: string;
    readonly algorithm: ProtectAlgorithm;
    readonly permissions: Permissions;
};

/** The JSON that makes QPDF write the encrypted file. */
export function buildEncryptJob(job: EncryptJob): string {
    const keyOptions: KeyOptions = restrictions(job.permissions);
    const encrypt =
        job.algorithm === "aes256"
            ? { "256bit": keyOptions }
            : // AES with a 128-bit key is opt-in: QPDF's own default for 128 is RC4.
              { "128bit": { ...keyOptions, useAes: "y" } };

    return JSON.stringify({
        inputFile: INPUT_PATH,
        outputFile: OUTPUT_PATH,
        ...(job.currentPassword === null ? {} : { password: job.currentPassword }),
        encrypt: { userPassword: job.userPassword, ownerPassword: job.ownerPassword, ...encrypt },
    });
}

/** The JSON that makes QPDF describe a file's encryption, opening it with a password if given. */
export function buildInspectJob(password: string | null): string {
    return JSON.stringify({
        inputFile: INPUT_PATH,
        ...(password === null ? {} : { password }),
        showEncryption: "",
    });
}
