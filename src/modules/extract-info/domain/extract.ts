import { MAX_EXTRACT_INPUT_LENGTH, MAX_LISTED } from "./constants";
import { toAsciiDigits } from "./digits";
import { findEmails } from "./email";
import { findNumbers } from "./number";
import { findPhones } from "./phone";
import { maskSpans, type Span } from "./span";
import type { ExtractInfoResult, ExtractOptions, Found, KindResult, PhoneRegion } from "../types";

type Hit = Span & { readonly normalized: string; readonly region?: PhoneRegion };

/** Distinct values in order of first appearance, each counted, the written form of the first kept. */
function collect(hits: readonly Hit[], original: string): KindResult {
    const order: string[] = [];
    const byValue = new Map<string, { written: string; count: number; region?: PhoneRegion }>();

    for (const hit of hits) {
        const entry = byValue.get(hit.normalized);

        if (entry === undefined) {
            order.push(hit.normalized);
            byValue.set(hit.normalized, {
                written: original.slice(hit.start, hit.start + hit.length),
                count: 1,
                region: hit.region,
            });
        } else {
            entry.count += 1;
        }
    }

    const items: Found[] = order.slice(0, MAX_LISTED).map((normalized) => {
        const entry = byValue.get(normalized);

        return {
            normalized,
            written: entry?.written ?? normalized,
            count: entry?.count ?? 1,
            ...(entry?.region === undefined ? {} : { region: entry.region }),
        };
    });

    return { items, distinct: order.length, occurrences: hits.length };
}

/**
 * Finds the emails, mobile numbers and plain numbers in a text.
 *
 * Three passes, each taking what it recognises out of the text before the next
 * runs: emails first (their digits are not numbers), then phones (a mobile number
 * is one thing, not four), then numbers over what is left. The patterns run over a
 * copy with every Bangla, Devanagari and Arabic digit turned into 0–9 — same
 * length, so offsets carry over — and each match is read back out of the original,
 * so the list shows `০১৭১২…` as it was typed and files it under `+88017…`.
 *
 * Pure and deterministic, so the server-rendered pass already holds the result.
 */
export function extractInfo(text: string, options: ExtractOptions): ExtractInfoResult {
    if (text.length > MAX_EXTRACT_INPUT_LENGTH) {
        return { ok: false, reason: "too_long" };
    }

    const ascii = toAsciiDigits(text);
    const emails = findEmails(ascii);
    const afterEmails = maskSpans(ascii, emails);
    const phones = findPhones(afterEmails, options.internationalPhones);
    const afterPhones = maskSpans(afterEmails, phones);
    const numbers = findNumbers(afterPhones);

    return {
        ok: true,
        email: collect(emails, text),
        phone: collect(phones, text),
        number: collect(numbers, text),
    };
}
