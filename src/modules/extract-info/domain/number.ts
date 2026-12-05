import type { Span } from "./span";

export type NumberMatch = Span & { readonly normalized: string };

/**
 * A number a person would call one:
 *
 * - Optional sign, only when it stands on its own — after a space, a bracket or
 *   the start — so the hyphens in `2026-12-05` are separators, not minus signs.
 * - Digits, with thousands grouping when it is a *valid* grouping: `1,234,567`
 *   or the South Asian `12,34,567` — so `1,2,3` stays three numbers, not 123.
 * - An optional decimal part.
 *
 * Refused: a number glued to letters in front (`A1042`, `v2`, `COVID19` are
 * identifiers); one followed by more dotted digit groups (`3.14.15`,
 * `12.05.2026` are versions and dates); and anything inside a longer run of
 * digits. Letters *after* are fine, so `5kg` and `12th` are numbers. A comma
 * that is not valid grouping simply ends a number, so `3,14` is two numbers —
 * there is no telling a European decimal from a list, and a list is commoner.
 */
const NUMBER =
    /(?<![\p{L}\p{N}_.])(?:(?<=^|[\s(])[-+−])?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d+)(?:\.\d+)?(?![\p{N}_]|\.\d)/gmu;

/** `1,24,500.75` → `1245000.75`; `−5` → `-5`; a leading plus is dropped. */
function normalizeNumber(written: string): string {
    return written.replace(/,/g, "").replace(/−/g, "-").replace(/^\+/, "");
}

export function findNumbers(text: string): NumberMatch[] {
    const found: NumberMatch[] = [];

    for (const match of text.matchAll(NUMBER)) {
        found.push({
            start: match.index,
            length: match[0].length,
            normalized: normalizeNumber(match[0]),
        });
    }

    return found;
}
