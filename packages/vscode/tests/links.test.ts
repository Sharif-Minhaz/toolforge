import { describe, expect, test } from "bun:test";

import { LINK_REFUSAL_TEXT, runLinks, type LinkDeps, type TokenStore } from "../src/core/links";
import { LINK_REFUSALS } from "@/modules/extension-api/domain/links";

const GH = `gho_${"a".repeat(36)}`;
const TOKEN = "b".repeat(40);

const link = {
    slug: "k3xq7m2p",
    shortUrl: "https://s.example.test/k3xq7m2p",
    target: "https://example.com/a",
    hasPassword: false,
    startsAt: null,
    expiresAt: null,
    scans: 2,
    createdAt: "2026-01-01T00:00:00.000Z",
};

function memory(initial: readonly string[] = []): TokenStore & { held: readonly string[] } {
    const store: TokenStore & { held: readonly string[] } = {
        held: initial,
        read: async () => store.held,
        write: async (tokens) => {
            store.held = tokens;
        },
    };

    return store;
}

function deps(
    respond: (body: Record<string, unknown>) => Response,
    tokens = memory(),
    signedIn = true,
): LinkDeps & { seen: Record<string, unknown>[]; tokens: ReturnType<typeof memory> } {
    const seen: Record<string, unknown>[] = [];

    return {
        seen,
        tokens,
        signIn: {
            token: async () =>
                signedIn
                    ? { ok: true as const, token: GH }
                    : { ok: false as const, reason: "cancelled" as const },
            forget: async () => undefined,
        },
        baseUrl: () => "https://example.test",
        fetch: async (_url, init) => {
            const body = JSON.parse(String(init.body)) as Record<string, unknown>;

            seen.push(body);

            return respond(body);
        },
    };
}

const create = {
    kind: "create",
    target: "https://example.com/a",
    alias: null,
    password: null,
    expiresAt: null,
} as const;

describe("short links from the editor", () => {
    test("a created link's key is kept before the list is read, and the page gets the link, not the key", async () => {
        const tokens = memory();
        const call = deps(
            (body) =>
                body.action === "create"
                    ? Response.json({ ok: true, link, editToken: TOKEN })
                    : Response.json({
                          ok: true,
                          links: [{ ...link, token: TOKEN }],
                          keep: [TOKEN],
                      }),
            tokens,
        );
        const outcome = await runLinks(call, create);

        expect(outcome).toMatchObject({ ok: true, created: { slug: link.slug } });
        expect(call.seen.map((body) => body.action)).toEqual(["create", "list"]);
        expect(tokens.held).toEqual([TOKEN]);
        expect(JSON.stringify(outcome)).not.toContain(TOKEN);
    });

    test("a key survives the list that follows failing", async () => {
        const tokens = memory();
        const outcome = await runLinks(
            deps(
                (body) =>
                    body.action === "create"
                        ? Response.json({ ok: true, link, editToken: TOKEN })
                        : Response.json(
                              { ok: false, reason: "storage_unavailable" },
                              { status: 503 },
                          ),
                tokens,
            ),
            create,
        );

        expect(outcome).toMatchObject({ ok: false, reason: "storage_unavailable" });
        expect(tokens.held).toEqual([TOKEN]);
    });

    test("re-pointing finds the key by the link, and a link this editor does not hold is refused", async () => {
        const call = deps(
            (body) =>
                body.action === "update"
                    ? Response.json({ ok: true, link })
                    : Response.json({
                          ok: true,
                          links: [{ ...link, token: TOKEN }],
                          keep: [TOKEN],
                      }),
            memory([TOKEN]),
        );
        const done = await runLinks(call, {
            kind: "update",
            slug: link.slug,
            target: "https://example.com/b",
        });
        const update = call.seen.find((body) => body.action === "update");

        expect(done.ok).toBe(true);
        expect(update).toMatchObject({ token: TOKEN, target: "https://example.com/b" });

        const stranger = await runLinks(call, {
            kind: "update",
            slug: "nope",
            target: "https://example.com/b",
        });

        expect(stranger).toMatchObject({ ok: false, reason: "not_owner" });
    });

    test("signed out sends nothing, and a full editor sends nothing either", async () => {
        const out = deps(() => Response.json({}), memory(), false);

        expect(await runLinks(out, create)).toMatchObject({ ok: false, reason: "signed_out" });
        expect(out.seen).toEqual([]);

        const full = deps(() => Response.json({}), memory(Array(20).fill(TOKEN)));

        expect(await runLinks(full, create)).toMatchObject({ ok: false, reason: "too_many_links" });
        expect(full.seen).toEqual([]);
    });

    test("every refusal keeps its own name and words", async () => {
        for (const reason of LINK_REFUSALS) {
            const outcome = await runLinks(
                deps(() => Response.json({ ok: false, reason }, { status: 400 })),
                { kind: "list" },
            );

            expect(outcome, reason).toMatchObject({
                ok: false,
                reason,
                summary: LINK_REFUSAL_TEXT[reason],
            });
        }
    });

    test("a list drops the keys of links that no longer exist", async () => {
        const tokens = memory([TOKEN, "c".repeat(40)]);

        await runLinks(
            deps(
                () =>
                    Response.json({ ok: true, links: [{ ...link, token: TOKEN }], keep: [TOKEN] }),
                tokens,
            ),
            { kind: "list" },
        );

        expect(tokens.held).toEqual([TOKEN]);
    });

    test("an answer with no `keep` drops no key", async () => {
        const tokens = memory([TOKEN]);

        await runLinks(
            deps(() => Response.json({ ok: true, links: [] }), tokens),
            { kind: "list" },
        );

        expect(tokens.held).toEqual([TOKEN]);
    });
});
