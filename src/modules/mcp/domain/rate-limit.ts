/**
 * What the MCP endpoint counts, and how far.
 *
 * The arithmetic and the reasoning behind a one-minute fixed window live in
 * `tools/domain/rate-window.ts`, shared with both server studios. What is
 * specific here is the pair of ceilings and the choice of what the second one
 * is keyed on.
 *
 * The caller is a model in a loop, which is a different animal from the runaway
 * `useEffect` the studios defend against. It is slower — a model cannot call
 * faster than it can generate — but it retries thoughtfully, rewording rather
 * than repeating, so a refusal does not stop it the way a `429` stops a fetch
 * loop. Hence a ceiling well above what a conversation produces and well below
 * what a script could spend.
 *
 * Keyed on the caller and on the *tool*, mirroring the studios' caller-and-
 * target pairing. A per-tool ceiling is what bounds a flood spread across many
 * addresses, and keying it on the tool rather than on the endpoint means an
 * assault on one tool cannot take the other thirty down with it.
 */

import { callerRateKey, type CallerIdentity } from "./caller";

export const MCP_RATE_BUCKETS = ["address", "account", "accountAddress", "tool"] as const;

export type McpRateBucket = (typeof MCP_RATE_BUCKETS)[number];

/**
 * Per calling address, per minute.
 *
 * A person working through an assistant produces a handful of tool calls a
 * minute; an agent fanning out over a list of a hundred URLs produces a burst.
 * Sixty covers both and still refuses a script.
 */
export const MCP_RATE_LIMIT_PER_ADDRESS = 60;

/**
 * Per signed-in account, per minute.
 *
 * The same number as the address ceiling, on purpose: a signed-in person is
 * metered as a person, not as whichever network they are on, so a household or
 * an office sharing one address does not share one budget.
 */
export const MCP_RATE_LIMIT_PER_ACCOUNT = 60;

/**
 * Per calling address, per minute, **across every account on it**.
 *
 * The account ceiling alone is escapable: signup is open, so a script can mint
 * accounts and spend a fresh sixty from each. This is the bound that does not
 * move when the account does. Three times the account ceiling, so a small
 * office of genuinely separate people working at once is not refused by it,
 * while a script farming accounts from one network meets it at once.
 *
 * Its own bucket rather than the anonymous `address` one: both would otherwise
 * count into the same row, and a signed-in office would spend the allowance of
 * an anonymous visitor on the same network.
 */
export const MCP_RATE_LIMIT_PER_ACCOUNT_ADDRESS = 180;

/**
 * Per tool name, per minute, across every caller.
 *
 * Ten times the per-address ceiling, so a genuinely popular tool is never
 * refused by this bound before the per-address one bites, while a distributed
 * flood still meets a ceiling — the one thing a per-address limit cannot do.
 */
export const MCP_RATE_LIMIT_PER_TOOL = 600;

/** Distinguishes these counters from every other limit sharing `service_quota`. */
export const MCP_RATE_NAMESPACE = "mcp:call";

export function mcpRateLimitFor(bucket: McpRateBucket): number {
    switch (bucket) {
        case "address":
            return MCP_RATE_LIMIT_PER_ADDRESS;
        case "account":
            return MCP_RATE_LIMIT_PER_ACCOUNT;
        case "accountAddress":
            return MCP_RATE_LIMIT_PER_ACCOUNT_ADDRESS;
        case "tool":
            return MCP_RATE_LIMIT_PER_TOOL;
    }
}

export type McpRateCounter = {
    readonly bucket: McpRateBucket;
    readonly value: string;
    readonly limit: number;
};

export type McpRateCounters =
    | readonly [McpRateCounter, McpRateCounter]
    | readonly [McpRateCounter, McpRateCounter, McpRateCounter];

/**
 * The counters one call is spent against.
 *
 * An anonymous caller: their address and the tool. A signed-in one: their
 * account, the network it came from, and the tool — the middle one is what stops
 * a flood of freshly minted accounts from being sixty calls each, since it is
 * keyed on something an account cannot change. The tool counter is last in both,
 * which is what `fallback` below relies on to name the caller's own bucket.
 */
export function mcpRateCounters(
    address: string,
    toolName: string,
    caller: CallerIdentity,
): McpRateCounters {
    const tool: McpRateCounter = {
        bucket: "tool",
        value: toolName,
        limit: MCP_RATE_LIMIT_PER_TOOL,
    };

    const accountKey = callerRateKey(caller);

    if (accountKey === null) {
        return [{ bucket: "address", value: address, limit: MCP_RATE_LIMIT_PER_ADDRESS }, tool];
    }

    return [
        { bucket: "account", value: accountKey, limit: MCP_RATE_LIMIT_PER_ACCOUNT },
        { bucket: "accountAddress", value: address, limit: MCP_RATE_LIMIT_PER_ACCOUNT_ADDRESS },
        tool,
    ];
}
