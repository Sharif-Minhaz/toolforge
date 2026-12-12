import { describe, expect, test } from "bun:test";

import { ANONYMOUS_CALLER, type CallerIdentity } from "../domain/caller";
import {
    MCP_RATE_BUCKETS,
    MCP_RATE_LIMIT_PER_ACCOUNT,
    MCP_RATE_LIMIT_PER_ACCOUNT_ADDRESS,
    MCP_RATE_LIMIT_PER_ADDRESS,
    MCP_RATE_LIMIT_PER_TOOL,
    mcpRateCounters,
    mcpRateLimitFor,
} from "../domain/rate-limit";

const ADDRESS = "203.0.113.7";
const TOOL = "domain_inspector_inspect";

function account(userId: string): CallerIdentity {
    return { kind: "account", userId };
}

describe("mcpRateCounters", () => {
    test("an anonymous caller is metered by address and tool", () => {
        const counters = mcpRateCounters(ADDRESS, TOOL, ANONYMOUS_CALLER);

        expect(counters.map((counter) => counter.bucket)).toEqual(["address", "tool"]);
        expect(counters[0]).toEqual({
            bucket: "address",
            value: ADDRESS,
            limit: MCP_RATE_LIMIT_PER_ADDRESS,
        });
    });

    test("a signed-in caller is metered by account, by the address, and by tool", () => {
        const counters = mcpRateCounters(ADDRESS, TOOL, account("user-1"));

        expect(counters.map((counter) => counter.bucket)).toEqual([
            "account",
            "accountAddress",
            "tool",
        ]);
        expect(counters[0].value).toBe("acct:user-1");
        expect(counters[1].value).toBe(ADDRESS);
    });

    test("a new account on the same address lands on the same address counter", () => {
        // The point of the third counter: minting an account changes the first
        // key and cannot change the second.
        const first = mcpRateCounters(ADDRESS, TOOL, account("user-1"));
        const second = mcpRateCounters(ADDRESS, TOOL, account("user-2"));

        expect(second[0].value).not.toBe(first[0].value);
        expect(second[1]).toEqual(first[1]);
        expect(second[2]).toEqual(first[2]);
    });

    test("accounts on different addresses keep separate address counters", () => {
        const here = mcpRateCounters("203.0.113.7", TOOL, account("user-1"));
        const there = mcpRateCounters("198.51.100.9", TOOL, account("user-1"));

        expect(here[1].value).not.toBe(there[1].value);
    });

    test("every counter in one call names a different bucket", () => {
        // Two equal digests in one VALUES list is what ON CONFLICT refuses.
        for (const caller of [ANONYMOUS_CALLER, account("user-1")]) {
            const buckets = mcpRateCounters(ADDRESS, TOOL, caller).map((counter) => counter.bucket);

            expect(new Set(buckets).size).toBe(buckets.length);
        }
    });

    test("a signed-in office is not refused sooner than one person, but is bounded", () => {
        expect(MCP_RATE_LIMIT_PER_ACCOUNT_ADDRESS).toBeGreaterThan(MCP_RATE_LIMIT_PER_ACCOUNT);
        // Bounded: farming accounts from one network cannot exceed this, however
        // many there are, and it stays below the all-callers tool ceiling.
        expect(MCP_RATE_LIMIT_PER_ACCOUNT_ADDRESS).toBeLessThan(MCP_RATE_LIMIT_PER_TOOL);
    });

    test("an anonymous address and a signed-in address do not share a budget", () => {
        const anonymous = mcpRateCounters(ADDRESS, TOOL, ANONYMOUS_CALLER)[0];
        const signedIn = mcpRateCounters(ADDRESS, TOOL, account("user-1"))[1];

        expect(anonymous.bucket).not.toBe(signedIn.bucket);
    });

    test("every bucket has a ceiling, and the counters carry it", () => {
        for (const bucket of MCP_RATE_BUCKETS) {
            expect(mcpRateLimitFor(bucket)).toBeGreaterThan(0);
        }

        for (const counter of mcpRateCounters(ADDRESS, TOOL, account("user-1"))) {
            expect(counter.limit).toBe(mcpRateLimitFor(counter.bucket));
        }
    });
});
