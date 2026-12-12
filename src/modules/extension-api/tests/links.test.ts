import { describe, expect, test } from "bun:test";

import {
    createLink,
    LINK_REFUSALS,
    LINK_STATUS,
    linkRequestSchema,
    listLinks,
    updateLink,
    type LinkPorts,
    type LinkRequest,
} from "../domain/links";

const TOKEN = "b".repeat(40);
const OTHER = "c".repeat(40);
const NOW = Date.parse("2026-06-01T00:00:00.000Z");

function stored(target = "https://example.com/a") {
    return {
        slug: "k3xq7m2p",
        target,
        hasPassword: false,
        startsAt: null,
        expiresAt: null,
        scans: 3,
        createdAt: new Date(NOW),
        lastScanAt: null,
    };
}

function ports(overrides: Partial<LinkPorts> = {}): LinkPorts & { calls: string[] } {
    const calls: string[] = [];

    return {
        calls,
        storageReady: () => true,
        spendAllowance: async () => {
            calls.push("allowance");

            return true;
        },
        hashPassword: async () => {
            calls.push("hash");

            return { ok: true, value: "digest" };
        },
        create: async (input) => {
            calls.push(`create:${input.alias ?? "-"}`);

            return { ok: true, value: { link: stored(input.target), editToken: TOKEN } };
        },
        find: async (token) =>
            token === TOKEN ? { ok: true, value: stored() } : { ok: false, reason: "not_found" },
        update: async (_token, patch) => {
            calls.push("update");

            return { ok: true, value: stored(patch.target) };
        },
        siteOrigin: "https://toolforge.example",
        redirectBase: "https://s.toolforge.example",
        now: () => NOW,
        ...overrides,
    };
}

const create = (extra: Record<string, unknown> = {}) =>
    linkRequestSchema.parse({
        action: "create",
        target: "https://example.com/page",
        alias: null,
        password: null,
        startsAt: null,
        expiresAt: null,
        ...extra,
    }) as Extract<LinkRequest, { action: "create" }>;

describe("creating a short link", () => {
    test("returns the link and its edit token once, with the short address", async () => {
        const result = await createLink(ports(), create({ alias: "my-page" }));

        expect(result).toMatchObject({
            ok: true,
            editToken: TOKEN,
            link: { shortUrl: "https://s.toolforge.example/k3xq7m2p", hasPassword: false },
        });
    });

    test("every free check refuses before the allowance is spent", async () => {
        const port = ports();
        const cases: [Record<string, unknown>, string][] = [
            [{ target: "javascript:alert(1)" }, "unsupported_scheme"],
            [{ target: "https://toolforge.example/s/abc" }, "self_referential"],
            [{ target: "not a url" }, "invalid_target"],
            [{ alias: "a" }, "invalid_alias"],
            [{ alias: "admin" }, "alias_reserved"],
            [
                { startsAt: "2026-07-01T00:00:00.000Z", expiresAt: "2026-06-15T00:00:00.000Z" },
                "invalid_schedule",
            ],
            [{ expiresAt: "2020-01-01T00:00:00.000Z" }, "expiry_in_past"],
        ];

        for (const [extra, reason] of cases) {
            expect(await createLink(port, create(extra)), reason).toMatchObject({
                ok: false,
                reason,
            });
        }

        expect(port.calls).toEqual([]);
    });

    test("a spent allowance refuses before the slow password hash", async () => {
        const port = ports({ spendAllowance: async () => false });
        const result = await createLink(port, create({ password: "hunter22" }));

        expect(result).toMatchObject({ ok: false, reason: "quota_exhausted" });
        expect(port.calls).toEqual([]);
    });

    test("no storage is its own refusal", async () => {
        expect(await createLink(ports({ storageReady: () => false }), create())).toMatchObject({
            reason: "storage_unavailable",
        });
    });

    test("a password is hashed after the allowance, and a weak one is refused by name", async () => {
        const port = ports();

        await createLink(port, create({ password: "hunter22" }));
        expect(port.calls.slice(0, 2)).toEqual(["allowance", "hash"]);

        const weak = ports({
            hashPassword: async () => ({ ok: false, reason: "weak_password" }),
        });

        expect(await createLink(weak, create({ password: "abc" }))).toMatchObject({
            reason: "weak_password",
        });
    });

    test("a taken alias is the person's to change", async () => {
        const taken = ports({ create: async () => ({ ok: false, reason: "alias_taken" }) });

        expect(await createLink(taken, create({ alias: "my-page" }))).toMatchObject({
            reason: "alias_taken",
        });
    });
});

describe("listing and re-pointing", () => {
    const list = (tokens: string[]) =>
        linkRequestSchema.parse({ action: "list", tokens }) as Extract<
            LinkRequest,
            { action: "list" }
        >;
    const update = (token: string, target: string) =>
        linkRequestSchema.parse({ action: "update", token, target }) as Extract<
            LinkRequest,
            { action: "update" }
        >;

    test("a list answers what each token reaches and keeps only those", async () => {
        const result = await listLinks(ports(), list([TOKEN, OTHER, "short"]));

        expect(result).toMatchObject({ ok: true, keep: [TOKEN] });
        expect(result.ok && result.links).toHaveLength(1);
    });

    test("a lookup that could not be made keeps the token and says so", async () => {
        const broken = ports({
            find: async () => ({ ok: false, reason: "storage_unavailable" }),
        });

        expect(await listLinks(broken, list([TOKEN]))).toMatchObject({
            ok: false,
            reason: "storage_unavailable",
        });
    });

    test("only the holder of the token can re-point, and only the target changes", async () => {
        const port = ports();

        expect(await updateLink(port, update(OTHER, "https://example.com/b"))).toMatchObject({
            reason: "not_owner",
        });
        expect(port.calls).not.toContain("update");
        expect(await updateLink(port, update(TOKEN, "https://example.com/b"))).toMatchObject({
            ok: true,
            link: { target: "https://example.com/b" },
        });
    });

    test("the new destination is checked as strictly as the first", async () => {
        expect(await updateLink(ports(), update(TOKEN, "ftp://x.test/"))).toMatchObject({
            reason: "unsupported_scheme",
        });
    });
});

describe("the request's shape", () => {
    test("a bad token, a long list or an unknown action is refused at the edge", () => {
        const bad = [
            { action: "update", token: "short", target: "https://example.com" },
            { action: "list", tokens: Array(21).fill(TOKEN) },
            { action: "delete", token: TOKEN },
            {
                action: "create",
                target: "",
                alias: null,
                password: null,
                startsAt: null,
                expiresAt: null,
            },
            {
                action: "create",
                target: "https://e.com",
                alias: null,
                password: null,
                expiresAt: null,
            },
        ];

        for (const body of bad) {
            expect(linkRequestSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
        }
    });

    test("every refusal carries a status that says what class it is", () => {
        for (const reason of LINK_REFUSALS) {
            expect(LINK_STATUS[reason], reason).toBeGreaterThanOrEqual(400);
        }

        expect(LINK_STATUS.quota_exhausted).toBe(429);
        expect(LINK_STATUS.not_owner).toBe(403);
    });
});
