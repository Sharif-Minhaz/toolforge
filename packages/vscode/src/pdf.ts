import { buildOutputFilename } from "@/modules/protect-pdf/domain/filenames";
import { protectPdf } from "@/modules/protect-pdf/domain/protect";
import type { PermissionKey, ProtectFailureReason } from "@/modules/protect-pdf/types";

import { decodeBase64, type OutputPlan } from "./core/output";
import type { WebviewMessage } from "./core/messages";

/**
 * Protect PDF runs here, in the extension host, not in the page.
 *
 * The page can run QPDF's WebAssembly too, but loading a `.wasm` there needs a
 * looser content security policy for the whole Workbench, and the host already
 * runs it (the spike showed it loads in plain Node). The page sends the document
 * and the passwords; the finished file comes back as a result to save.
 */

type ProtectMessage = Extract<WebviewMessage, { type: "protectPdf" }>;

/** What each named refusal means, in words for the reader. The domain keeps the names. */
export const PROTECT_REASON_TEXT: Readonly<Record<ProtectFailureReason, string>> = {
    password_empty: "Enter a password.",
    password_too_long: "That password is too long for this cipher.",
    password_not_ascii: "AES-128 passwords can only use plain ASCII characters.",
    password_malformed: "That password contains text a cipher cannot use.",
    owner_same_as_user: "The owner password must differ from the open password.",
    invalid_password: "That current password does not open the file.",
    password_required: "This PDF is already protected. Enter its current password.",
    not_a_pdf: "That file is not a PDF.",
    unreadable: "That PDF could not be read.",
    too_large: "That PDF is over 50 MB.",
    verification_failed: "The protected file did not open with its password, so it was not saved.",
    engine_failed: "The PDF engine failed. Try again.",
};

export async function protectFromPage(
    message: ProtectMessage,
    random: (length: number) => Uint8Array = (length) =>
        crypto.getRandomValues(new Uint8Array(length)),
): Promise<OutputPlan> {
    const permissions = message.permissions as Record<PermissionKey, boolean>;
    const result = await protectPdf(
        decodeBase64(message.pdfBase64),
        {
            currentPassword: message.currentPassword === "" ? null : message.currentPassword,
            password: message.password,
            algorithm: message.algorithm,
            restrict: message.restrict,
            permissions,
            ownerPassword: message.ownerPassword === "" ? null : message.ownerPassword,
        },
        random,
    );

    if (!result.ok) {
        return {
            kind: "refusal",
            reason: result.reason,
            summary: PROTECT_REASON_TEXT[result.reason],
        };
    }

    const chosenForReader =
        result.restricted && (message.ownerPassword === null || message.ownerPassword === "");

    return {
        kind: "file",
        bytes: result.bytes,
        filename: buildOutputFilename(message.filename),
        mime: "application/pdf",
        summary: `Protected with ${result.algorithm === "aes256" ? "AES-256" : "AES-128"}, and re-opened with the password to check it.`,
        ...(chosenForReader
            ? {
                  note: `Owner password (shown once, nothing else can recover it): ${result.ownerPassword}`,
              }
            : {}),
    };
}
