import { MAX_INTERNATIONAL_DIGITS, MIN_INTERNATIONAL_DIGITS } from "./constants";
import type { Span } from "./span";
import type { PhoneRegion } from "../types";

export type PhoneMatch = Span & {
    readonly normalized: string;
    readonly region: PhoneRegion;
};

/**
 * Between two digits of a number: one space, dot or hyphen, or nothing. Never a
 * line break — a number does not continue on the next line, and two columns of a
 * table must not fuse into one phone number.
 */
const GAP = String.raw`[ \u00A0.\-]?`;

/** Between a prefix and the digits that follow it. */
const PREFIX_GAP = String.raw`[ \u00A0\-]*`;

/**
 * A Bangladeshi mobile number: `01` + operator digit `3`–`9` + eight more —
 * eleven digits — in every spelling people actually write it:
 *
 * - `01712345678`, `01712-345678`, `017 1234 5678`
 * - with the country code, `+8801712345678`, `+880 1712-345678`, `8801712345678`
 * - the common `+88 01712…` form, where the trunk zero is kept
 * - `00880…` for an international dialling prefix
 *
 * Three ways to begin, and only these: an explicit `+` or `00` then `88` (and an
 * optional trunk `0`); the bare country code `880`; or a local `0`. A bare `88`
 * is not enough — a twelve-digit number that merely starts `88…` is not a phone
 * number — and a number without a country code must start with `0`. The
 * surrounding lookarounds refuse a match inside a longer run of digits or letters.
 */
const BANGLADESH = new RegExp(
    String.raw`(?<![\p{L}\p{N}])(?:(?:\+|00)${PREFIX_GAP}88${PREFIX_GAP}0?${PREFIX_GAP}|880${PREFIX_GAP}|0)1[3-9](?:${GAP}\d){8}(?![\p{N}])`,
    "gu",
);

/**
 * Any other international number: an explicit `+`, then digits with the
 * separators phone numbers carry — spaces, dots, hyphens and the brackets round
 * an area code. Without the `+` a run of digits is not called a phone number,
 * because an invoice, an account number and a year are all runs of digits. A
 * leading `00` is not accepted here for the same reason: a ten-digit code that
 * happens to start with two zeros is far commoner than a `00` dial prefix in text.
 */
const INTERNATIONAL = new RegExp(
    String.raw`(?<![\p{L}\p{N}+])\+[ \u00A0\-]*\d(?:[ \u00A0().\-]{0,2}\d){6,16}(?![\p{N}])`,
    "gu",
);

function digitsOf(run: string): string {
    return run.replace(/\D/g, "");
}

/**
 * `+880` and then the ten digits that start at the operator code. Whatever the
 * spelling — prefix, trunk zero, spacing — a Bangladeshi mobile's significant
 * number is its last ten digits.
 */
function normalizeBangladesh(run: string): string {
    return `+880${digitsOf(run).slice(-10)}`;
}

/**
 * Finds mobile numbers. Bangladeshi ones first, so the second pass — other
 * countries — never sees them; then, when asked, every other `+` number whose
 * digit count is a possible phone number.
 */
export function findPhones(text: string, includeInternational: boolean): PhoneMatch[] {
    const found: PhoneMatch[] = [];
    const taken: Span[] = [];

    for (const match of text.matchAll(BANGLADESH)) {
        found.push({
            start: match.index,
            length: match[0].length,
            normalized: normalizeBangladesh(match[0]),
            region: "bd",
        });
        taken.push({ start: match.index, length: match[0].length });
    }

    if (includeInternational) {
        for (const match of text.matchAll(INTERNATIONAL)) {
            const digits = digitsOf(match[0]);
            const overlaps = taken.some(
                (span) =>
                    match.index < span.start + span.length &&
                    span.start < match.index + match[0].length,
            );

            if (
                !overlaps &&
                digits.length >= MIN_INTERNATIONAL_DIGITS &&
                digits.length <= MAX_INTERNATIONAL_DIGITS
            ) {
                found.push({
                    start: match.index,
                    length: match[0].length,
                    normalized: `+${digits}`,
                    region: "international",
                });
            }
        }
    }

    return found.sort((a, b) => a.start - b.start);
}
