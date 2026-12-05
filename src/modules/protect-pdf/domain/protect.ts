import { MAX_PDF_BYTES } from "./constants";
import { resetEngine, runQpdf, type QpdfRun } from "./engine";
import { classifyFailure, parseEncryptionReport } from "./inspect";
import { buildEncryptJob, buildInspectJob, JOB_PATH } from "./job";
import { checkPassword, generateOwnerPassword } from "./password";
import type { InspectResult, ProtectRequest, ProtectResult } from "../types";

/** How many times a file that fails its check is written again before it is refused. */
const ATTEMPTS = 3;

/**
 * What runs QPDF. The real engine by default; a test hands in one that
 * misbehaves, which is the only way to reach the guard against a file that
 * does not open, now that the password rules keep the real one from writing it.
 */
export type QpdfRunner = (
    input: Uint8Array,
    args: readonly string[],
    writesOutput: boolean,
    extraFiles?: Readonly<Record<string, string>>,
) => Promise<QpdfRun>;

/**
 * Whether a file is encrypted, and how, opening it with a password if one is
 * given.
 *
 * `ok: false` with `password_required` is not an error to show — it is the
 * answer "this file is encrypted and needs its password", and the page turns it
 * into the Current password step.
 */
export async function inspectPdf(
    bytes: Uint8Array,
    password: string | null,
    run: QpdfRunner = runQpdf,
): Promise<InspectResult> {
    if (bytes.length > MAX_PDF_BYTES) {
        return { ok: false, reason: "too_large" };
    }

    let result: QpdfRun;

    try {
        result = await run(bytes, [`--job-json-file=${JOB_PATH}`], false, {
            [JOB_PATH]: buildInspectJob(password),
        });
    } catch {
        // The engine trapped on every attempt: see `withFreshStart`.
        return { ok: false, reason: "engine_failed" };
    }

    if (result.exitCode === 0 || result.exitCode === 3) {
        return { ok: true, info: parseEncryptionReport(result.stdout) };
    }

    return { ok: false, reason: classifyFailure(result.stderr, password !== null) };
}

/**
 * Writes the file under a new password — and then opens what it wrote.
 *
 * The second step is the point. QPDF will write a file that no password opens
 * (an AES-256 password over 127 bytes), and says nothing; a tool that handed
 * that over would have destroyed the reader's document with a success message.
 * Every output is therefore re-opened with the password it was written under
 * before it is returned, and a file that does not open is refused as
 * `verification_failed` and never leaves this function. When the permissions are
 * restricted, the owner password is checked the same way, because it is the only
 * thing that can change them again.
 *
 * `random` is injected for the owner password this chooses when none was given,
 * and `run` so a test can hand it an engine that misbehaves.
 */
export async function protectPdf(
    bytes: Uint8Array,
    request: ProtectRequest,
    random: (length: number) => Uint8Array,
    run: QpdfRunner = runQpdf,
): Promise<ProtectResult> {
    if (bytes.length > MAX_PDF_BYTES) {
        return { ok: false, reason: "too_large" };
    }

    const refusal = checkPassword(request.password, request.algorithm);

    if (refusal !== null) {
        return { ok: false, reason: refusal };
    }

    const restricted = request.restrict;
    let ownerPassword = request.password;

    if (restricted) {
        ownerPassword = request.ownerPassword ?? generateOwnerPassword(random);

        const ownerRefusal = checkPassword(ownerPassword, request.algorithm);

        if (ownerRefusal !== null) {
            return { ok: false, reason: ownerRefusal };
        }

        if (ownerPassword === request.password) {
            return { ok: false, reason: "owner_same_as_user" };
        }
    }

    const job = buildEncryptJob({
        currentPassword: request.currentPassword,
        userPassword: request.password,
        ownerPassword,
        algorithm: request.algorithm,
        permissions: request.permissions,
    });

    // The engine is measured to write a bad file now and then under one
    // JavaScript engine, so a file that fails its check is written again from a
    // clean instance. Only after every attempt has failed is the file refused.
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
        let written: QpdfRun;

        try {
            written = await run(bytes, [`--job-json-file=${JOB_PATH}`], true, {
                [JOB_PATH]: job,
            });
        } catch {
            return { ok: false, reason: "engine_failed" };
        }

        if (written.output === null) {
            return {
                ok: false,
                reason: classifyFailure(written.stderr, request.currentPassword !== null),
            };
        }

        const opensAsUser = await inspectPdf(written.output, request.password, run);
        const opensAsOwner = restricted
            ? await inspectPdf(written.output, ownerPassword, run)
            : opensAsUser;

        if (opensAsUser.ok && opensAsOwner.ok && opensAsUser.info.encrypted) {
            return {
                ok: true,
                bytes: written.output,
                algorithm: request.algorithm,
                ownerPassword,
                restricted,
            };
        }

        resetEngine();
    }

    return { ok: false, reason: "verification_failed" };
}
