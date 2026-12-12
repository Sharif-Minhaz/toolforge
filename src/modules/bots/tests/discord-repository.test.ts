import { describe, expect, mock, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";

// `server-only` guards a bundler, not behaviour; stubbed so the route's module loads.
mock.module("server-only", () => ({}));

import { createDiscordApi, isAttachmentUrl } from "../repository/discord-api";

describe("attachment hosts", () => {
    test("only Discord's own CDN over https is fetched", () => {
        expect(isAttachmentUrl("https://cdn.discordapp.com/attachments/1/2/a.png")).toBe(true);
        expect(isAttachmentUrl("https://media.discordapp.net/a")).toBe(true);
        expect(isAttachmentUrl("http://cdn.discordapp.com/a")).toBe(false);
        expect(isAttachmentUrl("https://evil.example/cdn.discordapp.com")).toBe(false);
        expect(isAttachmentUrl("https://cdn.discordapp.com.evil.example/a")).toBe(false);
        expect(isAttachmentUrl("https://user:pw@cdn.discordapp.com/a")).toBe(false);
        expect(isAttachmentUrl("https://169.254.169.254/latest")).toBe(false);
        expect(isAttachmentUrl("not a url")).toBe(false);
    });
});

describe("the Discord API client", () => {
    function client(status = 200, headers: Record<string, string> = {}, body = "ok") {
        const calls: { url: string; init: RequestInit | undefined }[] = [];
        const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
            calls.push({ url: String(url), init });

            return new Response(body, { status, headers });
        }) as typeof fetch;

        return { api: createDiscordApi(fetchImpl), calls };
    }

    test("the placeholder is replaced through the interaction's own webhook", async () => {
        const { api, calls } = client();

        await api.editOriginal("tok", "app", { content: "hi" });

        expect(calls[0]?.url).toBe(
            "https://discord.com/api/v10/webhooks/app/tok/messages/@original",
        );
        expect(calls[0]?.init?.method).toBe("PATCH");
        expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
            content: "hi",
            allowed_mentions: { parse: [] },
        });
    });

    test("a private follow-up carries the ephemeral flag and a public one does not", async () => {
        const { api, calls } = client();

        await api.followUp("t", "a", { content: "x", ephemeral: true });
        await api.followUp("t", "a", { content: "x", ephemeral: false });

        expect(JSON.parse(String(calls[0]?.init?.body)).flags).toBe(64);
        expect(JSON.parse(String(calls[1]?.init?.body)).flags).toBeUndefined();
    });

    test("files go as multipart with a payload describing them", async () => {
        const { api, calls } = client();

        await api.editOriginal("t", "a", {
            content: "see file",
            files: [
                {
                    filename: "result.txt",
                    mime: "text/plain",
                    bytes: new Uint8Array([1]),
                    kind: "document",
                },
            ],
        });

        const form = calls[0]?.init?.body;

        expect(form).toBeInstanceOf(FormData);
        expect(JSON.parse(String((form as FormData).get("payload_json"))).attachments).toEqual([
            { id: 0, filename: "result.txt" },
        ]);
    });

    test("a download from anywhere else is refused without a request", async () => {
        const { api, calls } = client();

        expect(await api.download("https://evil.example/a", 100)).toBeNull();
        expect(calls).toHaveLength(0);
    });

    test("a download over the cap is reported, by header or by length", async () => {
        const declared = client(200, { "content-length": "5000" });
        const actual = client(200, {}, "x".repeat(200));

        expect(await declared.api.download("https://cdn.discordapp.com/a", 100)).toBe("too_large");
        expect(await actual.api.download("https://cdn.discordapp.com/a", 100)).toBe("too_large");
    });

    test("a download is fetched without following redirects", async () => {
        const { api, calls } = client();

        await api.download("https://cdn.discordapp.com/a", 100);

        expect(calls[0]?.init?.redirect).toBe("error");
    });

    test("a failing request is swallowed, not thrown", async () => {
        const api = createDiscordApi((async () => {
            throw new Error("down");
        }) as unknown as typeof fetch);

        await api.editOriginal("t", "a", { content: "x" });
    });
});

