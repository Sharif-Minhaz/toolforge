import bn from "@/messages/bn.json";
import en from "@/messages/en.json";

import type { ArgumentRefusal } from "./parse-args";

/**
 * The words around a result: help, prompts, refusals, button labels.
 *
 * Read from the same `en.json` and `bn.json` as the site, under `bots`, so the
 * parity test that keeps the two catalogues key-for-key covers the bots too.
 * They are read as data rather than through `next-intl`, which belongs to a
 * React request: a webhook has no locale segment and no render.
 *
 * What a *tool* says — its summary, its refusal reason, the data — stays in
 * English, for the reason `mcp/domain/result.ts` gives.
 */

export const BOT_LANGUAGES = ["en", "bn"] as const;

export type BotLanguage = (typeof BOT_LANGUAGES)[number];

const MESSAGES = { en: en.bots, bn: bn.bots } as const;

type Variables = Readonly<Record<string, string | number>>;

/** Telegram's `language_code` and Discord's `locale` both start with `bn` for Bangla. */
export function languageFor(announced: string | null | undefined): BotLanguage {
    return (announced ?? "").toLowerCase().startsWith("bn") ? "bn" : "en";
}

export function isBotLanguage(value: string | null | undefined): value is BotLanguage {
    return value === "en" || value === "bn";
}

/** A person's own choice wins over what their client announces. */
export function chooseLanguage(
    stored: string | null | undefined,
    announced: string | null | undefined,
): BotLanguage {
    return isBotLanguage(stored) ? stored : languageFor(announced);
}

export type ChromeKey = Exclude<keyof typeof en.bots, "argument" | "refusal">;

export function fill(template: string, variables: Variables = {}): string {
    return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
        const value = variables[name];

        return value === undefined ? whole : String(value);
    });
}

export function chrome(language: BotLanguage, key: ChromeKey, variables?: Variables): string {
    return fill(MESSAGES[language][key], variables);
}

export function argumentRefusal(
    language: BotLanguage,
    reason: ArgumentRefusal,
    variables?: Variables,
): string {
    const messages = MESSAGES[language].argument;
    const accepted = variables?.accepted;
    // `unknown_flag` has a second sentence only when there is something to list.
    const key =
        reason === "unknown_flag" && (accepted === undefined || accepted === "")
            ? "unknown_flag_none"
            : reason;

    return fill(messages[key], variables);
}

export const BOT_REFUSALS = [
    "rate_limited",
    "daily_limit",
    "limiter_unavailable",
    "account_too_new",
    "unclassified",
    "access_denied",
] as const;

export type BotRefusal = (typeof BOT_REFUSALS)[number];

export function botRefusal(
    language: BotLanguage,
    reason: BotRefusal,
    variables?: Variables,
): string {
    return fill(MESSAGES[language].refusal[reason], variables);
}

/** `600` → `10 min`, `3600` → `1 h`, `45` → `45 s`. */
export function formatDuration(language: BotLanguage, seconds: number): string {
    if (seconds >= 3600 && seconds % 3600 === 0) {
        return chrome(language, "hours", { count: seconds / 3600 });
    }

    if (seconds >= 60) {
        return chrome(language, "minutes", { count: Math.round(seconds / 60) });
    }

    return chrome(language, "seconds", { count: seconds });
}
