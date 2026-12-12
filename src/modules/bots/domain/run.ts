import { decideMcpAccess } from "@/modules/mcp/domain/access";
import { callerRateKey, type CallerIdentity } from "@/modules/mcp/domain/caller";
import type { McpToolOutcome } from "@/modules/mcp/types";

import type { BotRefusal } from "./chrome";
import {
    BOT_DAILY_NAMESPACE,
    BOT_RATE_NAMESPACE,
    DAY_MS,
    MINUTE_MS,
    dayCounters,
    discordAccountAge,
    minuteCounters,
    type BotCounter,
    type BotPlatform,
} from "./limits";
import type { BotOperation } from "./operations";

/**
 * One tool call from a chat, from "who is this" to "what came back".
 *
 * The order is the point. Every gate that is cheap and local runs before any
 * that spends a counter, and every counter is spent before the tool runs, so a
 * refused call costs the deployment a row and never a tool. And the whole
 * sequence is written against ports, so the part that matters — that nothing
 * runs when a limiter cannot answer — is tested without a database.
 */

export type RunResult =
    | { readonly kind: "outcome"; readonly outcome: McpToolOutcome }
    | {
          readonly kind: "refused";
          readonly reason: BotRefusal;
          readonly retryAfterSeconds?: number;
          readonly daysLeft?: number;
      };

/** What a spend came back with: the verdict, or `null` when it could not run. */
export type SpendResult = { readonly allowed: boolean; readonly retryAfterSeconds: number } | null;

export type RunPorts = {
    readonly spend: (
        namespace: string,
        counters: readonly BotCounter<string>[],
        windowMs: number,
    ) => Promise<SpendResult>;
    readonly now: () => Date;
};

export type PersonId = string;

export function callerFor(platform: BotPlatform, personId: PersonId): CallerIdentity | null {
    if (platform === "telegram") {
        const id = Number(personId);

        return Number.isSafeInteger(id) && id > 0 ? { kind: "telegram", telegramId: id } : null;
    }

    return /^\d{15,22}$/.test(personId) ? { kind: "discord", discordId: personId } : null;
}

export async function runOperation(
    ports: RunPorts,
    input: {
        readonly platform: BotPlatform;
        readonly personId: PersonId;
        readonly operation: BotOperation;
        readonly args: unknown;
    },
): Promise<RunResult> {
    const { platform, operation } = input;
    const caller = callerFor(platform, input.personId);
    const personKey = caller === null ? null : callerRateKey(caller);

    // A caller we cannot identify is refused, not metered as an anonymous one.
    if (caller === null || personKey === null) {
        return { kind: "refused", reason: "access_denied" };
    }

    if (operation.handling === "network" && caller.kind === "discord") {
        const age = discordAccountAge(caller.discordId, ports.now());

        if (age === null) {
            return { kind: "refused", reason: "access_denied" };
        }

        if (!age.old) {
            return { kind: "refused", reason: "account_too_new", daysLeft: age.daysLeft };
        }
    }

    // The same decision the MCP endpoint makes. A chat identity is non-anonymous,
    // so this passes today; it stays so that tightening it there tightens it here.
    if (!decideMcpAccess(operation.tool.kind, caller, null, "").allowed) {
        return { kind: "refused", reason: "access_denied" };
    }

    const minute = await ports.spend(
        BOT_RATE_NAMESPACE,
        minuteCounters(platform, personKey, operation.tool.name, operation.handling),
        MINUTE_MS,
    );

    if (minute === null) {
        return { kind: "refused", reason: "limiter_unavailable" };
    }

    if (!minute.allowed) {
        return {
            kind: "refused",
            reason: "rate_limited",
            retryAfterSeconds: minute.retryAfterSeconds,
        };
    }

    if (operation.handling === "network") {
        const day = await ports.spend(BOT_DAILY_NAMESPACE, dayCounters(personKey), DAY_MS);

        if (day === null) {
            return { kind: "refused", reason: "limiter_unavailable" };
        }

        if (!day.allowed) {
            return { kind: "refused", reason: "daily_limit" };
        }
    }

    return { kind: "outcome", outcome: await operation.tool.run(input.args) };
}
