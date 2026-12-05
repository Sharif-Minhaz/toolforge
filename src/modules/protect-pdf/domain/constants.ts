import type { PermissionKey, Permissions, ProtectAlgorithm } from "../types";

/**
 * The largest PDF opened. The file is read into memory, copied into the engine's
 * own memory, written out again and held a third time as the result, so this is
 * a ceiling on a few multiples of itself rather than on the file.
 */
export const MAX_PDF_BYTES = 50 * 1_024 * 1_024;

/**
 * What each cipher can actually key, measured the way the cipher measures it —
 * and both were found by trying rather than read.
 *
 * AES-256 uses at most **127 bytes of UTF-8**. QPDF accepts a longer password
 * without a murmur, writes the file, and the file then opens with no version of
 * that password: not the whole thing, not the first 127. A document locked for
 * good by a typed sentence. `AES256_PASSWORD_BYTES` is the last length that
 * round-trips.
 *
 * AES-128 uses the first **32 bytes** and ignores the rest, so a longer password
 * is not stronger — the file opens with its first 32 characters, whatever
 * follows. Refusing it is more honest than letting a reader believe the tail
 * counts. It is also ASCII only: QPDF writes `café` without a warning and then
 * no reader — QPDF itself, Poppler or Ghostscript — opens the file.
 */
export const AES256_PASSWORD_BYTES = 127;
export const AES128_PASSWORD_CHARACTERS = 32;

/** The longest password of an algorithm, for the message that names the limit. */
export const PASSWORD_LIMITS: Record<ProtectAlgorithm, number> = {
    aes256: AES256_PASSWORD_BYTES,
    aes128: AES128_PASSWORD_CHARACTERS,
};

/** The length of an owner password the tool chooses. Long enough that nobody will ever type it, which is the point. */
export const GENERATED_OWNER_LENGTH = 24;

/**
 * What the owner password is written in when the tool chooses it: letters and
 * digits with the look-alikes (`0 O 1 l I`) left out, because it is shown once
 * and may be copied by hand.
 */
export const OWNER_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** Everything allowed: what a new file starts as, and what an unrestricted protection writes. */
export const ALL_ALLOWED: Permissions = {
    print: true,
    printHighQuality: true,
    copy: true,
    edit: true,
    annotate: true,
    forms: true,
    assemble: true,
    accessibility: true,
};

/** The permissions a reader can switch off. Accessibility is not among them: see `types`. */
export const RESTRICTABLE: readonly PermissionKey[] = [
    "print",
    "printHighQuality",
    "copy",
    "edit",
    "annotate",
    "forms",
    "assemble",
];
