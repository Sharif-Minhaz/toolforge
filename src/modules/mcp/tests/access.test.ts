import { describe, expect, test } from "bun:test";

import { decideMcpAccess, readBearerToken } from "@/modules/mcp/domain/access";
import { ANONYMOUS_CALLER, callerRateKey, type CallerIdentity } from "@/modules/mcp/domain/caller";

/**
 * The gate, in both directions.
 *
 * The case worth stating twice is the third one: an unconfigured deployment
 * refuses networked tools rather than serving them. A limiter or a gate that
 * degrades toward "allow" when its configuration is missing is the failure this
 * repository names explicitly in `CLAUDE.md`, and it is the one that would be
 * easiest to introduce here by writing `configured.length === 0` as a pass.
 */

describe("decideMcpAccess", () => {
    test("lets an offline tool through with no token at all", () => {
        expect(decideMcpAccess("offline", ANONYMOUS_CALLER, null, "")).toEqual({ allowed: true });
    });

    test("lets a network tool through on the right token", () => {
        expect(decideMcpAccess("network", ANONYMOUS_CALLER, "s3cret", "s3cret")).toEqual({
            allowed: true,
        });
    });

    test("refuses a network tool when the deployment configured no token", () => {
        expect(decideMcpAccess("network", ANONYMOUS_CALLER, "anything", "   ")).toEqual({
            allowed: false,
            reason: "token_missing",
        });
    });

    test("refuses a network tool when the caller sent none", () => {
        expect(decideMcpAccess("network", ANONYMOUS_CALLER, null, "s3cret")).toEqual({
            allowed: false,
            reason: "token_required",
        });
    });

    test("refuses a network tool on a wrong token", () => {
        expect(decideMcpAccess("network", ANONYMOUS_CALLER, "s3crft", "s3cret")).toEqual({
            allowed: false,
            reason: "token_invalid",
        });
    });

    test("ignores whitespace around the configured token", () => {
        expect(decideMcpAccess("network", ANONYMOUS_CALLER, "s3cret", " s3cret ")).toEqual({
            allowed: true,
        });
    });
});

describe("decideMcpAccess for a signed-in caller", () => {
    const account: CallerIdentity = { kind: "account", userId: "user-1" };

    test("lets a network tool through with no operator token at all", () => {
        expect(decideMcpAccess("network", account, null, "s3cret")).toEqual({ allowed: true });
    });

    // The deployment-level refusal exists to stop an *unmetered* relay. A
    // signed-in caller is metered per account, so a blank operator token must
    // not lock them out of the one path that exists for them.
    test("lets a network tool through when the operator token is not configured", () => {
        expect(decideMcpAccess("network", account, null, "")).toEqual({ allowed: true });
    });

    test("does not let an anonymous caller borrow the account path", () => {
        expect(decideMcpAccess("network", ANONYMOUS_CALLER, null, "")).toEqual({
            allowed: false,
            reason: "token_missing",
        });
    });
});

describe("callerRateKey", () => {
    test("keys an account by its id, prefixed with the kind", () => {
        expect(callerRateKey({ kind: "account", userId: "abc" })).toBe("acct:abc");
    });

    test("leaves an anonymous caller to be metered by address", () => {
        expect(callerRateKey(ANONYMOUS_CALLER)).toBeNull();
    });
});

describe("readBearerToken", () => {
    for (const [header, expected] of [
        ["Bearer abc123", "abc123"],
        ["bearer abc123", "abc123"],
        ["BEARER  abc123", "abc123"],
        ["  Bearer abc123  ", "abc123"],
        // Not a bearer scheme: treated as absent so the caller is told the
        // token is required rather than that it was wrong.
        ["Basic abc123", null],
        ["abc123", null],
        ["Bearer", null],
        ["Bearer ", null],
    ] as const) {
        test(`reads ${JSON.stringify(header)} as ${JSON.stringify(expected)}`, () => {
            expect(readBearerToken(header)).toBe(expected);
        });
    }

    test("reads an absent header as absent", () => {
        expect(readBearerToken(null)).toBe(null);
    });
});
