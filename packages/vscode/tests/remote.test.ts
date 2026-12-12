import { describe, expect, test } from "bun:test";

import {
    callRemote,
    REMOTE_FAILURES,
    REMOTE_FAILURE_TEXT,
    type RemoteCall,
} from "../src/core/remote";

const TOKEN = `gho_${"a".repeat(36)}`;

function call(
    respond: (url: string, init: RequestInit) => Promise<Response>,
): RemoteCall & { seen: { url: string; init: RequestInit }[] } {
    const seen: { url: string; init: RequestInit }[] = [];

    return {
        seen,
        baseUrl: "https://example.test/",
        token: TOKEN,
        operation: "toolforge_domain_inspector_inspect",
        args: { domain: "example.com" },
        fetch: (url, init) => {
            seen.push({ url, init });

            return respond(url, init);
        },
    };
}

const rpc = (result: unknown) => async () => Response.json({ jsonrpc: "2.0", id: 1, result });
const problem = (status: number, reason: string) => async () =>
    new Response(
        JSON.stringify({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32000, message: "x", data: { reason } },
        }),
        {
            status,
            headers: { "content-type": "application/json" },
        },
    );

describe("a call to the server", () => {
    test("is one JSON-RPC tools/call with the token, to the endpoint, whatever trailing slash the setting has", async () => {
        const subject = call(rpc({ structuredContent: { summary: "ok" }, content: [] }));

        await callRemote(subject);

        const sent = subject.seen[0];
        const body = JSON.parse(String(sent?.init.body));

        expect(sent?.url).toBe("https://example.test/api/mcp");
        expect((sent?.init.headers as Record<string, string>).authorization).toBe(
            `Bearer ${TOKEN}`,
        );
        expect((sent?.init.headers as Record<string, string>).accept).toContain("application/json");
        expect(body).toEqual({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: {
                name: "toolforge_domain_inspector_inspect",
                arguments: { domain: "example.com" },
            },
        });
    });

    test("an answer becomes the outcome the tool produced, summary split from data", async () => {
        const result = await callRemote(
            call(
                rpc({
                    structuredContent: { summary: "3 records", records: [1, 2, 3] },
                    content: [],
                }),
            ),
        );

        expect(result).toEqual({
            ok: true,
            outcome: { ok: true, summary: "3 records", data: { records: [1, 2, 3] } },
        });
    });

    test("a refusal by the tool keeps the tool's own reason, and is not a failure of the call", async () => {
        const result = await callRemote(
            call(
                rpc({
                    isError: true,
                    structuredContent: { summary: "No such host", reason: "host_not_found" },
                    content: [],
                }),
            ),
        );

        expect(result).toEqual({
            ok: true,
            outcome: {
                ok: false,
                reason: "host_not_found",
                summary: "No such host",
                data: { reason: "host_not_found" },
            },
        });
    });

    test("falls back to the text block when there is no structured content", async () => {
        const result = await callRemote(call(rpc({ content: [{ type: "text", text: "plain" }] })));

        expect(result.ok && result.outcome.summary).toBe("plain");
    });
});

