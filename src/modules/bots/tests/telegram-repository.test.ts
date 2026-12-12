import { describe, expect, mock, test } from "bun:test";

// The webhook module is `server-only`, which refuses to load outside a server
// build. Stubbed to nothing here; it guards a bundler, not behaviour.
mock.module("server-only", () => ({}));

import { BOT_OPERATIONS } from "../domain/catalogue";
import {
    TELEGRAM_ALLOWED_UPDATES,
    TELEGRAM_MAX_COMMANDS,
    telegramCommandList,
} from "../domain/telegram-commands";
import { createTelegramApi, stripTags } from "../repository/telegram-api";

describe("command menu", () => {
    test("every tool is in it, within Telegram's limits", () => {
        const list = telegramCommandList();

        expect(list.length).toBeLessThanOrEqual(TELEGRAM_MAX_COMMANDS);

        for (const entry of list) {
            expect(entry.command).toMatch(/^[a-z0-9_]{1,32}$/);
            expect(entry.description.length).toBeGreaterThanOrEqual(3);
            expect(entry.description.length).toBeLessThanOrEqual(256);
        }

        const commands = new Set(list.map((entry) => entry.command));

        expect(commands.size).toBe(list.length);

        for (const operation of BOT_OPERATIONS) {
            expect(commands.has(operation.command)).toBe(true);
        }
    });

    test("only the update kinds the bot reads are requested", () => {
        expect([...TELEGRAM_ALLOWED_UPDATES]).toEqual([
            "message",
            "callback_query",
            "inline_query",
        ]);
    });
});

describe("the Telegram API client", () => {
    function client(responses: readonly unknown[]) {
        const calls: { url: string; body: string }[] = [];
        let index = 0;
        const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
            calls.push({ url: String(url), body: typeof init?.body === "string" ? init.body : "" });
            const next = responses[index];

            index += 1;

            return new Response(JSON.stringify(next), { status: 200 });
        }) as typeof fetch;

        return { api: createTelegramApi("TOKEN", fetchImpl), calls };
    }

    test("a sent message returns its id", async () => {
        const { api, calls } = client([{ ok: true, result: { message_id: 9 } }]);

        expect(await api.sendMessage({ chatId: 1, text: "hi" })).toBe(9);
        expect(calls[0]?.url).toBe("https://api.telegram.org/botTOKEN/sendMessage");
        expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({ parse_mode: "HTML" });
    });

    test("a refusal is null, which is how a blocked person is noticed", async () => {
        const { api } = client([{ ok: false, error_code: 403 }]);

        expect(await api.sendMessage({ chatId: 1, text: "hi" })).toBeNull();
    });

    test("markup Telegram cannot parse is resent as plain text rather than lost", async () => {
        const { api, calls } = client([
            { ok: false, error_code: 400 },
            { ok: true, result: { message_id: 3 } },
        ]);

        expect(await api.sendMessage({ chatId: 1, text: "<b>x &amp; y</b>" })).toBe(3);

        const retry = JSON.parse(calls[1]?.body ?? "{}") as Record<string, unknown>;

        expect(retry.text).toBe("x & y");
        expect(retry.parse_mode).toBeUndefined();
    });

    test("a file over the limit is reported without being downloaded", async () => {
        const { api, calls } = client([
            { ok: true, result: { file_path: "a/b", file_size: 9_000_000 } },
        ]);

        expect(await api.download("f", 2_000_000)).toBe("too_large");
        expect(calls).toHaveLength(1);
    });

    test("a network failure is null, not a throw", async () => {
        const api = createTelegramApi("T", (async () => {
            throw new Error("boom");
        }) as unknown as typeof fetch);

        expect(await api.sendMessage({ chatId: 1, text: "x" })).toBeNull();
    });

    test("stripTags leaves the words and unescapes the entities", () => {
        expect(stripTags("<pre>a &lt; b</pre>")).toBe("a < b");
    });
});

describe("the webhook gate", async () => {
    const { handleTelegramWebhook } = await import("../repository/telegram");

    const original = { ...process.env };

    function withEnv(values: Record<string, string>, run: () => Promise<void>) {
        return async () => {
            Object.assign(process.env, values);

            try {
                await run();
            } finally {
                for (const key of Object.keys(values)) {
                    if (original[key] === undefined) {
                        delete process.env[key];
                    } else {
                        process.env[key] = original[key];
                    }
                }
            }
        };
    }

    const configured = {
        TELEGRAM_BOT_TOKEN: "t",
        TELEGRAM_WEBHOOK_SECRET: "right",
        TELEGRAM_BOT_USERNAME: "toolforge_bot",
    };
    const after = () => undefined;

    test(
        "without configuration the route is closed",
        withEnv(
            { TELEGRAM_BOT_TOKEN: "", TELEGRAM_WEBHOOK_SECRET: "", TELEGRAM_BOT_USERNAME: "" },
            async () => {
                const response = await handleTelegramWebhook(
                    new Request("https://x/api/bots/telegram", { method: "POST", body: "{}" }),
                    after,
                );

                expect(response.status).toBe(503);
            },
        ),
    );

    test(
        "a wrong or missing secret is 401 before the body is read",
        withEnv(configured, async () => {
            const body = new Request("https://x", { method: "POST", body: "not json" });
            const wrong = await handleTelegramWebhook(
                new Request("https://x", {
                    method: "POST",
                    headers: { "x-telegram-bot-api-secret-token": "wrong" },
                    body: "not json",
                }),
                after,
            );
            const missing = await handleTelegramWebhook(body, after);

            expect(wrong.status).toBe(401);
            expect(missing.status).toBe(401);
        }),
    );

    test(
        "a right secret with a body that is not JSON is 400",
        withEnv(configured, async () => {
            const response = await handleTelegramWebhook(
                new Request("https://x", {
                    method: "POST",
                    headers: { "x-telegram-bot-api-secret-token": "right" },
                    body: "not json",
                }),
                after,
            );

            expect(response.status).toBe(400);
        }),
    );

    test(
        "an oversized update is 413",
        withEnv(configured, async () => {
            const response = await handleTelegramWebhook(
                new Request("https://x", {
                    method: "POST",
                    headers: {
                        "x-telegram-bot-api-secret-token": "right",
                        "content-length": String(10_000_000),
                    },
                    body: "{}",
                }),
                after,
            );

            expect(response.status).toBe(413);
        }),
    );

    test(
        "an update we do not model is acknowledged, not retried",
        withEnv(configured, async () => {
            const response = await handleTelegramWebhook(
                new Request("https://x", {
                    method: "POST",
                    headers: { "x-telegram-bot-api-secret-token": "right" },
                    body: JSON.stringify({ not: "an update" }),
                }),
                after,
            );

            expect(response.status).toBe(200);
        }),
    );

    test(
        "with no database the update is dropped, never run unmetered",
        withEnv({ ...configured, DATABASE_URL: "", MCP_IP_SALT: "" }, async () => {
            let ran = false;
            const response = await handleTelegramWebhook(
                new Request("https://x", {
                    method: "POST",
                    headers: { "x-telegram-bot-api-secret-token": "right" },
                    body: JSON.stringify({
                        update_id: 5,
                        message: {
                            message_id: 1,
                            chat: { id: 1, type: "private" },
                            from: { id: 1 },
                            text: "/base64 hi",
                        },
                    }),
                }),
                () => {
                    ran = true;
                },
            );

            expect(response.status).toBe(200);
            expect(ran).toBe(false);
        }),
    );
});
