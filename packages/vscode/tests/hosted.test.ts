import { describe, expect, test } from "bun:test";

import {
    HOSTED_REFUSAL_TEXT,
    runHosted,
    type HostedDeps,
    type SecretStore,
} from "../src/core/hosted";
import {
    HOSTED_REFUSALS,
    HOSTED_SERVICES as SERVER_SERVICES,
} from "@/modules/extension-api/domain/hosted";
import { HOSTED_SERVICES } from "../src/core/hosted-services";

const TOKEN = `gho_${"a".repeat(36)}`;
const SECRET = "s".repeat(32);
const NEW_SECRET = "n".repeat(32);

function server() {
    return {
        id: "0b9f4c8e-5b0a-4c6e-9a43-3d5f5d3b7a10",
        key: "payments",
        name: "Payments",
        isPaused: false,
        access: "PRIVATE" as const,
        hasAccessToken: true,
        shapeCount: 2,
        recordCount: 5,
        createdAt: "2026-01-01T00:00:00.000Z",
        url: "https://json.example.test/payments",
    };
}

function memory(initial: readonly string[] = []): SecretStore & { held: readonly string[] } {
    const store: SecretStore & { held: readonly string[] } = {
        held: initial,
        read: async () => store.held,
        write: async (_service, secrets) => {
            store.held = secrets;
        },
    };

    return store;
}

type Seen = { body: Record<string, unknown>; authorization: string | null };

function deps(
    respond: (body: Record<string, unknown>) => Response | Promise<Response>,
    overrides: Partial<HostedDeps> & { secrets?: SecretStore } = {},
): HostedDeps & { seen: Seen[]; state: { forgot: number } } {
    const seen: Seen[] = [];
    const state = { forgot: 0 };

    return Object.assign(
        {
            signIn: {
                token: async () => ({ ok: true as const, token: TOKEN }),
                forget: async () => {
                    state.forgot += 1;
                },
            },
            baseUrl: () => "https://example.test/",
            secrets: memory(),
            fetch: async (_url: string, init: RequestInit) => {
                const body = JSON.parse(String(init.body)) as Record<string, unknown>;

                seen.push({
                    body,
                    authorization: new Headers(init.headers).get("authorization"),
                });

                return respond(body);
            },
            seen,
            state,
        },
        overrides,
    ) as HostedDeps & { seen: Seen[]; state: { forgot: number } };
}

const refusal = (reason: string, status: number, extra: Record<string, unknown> = {}) =>
    Response.json({ ok: false, reason, ...extra }, { status });

