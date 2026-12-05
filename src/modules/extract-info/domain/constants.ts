import type { ExtractOptions } from "../types";

/**
 * Ceiling on one scan. Every pass is a linear regular-expression sweep, so a
 * million characters — a long report or a book — is a fraction of a second.
 */
export const MAX_EXTRACT_INPUT_LENGTH = 1_000_000;

/** Longest `?text=` value accepted from a shared link. */
export const MAX_SHARED_TEXT_LENGTH = 2048;

/** Distinct values listed per kind. The count is still exact past it. */
export const MAX_LISTED = 5_000;

/** The largest document opened, and the most text kept from it. */
export const DOCUMENT_LIMITS = {
    maxBytes: 50 * 1_024 * 1_024,
    maxCharacters: MAX_EXTRACT_INPUT_LENGTH,
} as const;

/** International numbers are E.164: at most fifteen digits, and a real one has at least eight. */
export const MIN_INTERNATIONAL_DIGITS = 8;
export const MAX_INTERNATIONAL_DIGITS = 15;

export const DEFAULT_OPTIONS: ExtractOptions = {
    internationalPhones: true,
};

/**
 * Data rather than copy: the same in either locale, because it is an example of
 * what the tool finds, not a sentence about it. Bangla digits included.
 */
export const EXTRACT_SAMPLE = [
    "Contact Rahim at rahim.uddin@example.com.bd or support@jellykit.site.",
    "Mobile: 01712-345678, +880 1812 345678, +৮৮০ ১৯১১-২৩৪৫৬৭, office +1 (415) 555-2671.",
    "Invoice 1,24,500.75 BDT, 12 items, discount -5.5%, ref A1042.",
].join("\n");
