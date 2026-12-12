import { describe, expect, test } from "bun:test";

import { lookupMyIp, ONLINE_FAILURES, ONLINE_FAILURE_TEXT } from "../src/core/online";
import { needsInternet, remoteAccessOf, STUDIOS } from "../src/core/studios";
import { buildContentSecurityPolicy } from "../src/core/webview-html";

const ok = (body: unknown) => async () => Response.json(body);

function lookup(respond: (url: string, init: RequestInit) => Promise<Response>, timeoutMs = 5_000) {
    const seen: { url: string; init: RequestInit }[] = [];

    return {
        seen,
        run: () =>
            lookupMyIp({
                baseUrl: "https://example.test/",
                timeoutMs,
                fetch: (url, init) => {
                    seen.push({ url, init });

                    return respond(url, init);
                },
            }),
    };
}

describe("What Is My IP, from the editor", () => {
    test("asks the JSON route, with no credential, and keeps what was read", async () => {
        const call = lookup(ok({ ip: "203.0.113.9", version: 4, asn: null, country: "BD" }));
        const answer = await call.run();

        expect(call.seen[0]?.url).toBe("https://example.test/api/ip?format=json");
        expect(new Headers(call.seen[0]?.init.headers).has("authorization")).toBe(false);
        expect(answer).toEqual({
            ok: true,
            rows: [
                { field: "ip", value: "203.0.113.9" },
                { field: "version", value: "4" },
                { field: "country", value: "BD" },
            ],
        });
    });

    test("each way it fails is its own named state", async () => {
        const refused = await lookup(async () => {
            throw new TypeError("fetch failed");
        }).run();
        const slow = await lookup(
            (_url, init) =>
                new Promise<Response>((_resolve, reject) => {
                    init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
                }),
            20,
        ).run();
        const broken = await lookup(async () => new Response("no", { status: 502 })).run();
        const odd = await lookup(ok({ ip: { nested: true } })).run();
        const noAddress = await lookup(ok({ version: 4 })).run();
        const notJson = await lookup(async () => new Response("<html>", { status: 200 })).run();

        expect(refused).toMatchObject({ ok: false, reason: "no_connection" });
        expect(slow).toMatchObject({ ok: false, reason: "timeout" });
        expect(broken).toMatchObject({ ok: false, reason: "server_error" });
        expect(odd).toMatchObject({ ok: false, reason: "bad_response" });
        expect(noAddress).toMatchObject({ ok: false, reason: "bad_response" });
        expect(notJson).toMatchObject({ ok: false, reason: "bad_response" });
    });

    test("every failure has text that names the cause", () => {
        for (const reason of ONLINE_FAILURES) {
            expect(ONLINE_FAILURE_TEXT[reason].length, reason).toBeGreaterThan(10);
        }
    });
});

describe("pages that reach beyond the editor", () => {
    const input = { cspSource: "https://example.invalid", nonce: "NONCE" } as const;

    test("the speed tab may reach Cloudflare's host and nothing else, and runs no WebAssembly", () => {
        const speed = buildContentSecurityPolicy({ ...input, remote: "speed" });

        expect(speed).toContain("connect-src https://speed.cloudflare.com");
        expect(speed).not.toContain("wasm-unsafe-eval");
        expect(speed).not.toContain("unsafe-inline");
        expect(speed).toContain("script-src 'nonce-NONCE';");
        expect(speed).not.toContain("worker-src");
    });

    test("the strict page reaches nothing", () => {
        expect(buildContentSecurityPolicy({ ...input, remote: null })).not.toContain("connect-src");
    });

    test("the speed test needs a remote tab and the address lookup does not", () => {
        expect(remoteAccessOf("speed")).toBe("speed");
        expect(remoteAccessOf("background")).toBe("models");
        expect(remoteAccessOf("myip")).toBeNull();
        expect(STUDIOS["my-ip"]).toBe("myip");
        expect(needsInternet("myip")).toBe(true);
        expect(needsInternet("speed")).toBe(true);
        expect(needsInternet("compress")).toBe(false);
    });
});
