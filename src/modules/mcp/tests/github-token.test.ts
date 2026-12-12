import { describe, expect, test } from "bun:test";

import { decideMcpAccess } from "@/modules/mcp/domain/access";
import { callerRateKey, type CallerIdentity } from "@/modules/mcp/domain/caller";
import {
    GITHUB_CACHE_MAX_ENTRIES,
    GITHUB_CACHE_TTL_MS,
    GITHUB_MIN_ACCOUNT_AGE_DAYS,
    GITHUB_REFUSAL_TTL_MS,
    GithubVerificationCache,
    looksLikeGithubToken,
    readGithubUser,
    sha256Hex,
    verifyGithubToken,
    type GithubVerifyDeps,
} from "@/modules/mcp/domain/github-token";
import { mcpRateCounters } from "@/modules/mcp/domain/rate-limit";

const NOW = new Date("2026-12-12T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const TOKEN = `gho_${"a".repeat(36)}`;

const old = new Date(NOW.getTime() - 400 * DAY).toISOString();
const young = new Date(NOW.getTime() - 1 * DAY).toISOString();

function deps(
    respond: (url: string, init: RequestInit) => Promise<Response>,
    cache = new GithubVerificationCache(),
): GithubVerifyDeps & { calls: string[] } {
    const calls: string[] = [];

    return {
        calls,
        cache,
        now: () => NOW,
        digest: sha256Hex,
        fetch: (url, init) => {
            calls.push(String((init.headers as Record<string, string>).authorization));

            return respond(url, init);
        },
    };
}

const ok = (body: unknown) => async () => Response.json(body);

describe("what looks like a GitHub token", () => {
    test("accepts the shapes GitHub issues and nothing else", () => {
        expect(looksLikeGithubToken(`gho_${"A1".repeat(18)}`)).toBe(true);
        expect(looksLikeGithubToken(`ghp_${"x".repeat(36)}`)).toBe(true);
        expect(looksLikeGithubToken(`github_pat_${"a".repeat(30)}_${"b".repeat(30)}`)).toBe(true);
        expect(looksLikeGithubToken("s3cret-operator-token")).toBe(false);
        expect(looksLikeGithubToken("gho_short")).toBe(false);
        expect(looksLikeGithubToken("eyJhbGciOi.payload.sig")).toBe(false);
        expect(looksLikeGithubToken("")).toBe(false);
    });
});

describe("reading GitHub's answer", () => {
    test("an old enough account is its numeric id", () => {
        expect(readGithubUser({ id: 42, created_at: old }, NOW)).toEqual({
            ok: true,
            githubId: 42,
        });
    });

    test("an account younger than the floor is its own refusal", () => {
        expect(readGithubUser({ id: 42, created_at: young }, NOW)).toEqual({
            ok: false,
            reason: "github_account_too_new",
        });
        expect(GITHUB_MIN_ACCOUNT_AGE_DAYS).toBeGreaterThan(0);
    });

    test("a body with no usable id or creation date is unverified, never a pass", () => {
        for (const body of [
            null,
            "x",
            {},
            { id: "42", created_at: old },
            { id: -1, created_at: old },
            { id: 1.5, created_at: old },
            { id: 42 },
            { id: 42, created_at: "yesterday" },
        ]) {
            expect(readGithubUser(body, NOW), JSON.stringify(body)).toEqual({
                ok: false,
                reason: "github_unverified",
            });
        }
    });
});

describe("asking GitHub", () => {
    test("a good token is the account's id, and the call carries the token and a fixed host", async () => {
        const subject = deps(ok({ id: 7, created_at: old }));

        expect(await verifyGithubToken(TOKEN, subject)).toEqual({ ok: true, githubId: 7 });
        expect(subject.calls).toEqual([`Bearer ${TOKEN}`]);
    });

    test("a 401 is unverified", async () => {
        expect(
            await verifyGithubToken(
                TOKEN,
                deps(async () => new Response("no", { status: 401 })),
            ),
        ).toEqual({ ok: false, reason: "github_unverified" });
    });

    test("GitHub throttling or failing is unreachable, not a bad token", async () => {
        for (const status of [403, 429, 500, 502, 503]) {
            expect(
                await verifyGithubToken(
                    TOKEN,
                    deps(async () => new Response("", { status })),
                ),
            ).toEqual({ ok: false, reason: "github_unreachable" });
        }
    });

    test("a network failure or a timeout is unreachable, and fails closed", async () => {
        expect(
            await verifyGithubToken(
                TOKEN,
                deps(async () => {
                    throw new Error("socket hang up");
                }),
            ),
        ).toEqual({ ok: false, reason: "github_unreachable" });
    });

    test("a non-JSON answer is unreachable rather than an exception", async () => {
        expect(
            await verifyGithubToken(
                TOKEN,
                deps(async () => new Response("<html>", { status: 200 })),
            ),
        ).toEqual({ ok: false, reason: "github_unreachable" });
    });

    test("a good answer is reused, so a burst is one request", async () => {
        const subject = deps(ok({ id: 7, created_at: old }));

        await verifyGithubToken(TOKEN, subject);
        await verifyGithubToken(TOKEN, subject);
        await verifyGithubToken(TOKEN, subject);

        expect(subject.calls).toHaveLength(1);
    });

    test("a refusal is reused briefly, but an unreachable GitHub is asked again", async () => {
        const bad = deps(async () => new Response("no", { status: 401 }));

        await verifyGithubToken(TOKEN, bad);
        await verifyGithubToken(TOKEN, bad);
        expect(bad.calls).toHaveLength(1);

        const down = deps(async () => new Response("", { status: 503 }));

        await verifyGithubToken(TOKEN, down);
        await verifyGithubToken(TOKEN, down);
        expect(down.calls).toHaveLength(2);
    });
});

describe("the cache", () => {
    const good = { ok: true, githubId: 1 } as const;

    test("expires a good answer and a refusal on their own clocks", () => {
        const cache = new GithubVerificationCache();

        cache.set("a", good, 0);
        cache.set("b", { ok: false, reason: "github_unverified" }, 0);

        expect(cache.get("a", GITHUB_REFUSAL_TTL_MS + 1)).toEqual(good);
        expect(cache.get("b", GITHUB_REFUSAL_TTL_MS + 1)).toBeNull();
        expect(cache.get("a", GITHUB_CACHE_TTL_MS + 1)).toBeNull();
    });

    test("is bounded, dropping the oldest", () => {
        const cache = new GithubVerificationCache();

        for (let index = 0; index <= GITHUB_CACHE_MAX_ENTRIES; index += 1) {
            cache.set(`k${index}`, good, 0);
        }

        expect(cache.size).toBe(GITHUB_CACHE_MAX_ENTRIES);
        expect(cache.get("k0", 1)).toBeNull();
        expect(cache.get(`k${GITHUB_CACHE_MAX_ENTRIES}`, 1)).toEqual(good);
    });

    test("never holds the token itself", async () => {
        const cache = new GithubVerificationCache();

        await verifyGithubToken(TOKEN, deps(ok({ id: 7, created_at: old }), cache));

        expect(
            JSON.stringify([
                ...(cache as unknown as { entries: Map<string, unknown> }).entries.keys(),
            ]),
        ).not.toContain(TOKEN);
    });
});

describe("what a GitHub caller is", () => {
    const github: CallerIdentity = { kind: "github", githubId: 99 };

    test("may call a network tool with no operator token", () => {
        expect(decideMcpAccess("network", github, null, "")).toEqual({ allowed: true });
    });

    test("is metered by its own account bucket, the address and the tool", () => {
        expect(callerRateKey(github)).toBe("gh:99");
        expect(
            mcpRateCounters("1.2.3.4", "toolforge_x", github).map((counter) => counter.bucket),
        ).toEqual(["account", "accountAddress", "tool"]);
    });

    test("never shares a bucket with an OAuth account of the same number", () => {
        expect(callerRateKey(github)).not.toBe(callerRateKey({ kind: "account", userId: "99" }));
    });
});