describe("hosted servers from the editor", () => {
    test("the page's list of services is the server's", () => {
        expect([...HOSTED_SERVICES]).toEqual([...SERVER_SERVICES]);
    });

    test("listing sends the held secrets and keeps exactly the ones the server matched", async () => {
        const secrets = memory([SECRET, "x".repeat(32)]);
        const call = deps(() => Response.json({ ok: true, servers: [server()], keep: [SECRET] }), {
            secrets,
        });
        const outcome = await runHosted(call, "json-server", { kind: "list" });

        expect(outcome).toMatchObject({ ok: true, recoveryKey: null });
        expect(call.seen[0]?.authorization).toBe(`Bearer ${TOKEN}`);
        expect(call.seen[0]?.body).toMatchObject({
            action: "list",
            service: "json-server",
            secrets: [SECRET, "x".repeat(32)],
        });
        // The stale one is gone, so it stops taking a slot.
        expect(secrets.held).toEqual([SECRET]);
        // The secret never reaches the page.
        expect(JSON.stringify(outcome)).not.toContain(SECRET);
    });

    test("creating keeps the new secret before reading the list, and returns the recovery key once", async () => {
        const secrets = memory([SECRET]);
        const call = deps(
            (body) =>
                body.action === "create"
                    ? Response.json({
                          ok: true,
                          server: server(),
                          secret: NEW_SECRET,
                          recoveryKey: "ABCD-EFGH-JKMN-PQRS",
                      })
                    : Response.json({
                          ok: true,
                          servers: [server(), server()],
                          keep: [NEW_SECRET, SECRET],
                      }),
            { secrets },
        );
        const outcome = await runHosted(call, "graphql-server", {
            kind: "create",
            name: "Payments",
            key: "",
            document: "",
            access: "PRIVATE",
        });

        expect(outcome).toMatchObject({ ok: true, recoveryKey: "ABCD-EFGH-JKMN-PQRS" });
        expect(call.seen.map((entry) => entry.body.action)).toEqual(["create", "list"]);
        // The list that followed was asked with the new secret as well.
        expect(call.seen[1]?.body.secrets).toEqual([NEW_SECRET, SECRET]);
        expect(secrets.held).toEqual([NEW_SECRET, SECRET]);
    });

    test("a created server's secret survives the list that follows failing", async () => {
        const secrets = memory();
        const call = deps(
            (body) =>
                body.action === "create"
                    ? Response.json({
                          ok: true,
                          server: server(),
                          secret: NEW_SECRET,
                          recoveryKey: "K",
                      })
                    : refusal("storage_unavailable", 503),
            { secrets },
        );
        const outcome = await runHosted(call, "json-server", {
            kind: "create",
            name: "x",
            key: "",
            document: "",
            access: "PRIVATE",
        });

        expect(outcome).toMatchObject({ ok: false, reason: "storage_unavailable" });
        expect(secrets.held).toEqual([NEW_SECRET]);
    });

    test("removing asks, then lists again, and the removed server's secret is dropped", async () => {
        const secrets = memory([SECRET]);
        const call = deps(
            (body) =>
                body.action === "remove"
                    ? Response.json({ ok: true })
                    : Response.json({ ok: true, servers: [], keep: [] }),
            { secrets },
        );
        const outcome = await runHosted(call, "json-server", {
            kind: "remove",
            serverId: server().id,
        });

        expect(outcome).toEqual({ ok: true, servers: [], recoveryKey: null, accessToken: null });
        expect(secrets.held).toEqual([]);
    });

    test("each refusal keeps its own name and its own words", async () => {
        for (const reason of HOSTED_REFUSALS) {
            const outcome = await runHosted(
                deps(() => refusal(reason, 400)),
                "json-server",
                { kind: "list" },
            );

            expect(outcome, reason).toMatchObject({
                ok: false,
                reason,
                summary: HOSTED_REFUSAL_TEXT[reason],
            });
        }
    });

    test("a document that does not parse says where", async () => {
        const outcome = await runHosted(
            deps(() => refusal("invalid_document", 400, { line: 4, column: 9 })),
            "json-server",
            { kind: "create", name: "x", key: "", document: "{", access: "OPEN" },
        );

        expect(outcome).toMatchObject({
            ok: false,
            reason: "invalid_document",
            line: 4,
            column: 9,
        });
    });

    test("signed out sends nothing at all", async () => {
        const call = deps(() => Response.json({ ok: true, servers: [], keep: [] }), {
            signIn: {
                token: async () => ({ ok: false as const, reason: "cancelled" as const }),
                forget: async () => undefined,
            },
        });
        const outcome = await runHosted(call, "json-server", { kind: "list" });

        expect(outcome).toMatchObject({ ok: false, reason: "signed_out" });
        expect(call.seen).toEqual([]);
    });

    test("GitHub refusing the token forgets it, so the next call asks again", async () => {
        const call = deps(() => refusal("github_unverified", 401));
        const outcome = await runHosted(call, "json-server", { kind: "list" });

        expect(outcome).toMatchObject({ ok: false, reason: "github_unverified" });
        expect(call.state.forgot).toBe(1);
    });

    test("no connection, a slow server, a limit and nonsense are four different states", async () => {
        const offline = await runHosted(
            deps(() => {
                throw new TypeError("fetch failed");
            }),
            "json-server",
            { kind: "list" },
        );
        const slow = await runHosted(
            {
                ...deps(() => Response.json({})),
                timeoutMs: 20,
                fetch: (_url, init) =>
                    new Promise<Response>((_resolve, reject) => {
                        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
                    }),
            },
            "json-server",
            { kind: "list" },
        );
        const limited = await runHosted(
            deps(() => new Response("{}", { status: 429 })),
            "json-server",
            { kind: "list" },
        );
        const odd = await runHosted(
            deps(() => Response.json({ hello: 1 })),
            "json-server",
            {
                kind: "list",
            },
        );

        expect(offline).toMatchObject({ ok: false, reason: "no_connection" });
        expect(slow).toMatchObject({ ok: false, reason: "timeout" });
        expect(limited).toMatchObject({ ok: false, reason: "bad_response" });
        expect(odd).toMatchObject({ ok: false, reason: "bad_response" });
    });
});
