import type { Span } from "./span";

/**
 * File names that look like an address: `logo@2x.png` is a retina image, not a
 * mailbox. The domain part would parse (`2x.png`), so the extension is what
 * gives it away.
 */
const FILE_EXTENSIONS = new Set([
    "png",
    "jpg",
    "jpeg",
    "gif",
    "svg",
    "webp",
    "avif",
    "bmp",
    "ico",
    "css",
    "js",
    "mjs",
    "ts",
    "json",
]);

/**
 * A pragmatic address, not the whole of RFC 5322. The local part is letters,
 * digits and `. _ % + -`; the domain is dot-separated labels ending in a
 * top-level domain of letters (or punycode). Unicode letters are accepted on
 * both sides, so `user@bangla-ডোমেইন.বাংলা` is found. Combining marks are letters
 * for this purpose: Bangla vowel signs and the anusvara are `\p{M}`, not `\p{L}`,
 * and a pattern that left them out would reject every Bangla word.
 *
 * The lookbehind stops a match starting in the middle of a longer token, and
 * the top-level domain being letters-only is what makes a trailing full stop or
 * comma fall outside the match without any trimming.
 */
const EMAIL =
    /(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]{1,64}@(?:[\p{L}\p{M}\p{N}](?:[\p{L}\p{M}\p{N}-]{0,61}[\p{L}\p{M}\p{N}])?\.)+(?:[\p{L}\p{M}]{2,63}|xn--[a-z0-9-]{2,59})(?![\p{L}\p{M}\p{N}@-])/giu;

export type EmailMatch = Span & { readonly normalized: string };

/**
 * What a mailbox may begin with. Not `+`, `-`, `=` or `@`: no real address does,
 * and an address that did would be a formula the moment it reached a
 * spreadsheet. Refusing them here is what lets the CSV writer promise that no
 * cell starts with one.
 */
function plausible(address: string): boolean {
    const [local, domain] = address.split("@");

    return (
        /^[\p{L}\p{N}_]/u.test(local) &&
        !local.endsWith(".") &&
        !local.includes("..") &&
        !domain.includes("..") &&
        domain.length <= 253 &&
        !FILE_EXTENSIONS.has(domain.slice(domain.lastIndexOf(".") + 1).toLowerCase())
    );
}

export function findEmails(text: string): EmailMatch[] {
    const found: EmailMatch[] = [];

    for (const match of text.matchAll(EMAIL)) {
        if (plausible(match[0])) {
            found.push({
                start: match.index,
                length: match[0].length,
                // The domain is case-insensitive and, in practice, so is the
                // mailbox; one spelling per person is what a list is for.
                normalized: match[0].toLowerCase(),
            });
        }
    }

    return found;
}