describe("the interactions endpoint", async () => {
    const { handleDiscordWebhook } = await import("../repository/discord");
    const pair = generateKeyPairSync("ed25519");
    const publicKey = pair.publicKey
        .export({ format: "der", type: "spki" })
        .subarray(-32)
        .toString("hex");
    const after = () => undefined;

    function signed(body: string, tamper = false) {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const signature = sign(null, Buffer.from(`${timestamp}${body}`), pair.privateKey).toString(
            "hex",
        );

        return new Request("https://x/api/bots/discord", {
            method: "POST",
            headers: {
                "x-signature-ed25519": tamper ? signature.replace(/^./, "0") : signature,
                "x-signature-timestamp": timestamp,
            },
            body,
        });
    }

    function withKey(run: () => Promise<void>) {
        return async () => {
            const before = process.env.DISCORD_PUBLIC_KEY;

            process.env.DISCORD_PUBLIC_KEY = publicKey;

            try {
                await run();
            } finally {
                if (before === undefined) {
                    delete process.env.DISCORD_PUBLIC_KEY;
                } else {
                    process.env.DISCORD_PUBLIC_KEY = before;
                }
            }
        };
    }

    test("without a public key the endpoint is closed", async () => {
        const before = process.env.DISCORD_PUBLIC_KEY;

        delete process.env.DISCORD_PUBLIC_KEY;

        try {
            expect((await handleDiscordWebhook(signed("{}"), after)).status).toBe(503);
        } finally {
            if (before !== undefined) {
                process.env.DISCORD_PUBLIC_KEY = before;
            }
        }
    });

    test(
        "a signed PING is answered with a PONG",
        withKey(async () => {
            const body = JSON.stringify({ id: "1", application_id: "a", token: "t", type: 1 });
            const response = await handleDiscordWebhook(signed(body), after);

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ type: 1 });
        }),
    );

    test(
        "a bad signature is 401 and is never parsed",
        withKey(async () => {
            const response = await handleDiscordWebhook(signed("not json at all", true), after);

            expect(response.status).toBe(401);
        }),
    );

    test(
        "no signature headers at all is 401",
        withKey(async () => {
            const response = await handleDiscordWebhook(
                new Request("https://x", { method: "POST", body: "{}" }),
                after,
            );

            expect(response.status).toBe(401);
        }),
    );

    test(
        "a signed body that is not an interaction is 400",
        withKey(async () => {
            expect((await handleDiscordWebhook(signed('{"nope":1}'), after)).status).toBe(400);
            expect((await handleDiscordWebhook(signed("not json"), after)).status).toBe(400);
        }),
    );

    test(
        "an oversized body is 413 before the signature is even checked",
        withKey(async () => {
            const response = await handleDiscordWebhook(
                new Request("https://x", {
                    method: "POST",
                    headers: { "content-length": "99999999" },
                    body: "{}",
                }),
                after,
            );

            expect(response.status).toBe(413);
        }),
    );

    test(
        "the slow part of a command is handed to after(), not awaited",
        withKey(async () => {
            const scheduled: (() => Promise<void>)[] = [];
            const body = JSON.stringify({
                id: "1",
                application_id: "a",
                token: "t",
                type: 2,
                member: { user: { id: "175928847299117063" } },
                data: {
                    name: "developer",
                    type: 1,
                    options: [{ name: "uuid", type: 1, options: [] }],
                },
            });
            const response = await handleDiscordWebhook(signed(body), (task) => {
                scheduled.push(task);
            });

            expect(await response.json()).toEqual({ type: 5, data: { flags: 64 } });
            expect(scheduled).toHaveLength(1);
        }),
    );
});
