import {
    AES128_PASSWORD_CHARACTERS,
    AES256_PASSWORD_BYTES,
    GENERATED_OWNER_LENGTH,
    OWNER_ALPHABET,
} from "./constants";
import type { ProtectAlgorithm, ProtectFailureReason } from "../types";

/** A half of a surrogate pair standing alone: `TextEncoder` would turn it into U+FFFD and key the cipher with a character nobody typed. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * Whether a password can be written under an algorithm and still open the file.
 * Returns the reason it cannot, or `null`.
 *
 * Every refusal here is one QPDF would not make: it writes all of them, silently.
 * A long AES-256 password and any non-ASCII AES-128 password each produce a file
 * that no reader opens, and a long AES-128 password produces one whose tail is
 * ignored. Each limit was found by writing the file and trying to open it with
 * three independent readers; the tool refuses the cases where the file would be
 * worse than no file.
 */
export function checkPassword(
    password: string,
    algorithm: ProtectAlgorithm,
): ProtectFailureReason | null {
    if (password.length === 0) {
        return "password_empty";
    }

    if (LONE_SURROGATE.test(password)) {
        return "password_malformed";
    }

    if (algorithm === "aes256") {
        return new TextEncoder().encode(password).length > AES256_PASSWORD_BYTES
            ? "password_too_long"
            : null;
    }

    // AES-128 keys the password as single bytes, and what a non-ASCII character
    // becomes is not something the readers agree on: QPDF, Poppler and
    // Ghostscript each fail to open a file written with `café`. All printable
    // ASCII is safe, so that is the whole of what is accepted.
    for (const character of password) {
        const code = character.codePointAt(0) ?? 0;

        if (code < 0x20 || code > 0x7e) {
            return "password_not_ascii";
        }
    }

    return password.length > AES128_PASSWORD_CHARACTERS ? "password_too_long" : null;
}

/**
 * An owner password for the reader, written in a restricted alphabet and drawn
 * without bias.
 *
 * `random` is injected — `crypto.getRandomValues` in the page, a fixed stream in
 * a test — so nothing here reads entropy on its own. Bytes at or above the
 * largest multiple of the alphabet size are thrown away and redrawn: taking
 * `byte % 55` directly would make the first characters of the alphabet slightly
 * likelier than the last.
 */
export function generateOwnerPassword(
    random: (length: number) => Uint8Array,
    length = GENERATED_OWNER_LENGTH,
): string {
    const limit = 256 - (256 % OWNER_ALPHABET.length);
    let password = "";

    while (password.length < length) {
        for (const byte of random(length * 2)) {
            if (byte < limit && password.length < length) {
                password += OWNER_ALPHABET[byte % OWNER_ALPHABET.length];
            }
        }
    }

    return password;
}