describe("every way the call can fail has its own name and its own sentence", () => {
    test("nothing reached the server", async () => {
        const result = await callRemote(
            call(async () => {
                throw new TypeError("fetch failed");
            }),
        );

        expect(result).toEqual({
            ok: false,
            reason: "no_connection",
            summary: REMOTE_FAILURE_TEXT.no_connection,
        });
        expect(REMOTE_FAILURE_TEXT.no_connection).toContain("internet connection");
    });

    test("the server did not answer in time", async () => {
        const result = await callRemote({
            ...call(
                (_url, init) =>
                    new Promise((_resolve, reject) =>
                        init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
                    ),
            ),
            timeoutMs: 20,
        });

        expect(result).toMatchObject({ ok: false, reason: "timeout" });
    });

    test("the reader cancelling is not reported as a timeout", async () => {
        const controller = new AbortController();
        const pending = callRemote({
            ...call(
                (_url, init) =>
                    new Promise((_resolve, reject) =>
                        init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
                    ),
            ),
            signal: controller.signal,
        });

        controller.abort();

        expect(await pending).toMatchObject({ ok: false, reason: "no_connection" });
    });

    test("the server's named refusals come through by name", async () => {
        for (const [status, reason] of [
            [401, "github_unverified"],
            [503, "github_unreachable"],
            [403, "github_account_too_new"],
            [429, "rate_limited"],
        ] as const) {
            expect(await callRemote(call(problem(status, reason))), reason).toMatchObject({
                ok: false,
                reason,
            });
        }
    });

    test("an unnamed 401, 429 and 5xx are read by status", async () => {
        const status = (code: number) => async () =>
            Response.json({ error: { message: "x" } }, { status: code });

        expect(await callRemote(call(status(401)))).toMatchObject({ reason: "github_unverified" });
        expect(await callRemote(call(status(429)))).toMatchObject({ reason: "rate_limited" });
        expect(await callRemote(call(status(502)))).toMatchObject({ reason: "server_error" });
        expect(await callRemote(call(status(404)))).toMatchObject({ reason: "bad_response" });
    });

    test("a body that is not JSON-RPC is a bad response, not a crash", async () => {
        expect(
            await callRemote(call(async () => new Response("<html>", { status: 200 }))),
        ).toMatchObject({
            reason: "bad_response",
        });
        expect(await callRemote(call(async () => Response.json({ nothing: true })))).toMatchObject({
            reason: "bad_response",
        });
    });

    test("every failure has a sentence", () => {
        for (const reason of REMOTE_FAILURES) {
            expect(REMOTE_FAILURE_TEXT[reason].length).toBeGreaterThan(10);
        }
    });
});

import { runNetworkTool, type NetworkDeps, type SignIn } from "../src/core/remote";

describe("running a networked tool for the Workbench", () => {
    function deps(
        signIn: Partial<SignIn>,
        respond: Parameters<typeof call>[0],
    ): NetworkDeps & { forgotten: number; calls: number } {
        const state = { forgotten: 0, calls: 0 };

        return Object.assign(state, {
            signIn: {
                token: signIn.token ?? (async () => ({ ok: true as const, token: TOKEN })),
                forget: async () => void (state.forgotten += 1),
            },
            baseUrl: () => "https://example.test",
            fetch: (url: string, init: RequestInit) => {
                state.calls += 1;

                return respond(url, init);
            },
        });
    }

    test("a reader who dismisses the sign-in prompt gets a refusal and nothing is sent", async () => {
        const subject = deps({ token: async () => ({ ok: false, reason: "cancelled" }) }, rpc({}));
        const outcome = await runNetworkTool(subject, "toolforge_x", {});

        expect(outcome).toMatchObject({ kind: "refusal", reason: "signed_out" });
        expect(subject.calls).toBe(0);
    });

    test("an editor with no GitHub sign-in is told so, by the same name", async () => {
        const subject = deps(
            { token: async () => ({ ok: false, reason: "unavailable" }) },
            rpc({}),
        );

        expect(await runNetworkTool(subject, "toolforge_x", {})).toMatchObject({
            kind: "refusal",
            reason: "signed_out",
            summary: expect.stringContaining("not available"),
        });
    });

    test("a good call returns the tool's outcome", async () => {
        const subject = deps(
            {},
            rpc({ structuredContent: { summary: "fine", a: 1 }, content: [] }),
        );

        expect(await runNetworkTool(subject, "toolforge_x", {})).toEqual({
            kind: "outcome",
            outcome: { ok: true, summary: "fine", data: { a: 1 } },
        });
    });

    test("a sign-in the server refused is forgotten, so the next call asks again", async () => {
        const subject = deps({}, problem(401, "github_unverified"));

        expect(await runNetworkTool(subject, "toolforge_x", {})).toMatchObject({
            kind: "refusal",
            reason: "github_unverified",
        });
        expect(subject.forgotten).toBe(1);
    });

    test("no connection is its own refusal and forgets nothing", async () => {
        const subject = deps({}, async () => {
            throw new TypeError("fetch failed");
        });

        expect(await runNetworkTool(subject, "toolforge_x", {})).toMatchObject({
            kind: "refusal",
            reason: "no_connection",
        });
        expect(subject.forgotten).toBe(0);
    });
});
