import "server-only";

import { spendRateCounters } from "@/modules/tools/repository/rate-counter";

import type { BotCounter } from "../domain/limits";
import type { SpendResult } from "../domain/run";

/**
 * The bots' binding of the shared counter in `tools/repository/rate-counter.ts`.
 *
 * Salted with `MCP_IP_SALT`, the same secret the MCP endpoint uses, so the bots
 * add no variable: the salt only has to be a long random string that is not
 * published, and the namespaces (`bots:call`, `bots:network-day`,
 * `bots:update`) are what keep these rows from ever meeting another limit's.
 *
 * **Fails closed.** No database or no salt is `null`, and the caller turns that
 * into a refusal — an unmetered chat bot that runs Argon2 and outbound lookups
 * for anyone with a free account is a way to spend this deployment's budget.
 */

export function isBotQuotaConfigured(): boolean {
    return (
        (process.env.DATABASE_URL ?? "").trim().length > 0 &&
        (process.env.MCP_IP_SALT ?? "").trim().length > 0
    );
}

/** Two or three counters per call; the shared helper takes exactly that many. */
export async function spendBotCounters(
    namespace: string,
    counters: readonly BotCounter<string>[],
    windowMs: number,
    now = new Date(),
): Promise<SpendResult> {
    if (!isBotQuotaConfigured()) {
        return null;
    }

    const [first, second, third] = counters;

    if (first === undefined || second === undefined) {
        return null;
    }

    const outcome = await spendRateCounters<string>({
        salt: process.env.MCP_IP_SALT ?? "",
        namespace,
        counters: third === undefined ? [first, second] : [first, second, third],
        fallback: { bucket: first.bucket, limit: first.limit },
        windowMs,
        now,
    });

    return outcome === null
        ? null
        : {
              allowed: outcome.verdict.allowed,
              retryAfterSeconds: outcome.verdict.retryAfterSeconds,
          };
}
