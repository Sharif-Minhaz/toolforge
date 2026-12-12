import type { Handling } from "./handling";

/**
 * What the bots count, and how far.
 *
 * A chat bot is reachable by anyone with a free account, and an account costs
 * nothing to make, so the limits are shaped by what an account *cannot* change:
 * the tool being hammered, and the deployment's own daily budget. The per-person
 * ceilings are what keep one chatty group from crowding out another.
 *
 * Every counter here **fails closed** (CLAUDE.md rule 10): no database, no salt,
 * or a thrown statement means the call is refused with `limiter_unavailable`,
 * never allowed. An unmetered bot that runs Argon2, RSA generation and outbound
 * lookups on demand is a free way to spend the deployment's budget.
 */

export const BOT_PLATFORMS = ["telegram", "discord"] as const;

export type BotPlatform = (typeof BOT_PLATFORMS)[number];

export const BOT_RATE_NAMESPACE = "bots:call";
export const BOT_DAILY_NAMESPACE = "bots:network-day";
export const BOT_UPDATE_NAMESPACE = "bots:update";

export const MINUTE_MS = 60 * 1_000;
export const DAY_MS = 24 * 60 * MINUTE_MS;

/** Per person, per minute, for everything that runs on this machine. */
export const BOT_OFFLINE_PER_PERSON_PER_MINUTE = 30;

/**
 * Per person, per minute, for tools that reach another host. Telegram exposes no
 * account age, so its ceiling is the lower of the two; Discord's accounts are
 * age-gated as well (see `accounts.ts`).
 */
export const BOT_NETWORK_PER_PERSON_PER_MINUTE: Readonly<Record<BotPlatform, number>> = {
    telegram: 4,
    discord: 8,
};

/** Per tool across every caller, per minute: the bound a spread-out flood still meets. */
export const BOT_TOOL_PER_MINUTE = 600;
export const BOT_NETWORK_TOOL_PER_MINUTE = 120;

/** Per person, per day, for network tools. */
export const BOT_NETWORK_PER_PERSON_PER_DAY = 40;

/**
 * Across **every** bot caller, per day. A farm of accounts, each politely under
 * its own ceiling, meets this one hard stop.
 */
export const BOT_NETWORK_DEPLOYMENT_PER_DAY = 3_000;

export const BOT_MINUTE_BUCKETS = ["person", "tool"] as const;
export type BotMinuteBucket = (typeof BOT_MINUTE_BUCKETS)[number];

export const BOT_DAY_BUCKETS = ["personDay", "deploymentDay"] as const;
export type BotDayBucket = (typeof BOT_DAY_BUCKETS)[number];

export type BotCounter<Bucket extends string> = {
    readonly bucket: Bucket;
    readonly value: string;
    readonly limit: number;
};

/**
 * The per-minute counters one call is spent against: the person (keyed by
 * `callerRateKey`, so `tg:` and `dc:` can never share a row) and the tool.
 */
export function minuteCounters(
    platform: BotPlatform,
    personKey: string,
    toolName: string,
    handling: Handling,
): readonly [BotCounter<BotMinuteBucket>, BotCounter<BotMinuteBucket>] {
    const network = handling === "network";

    return [
        {
            bucket: "person",
            value: personKey,
            limit: network
                ? BOT_NETWORK_PER_PERSON_PER_MINUTE[platform]
                : BOT_OFFLINE_PER_PERSON_PER_MINUTE,
        },
        {
            bucket: "tool",
            value: toolName,
            limit: network ? BOT_NETWORK_TOOL_PER_MINUTE : BOT_TOOL_PER_MINUTE,
        },
    ];
}

/** The daily counters, spent only by network tools. */
export function dayCounters(
    personKey: string,
): readonly [BotCounter<BotDayBucket>, BotCounter<BotDayBucket>] {
    return [
        { bucket: "personDay", value: personKey, limit: BOT_NETWORK_PER_PERSON_PER_DAY },
        { bucket: "deploymentDay", value: "all", limit: BOT_NETWORK_DEPLOYMENT_PER_DAY },
    ];
}

/**
 * How a Telegram `update_id` is remembered so a retried webhook does not run a
 * tool twice. Two buckets because the shared counter takes two or three; the
 * second is the same id under another name, so the pair behaves as one.
 */
export const BOT_UPDATE_WINDOW_MS = 60 * MINUTE_MS;

/**
 * Account age, from a Discord id.
 *
 * A Discord id is a snowflake: the top bits are milliseconds since 2015-01-01,
 * so an account's creation time is readable from its id with no lookup and
 * nothing the account holder can edit.
 */
export const DISCORD_EPOCH_MS = 1_420_070_400_000;

export const MIN_DISCORD_ACCOUNT_AGE_DAYS = 7;

export function snowflakeCreatedAt(id: string): Date | null {
    if (!/^\d{15,22}$/.test(id)) {
        return null;
    }

    return new Date(Number((BigInt(id) >> 22n) + BigInt(DISCORD_EPOCH_MS)));
}

export type AccountAge =
    { readonly old: true } | { readonly old: false; readonly daysLeft: number };

/** `null` means the id was not a snowflake, which is refused rather than waved through. */
export function discordAccountAge(id: string, now: Date): AccountAge | null {
    const created = snowflakeCreatedAt(id);

    if (created === null) {
        return null;
    }

    const ageMs = now.getTime() - created.getTime();
    const needed = MIN_DISCORD_ACCOUNT_AGE_DAYS * DAY_MS;

    return ageMs >= needed
        ? { old: true }
        : { old: false, daysLeft: Math.max(1, Math.ceil((needed - ageMs) / DAY_MS)) };
}
