import { ALL_ALLOWED } from "./constants";
import type {
    EncryptionAlgorithm,
    EncryptionInfo,
    PermissionKey,
    Permissions,
    ProtectFailureReason,
} from "../types";

/**
 * Which line of `qpdf --show-encryption` is which permission. Found by denying
 * each one alone and reading what changed, not from the manual: `modify
 * anything` is derived (it goes off when any of the three modify bits does) and
 * is deliberately not read.
 */
const PERMISSION_LINES: Readonly<Record<PermissionKey, string>> = {
    print: "print low resolution",
    printHighQuality: "print high resolution",
    copy: "extract for any purpose",
    edit: "modify other",
    annotate: "modify annotations",
    forms: "modify forms",
    assemble: "modify document assembly",
    accessibility: "extract for accessibility",
};

const STREAM_METHODS: Readonly<Record<string, EncryptionAlgorithm>> = {
    AESv3: "aes256",
    AESv2: "aes128",
    RC4: "rc4-128",
};

/**
 * Reads QPDF's description of a file's encryption.
 *
 * The report is a list of `label: value` lines, with a stream method that names
 * the cipher. An absent line is read as allowed, so a QPDF that one day adds or
 * drops a row shows a permission as granted rather than refusing to read the file
 * — and the test that holds these strings to the pinned QPDF is what tells a
 * maintainer the vocabulary moved.
 */
export function parseEncryptionReport(report: string): EncryptionInfo {
    if (/^\s*File is not encrypted/m.test(report)) {
        return { encrypted: false };
    }

    const permissions: Record<PermissionKey, boolean> = { ...ALL_ALLOWED };

    for (const [key, label] of Object.entries(PERMISSION_LINES) as [PermissionKey, string][]) {
        const line = new RegExp(`^${label}: (allowed|not allowed)\\s*$`, "m").exec(report);

        if (line !== null) {
            permissions[key] = line[1] === "allowed";
        }
    }

    const method = /^stream encryption method: (\S+)/m.exec(report)?.[1] ?? "";
    const revision = Number(/^R = (\d+)/m.exec(report)?.[1] ?? "0");
    let algorithm: EncryptionAlgorithm = STREAM_METHODS[method] ?? "unknown";

    if (algorithm === "rc4-128" && revision === 2) {
        algorithm = "rc4-40";
    }

    return { encrypted: true, algorithm, permissions: permissions as Permissions };
}

/**
 * What QPDF's complaint means. By its words, because that is all it gives: an
 * exit status of 2 covers a wrong password, a file that is not a PDF and a file
 * too damaged to read alike. The three phrases are held to the pinned QPDF by a
 * test, so an upgrade that rewords one fails loudly rather than reclassifying
 * every wrong password as a damaged file.
 */
export function classifyFailure(stderr: string, hadPassword: boolean): ProtectFailureReason {
    if (/invalid password/i.test(stderr)) {
        return hadPassword ? "invalid_password" : "password_required";
    }

    if (/can't find PDF header/i.test(stderr)) {
        return "not_a_pdf";
    }

    return "unreadable";
}
