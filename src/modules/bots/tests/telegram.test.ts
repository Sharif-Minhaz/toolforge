import { describe, expect, test } from "bun:test";

import { callerFor, runOperation } from "../domain/run";
import {
    MAX_CALLBACK_BYTES,
    decodeCallback,
    encodeCallback,
    formatTelegram,
    isTelegramRequest,
    parseCommand,
    promptLine,
    readPromptLine,
    telegramUpdateSchema,
} from "../domain/telegram";
import { BOT_OPERATIONS, allCategories } from "../domain/catalogue";
import {
    handleTelegramUpdate,
    type PersonSettings,
    type TelegramApi,
    type TelegramPorts,
} from "../domain/telegram-handler";
import type { RunResult } from "../domain/run";

describe("webhook secret", () => {
    test("the right secret passes, a wrong or missing one does not", () => {
        expect(isTelegramRequest("s3cret", "s3cret")).toBe(true);
        expect(isTelegramRequest("s3creT", "s3cret")).toBe(false);
        expect(isTelegramRequest(null, "s3cret")).toBe(false);
    });

    test("an unset secret refuses everything, including an empty header", () => {
        expect(isTelegramRequest("", "")).toBe(false);
        expect(isTelegramRequest("anything", "  ")).toBe(false);
    });
});

describe("parseCommand", () => {
    test("splits the command from its text, keeping the text untouched", () => {
        expect(parseCommand("/base64 hello  world\nline 2", "bot")).toEqual({
            name: "base64",
            rest: "hello  world\nline 2",
        });
    });

    test("a command addressed to another bot is not ours, and one to us is", () => {
        expect(parseCommand("/slug@other_bot Hi", "my_bot")).toBeNull();
        expect(parseCommand("/slug@My_Bot Hi", "my_bot")).toEqual({ name: "slug", rest: "Hi" });
    });

    test("plain text is not a command", () => {
        expect(parseCommand("hello", "bot")).toBeNull();
    });

    test("an iOS dash before a flag is read as two hyphens", () => {
        expect(parseCommand("/uuid —version 7", "bot")?.rest).toBe("--version 7");
    });
});

describe("callback data", () => {
    test("every callback round-trips and fits Telegram's 64 bytes", () => {
        const categories = allCategories();
        const longest = BOT_OPERATIONS.map((operation) => operation.command).sort(
            (a, b) => b.length - a.length,
        )[0] as string;
        const samples = [
            { kind: "categories" },
            { kind: "category", category: categories[0] },
            { kind: "operation", command: longest },
            { kind: "choose", command: longest, field: 12, option: 5 },
            { kind: "delete" },
            { kind: "language", language: "bn" },
            { kind: "delay", seconds: 3600 },
        ] as const;

        for (const sample of samples) {
            const data = encodeCallback(sample);

            expect(new TextEncoder().encode(data).length).toBeLessThanOrEqual(MAX_CALLBACK_BYTES);
            expect(decodeCallback(data, categories)).toEqual(sample);
        }
    });

    test("garbage decodes to nothing rather than to a guess", () => {
        const categories = allCategories();

        for (const bad of ["", "z", "c:nope", "s:a:b:c", "l:fr", "d:-1", "o:"]) {
            expect(decodeCallback(bad, categories)).toBeNull();
        }
    });
});

describe("prompt line", () => {
    test("holds the command and options, and is read back", () => {
        const line = promptLine("base64", "--mode decode");

        expect(readPromptLine(`${line}\nSend the text`)).toEqual({
            command: "base64",
            flags: "--mode decode",
        });
        expect(readPromptLine("Send the text")).toBeNull();
    });
});

describe("formatting", () => {
    const answer = {
        ok: true,
        reason: null,
        summary: "s",
        body: "a<b",
        isJson: false,
        files: [],
    };

    test("a short answer is a code span, escaped", () => {
        expect(formatTelegram(answer, { secret: false })).toBe("<code>a&lt;b</code>");
    });

    test("a secret is a spoiler and never a code block", () => {
        expect(formatTelegram(answer, { secret: true })).toBe("<tg-spoiler>a&lt;b</tg-spoiler>");
    });

    test("a refusal leads with the summary", () => {
        expect(
            formatTelegram(
                { ...answer, ok: false, reason: "x", summary: "Nope", body: "why" },
                { secret: false },
            ),
        ).toBe("Nope\n<pre>why</pre>");
    });
});

describe("update schema", () => {
    test("an update with extra fields still parses", () => {
        expect(
            telegramUpdateSchema.safeParse({
                update_id: 1,
                message: {
                    message_id: 2,
                    chat: { id: 3, type: "private", first_name: "x" },
                    date: 1,
                    text: "/help",
                },
            }).success,
        ).toBe(true);
    });

    test("an update with no id is refused", () => {
        expect(telegramUpdateSchema.safeParse({ message: {} }).success).toBe(false);
    });
});

// ---------------------------------------------------------------- the handler

type Sent = {
    readonly kind: "message" | "file" | "edit" | "delete" | "callback" | "inline";
    readonly chatId?: number;
    readonly text?: string;
    readonly markup?: unknown;
    readonly filename?: string;
};

function build(options: {
    settings?: Partial<PersonSettings>;
    blockPrivate?: boolean;
    run?: (command: string) => RunResult | null;
}) {
    const sent: Sent[] = [];
    const deletions: { chatId: number; messageId: number; after: number }[] = [];
    let nextId = 100;
    const store = { language: null as string | null, deleteAfterSeconds: 600, ...options.settings };

    const api: TelegramApi = {
        sendMessage: async ({ chatId, text, markup }) => {
            if (options.blockPrivate === true && chatId === 7) {
                return null;
            }

            sent.push({ kind: "message", chatId, text, markup });
            nextId += 1;

            return nextId;
        },
        editMessage: async ({ chatId, text, markup }) => {
            sent.push({ kind: "edit", chatId, text, markup });
        },
        sendFile: async ({ chatId, file }) => {
            sent.push({ kind: "file", chatId, filename: file.filename });
            nextId += 1;

            return nextId;
        },
        deleteMessage: async (chatId, messageId) => {
            sent.push({ kind: "delete", chatId, text: String(messageId) });
        },
        answerCallback: async () => {
            sent.push({ kind: "callback" });
        },
        answerInline: async (input) => {
            sent.push({ kind: "inline", text: JSON.stringify(input) });
        },
        download: async () => new Uint8Array([1, 2, 3]),
    };

    const ports: TelegramPorts = {
        api,
        botUsername: "toolforge_bot",
        run: async (operation, personId, args) => {
            const forced = options.run?.(operation.command);

            if (forced !== undefined && forced !== null) {
                return forced;
            }

            return runOperation(
                {
                    now: () => new Date("2026-12-12T00:00:00Z"),
                    spend: async () => ({ allowed: true, retryAfterSeconds: 1 }),
                },
                { platform: "telegram", personId, operation, args },
            );
        },
        settings: {
            get: async () => store,
            set: async (_id, patch) => {
                Object.assign(store, patch);
            },
        },
        scheduleDelete: async (chatId, messageId, after) => {
            deletions.push({ chatId, messageId, after });
        },
    };

    return { ports, sent, deletions, store };
}

function text(
    body: string,
    extra: {
        chat?: "private" | "supergroup";
        chatId?: number;
        replied?: string;
        repliedBot?: boolean;
        userId?: number;
        lang?: string;
    } = {},
) {
    const chatId = extra.chatId ?? (extra.chat === "supergroup" ? -100 : 7);

    return telegramUpdateSchema.parse({
        update_id: 1,
        message: {
            message_id: 50,
            from: { id: extra.userId ?? 7, language_code: extra.lang ?? "en" },
            chat: { id: chatId, type: extra.chat ?? "private" },
            text: body,
            ...(extra.replied === undefined
                ? {}
                : {
                      reply_to_message: {
                          message_id: 40,
                          from: { id: 99, is_bot: extra.repliedBot === true },
                          chat: { id: chatId, type: extra.chat ?? "private" },
                          text: extra.replied,
                      },
                  }),
        },
    });
}

const messages = (sent: readonly Sent[]) => sent.filter((entry) => entry.kind === "message");

describe("the Telegram handler", () => {
    test("a direct command answers with the result in a code span", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/base64 hello"), ports);

        expect(messages(sent)[0]?.text).toBe("<code>aGVsbG8=</code>");
    });

    test("options before the text reach the tool", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/hash_generate --algorithm sha256 abc"), ports);

        expect(messages(sent)[0]?.text).toContain(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        );
    });

    test("an unknown flag is refused by name, not dropped", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/uuid --bytes 64"), ports);

        expect(messages(sent)[0]?.text).toContain("--bytes");
    });

    test("replying to a message uses its text", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(
            text("/base64", { chat: "supergroup", replied: "from reply" }),
            ports,
        );

        expect(messages(sent)[0]?.text).toContain("ZnJvbSByZXBseQ==");
    });

    test("a command with no text asks for it, carrying the tool in the prompt", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/slug"), ports);

        const first = messages(sent)[0];

        expect(first?.text?.startsWith("▸ /slug")).toBe(true);
    });

    test("answering a prompt runs the tool with the options it carried", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(
            text("aGVsbG8=", {
                replied: "▸ /base64 --mode decode\nSend the text",
                repliedBot: true,
            }),
            ports,
        );

        expect(messages(sent)[0]?.text).toBe("<code>hello</code>");
    });

    test("free text in a group is ignored, and in a private chat points at /tools", async () => {
        const group = build({});
        const priv = build({});

        await handleTelegramUpdate(text("hello", { chat: "supergroup" }), group.ports);
        await handleTelegramUpdate(text("hello"), priv.ports);

        expect(group.sent).toHaveLength(0);
        expect(messages(priv.sent)).toHaveLength(1);
    });

    test("a command for another bot is ignored", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/slug@other_bot Hello"), ports);

        expect(sent).toHaveLength(0);
    });

    test("a tool the chat cannot run answers with a link to its page", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/image_compressor"), ports);

        expect(JSON.stringify(messages(sent)[0]?.markup)).toContain("/tools/image-compressor");
    });

    test("an unknown command points at /tools", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/nope"), ports);

        expect(messages(sent)[0]?.text).toContain("/tools");
    });

    test("the language follows the client, and Bangla chrome is used for a bn client", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/nope", { lang: "bn" }), ports);

        expect(messages(sent)[0]?.text).toContain("আমি চিনি না");
    });

    test("a limiter refusal is shown in words, with the wait", async () => {
        const { ports, sent } = build({
            run: () => ({ kind: "refused", reason: "rate_limited", retryAfterSeconds: 12 }),
        });

        await handleTelegramUpdate(text("/base64 hi"), ports);

        expect(messages(sent)[0]?.text).toContain("12 s");
    });

    test("a long result is attached as a file, never cut", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text(`/base64 ${"a".repeat(4000)}`), ports);

        expect(sent.some((entry) => entry.kind === "file" && entry.filename === "result.txt")).toBe(
            true,
        );
    });

    test("a secret generated in a private chat is a spoiler, scheduled for deletion, with a delete button", async () => {
        const { ports, sent, deletions } = build({ settings: { deleteAfterSeconds: 60 } });

        await handleTelegramUpdate(text("/password --length 16"), ports);

        const first = messages(sent)[0];

        expect(first?.text).toContain("<tg-spoiler>");
        expect(JSON.stringify(first?.markup)).toContain('"callback_data":"x"');
        expect(deletions.length).toBe(2);
        expect(deletions.every((entry) => entry.after === 60)).toBe(true);
    });

    test("a secret asked for in a group goes to the private chat, never the group", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/password", { chat: "supergroup" }), ports);

        const toGroup = messages(sent).filter((entry) => entry.chatId === -100);
        const toPerson = messages(sent).filter((entry) => entry.chatId === 7);

        expect(toPerson[0]?.text).toContain("<tg-spoiler>");
        expect(toGroup).toHaveLength(1);
        expect(toGroup[0]?.text).not.toContain("<tg-spoiler>");
    });

    test("if the person never started the bot, the group gets a button and no secret", async () => {
        const { ports, sent } = build({ blockPrivate: true });

        await handleTelegramUpdate(text("/password", { chat: "supergroup" }), ports);

        const every = JSON.stringify(sent);

        expect(every).not.toContain("tg-spoiler");
        expect(every).toContain("t.me/toolforge_bot?start=password");
    });

    test("a key typed into a secret tool is deleted from the chat", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/jwt_sign --secret k {}"), ports);

        expect(sent.some((entry) => entry.kind === "delete" && entry.chatId === 7)).toBe(true);
    });

    test("a tool that needs a passphrase shows the whole line to send, not a schema error", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/aes"), ports);

        expect(messages(sent)).toHaveLength(1);
        expect(messages(sent)[0]?.text).toContain('<code>/aes --secret "SECRET" TEXT</code>');
        expect(sent.some((entry) => entry.kind === "delete")).toBe(false);
    });

    test("text without the passphrase is removed, never echoed, and the choice is kept", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/aes --direction decrypt hunter2"), ports);

        expect(sent.some((entry) => entry.kind === "delete" && entry.chatId === 7)).toBe(true);
        expect(messages(sent)[0]?.text).toContain("/aes --direction decrypt --secret");
        expect(JSON.stringify(messages(sent))).not.toContain("hunter2");
    });

    test("with the passphrase on the same line, AES runs", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text('/aes --secret "my pass phrase" 12345'), ports);

        const every = JSON.stringify(messages(sent));

        expect(every).toContain("tg-spoiler");
        expect(every).not.toContain("--secret");
    });

    test("what AES encrypts in chat, the reply's own block decrypts", async () => {
        const first = build({});

        await handleTelegramUpdate(text("/aes --secret pw attack at dawn"), first.ports);

        const spoiler = /<tg-spoiler>([\s\S]*?)<\/tg-spoiler>/.exec(
            messages(first.sent)[0]?.text ?? "",
        );
        const block = spoiler?.[1] ?? "";

        expect(block).toContain("--salt-hex");
        expect(block).toContain("--iv-hex");

        const second = build({});

        await handleTelegramUpdate(text(`/aes --secret pw ${block}`), second.ports);

        expect(messages(second.sent)[0]?.text).toContain("attack at dawn");
    });

    test("a photo sent as a photo still reaches the PDF converter, at its largest", async () => {
        const { ports, sent } = build({});
        const fetched: string[] = [];
        let received: Record<string, unknown> = {};

        await handleTelegramUpdate(
            telegramUpdateSchema.parse({
                update_id: 3,
                message: {
                    message_id: 52,
                    from: { id: 7, language_code: "en" },
                    chat: { id: 7, type: "private" },
                    caption: "/pdf_converter",
                    photo: [{ file_id: "small" }, { file_id: "large" }],
                },
            }),
            {
                ...ports,
                api: {
                    ...ports.api,
                    download: async (fileId) => {
                        fetched.push(fileId);

                        return new Uint8Array([0xff, 0xd8, 0xff]);
                    },
                },
                run: async (operation, person, args) => {
                    received = args;

                    return ports.run(operation, person, args);
                },
            },
        );

        expect(fetched).toEqual(["large"]);
        expect(received).toMatchObject({ filename: "photo.jpg", encoding: "base64" });
        expect(messages(sent)[0]?.text ?? "").not.toContain("compressed");
    });

    test("a picture only a browser can open is told what the converter reads", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(
            telegramUpdateSchema.parse({
                update_id: 2,
                message: {
                    message_id: 51,
                    from: { id: 7, language_code: "en" },
                    chat: { id: 7, type: "private" },
                    caption: "/pdf_converter",
                    document: { file_id: "f", file_name: "cats.webp" },
                },
            }),
            ports,
        );

        expect(messages(sent)).toHaveLength(1);
        expect(messages(sent)[0]?.text).toContain(".docx");
    });

    test("in a group, a missing passphrase points at the private chat", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/aes", { chat: "supergroup" }), ports);

        expect(JSON.stringify(sent)).toContain("t.me/toolforge_bot?start=aes");
    });

    test("a second required text is asked for the same way", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/regex"), ports);

        expect(messages(sent)[0]?.text).toContain("--test-string");
    });

    test("a plain tool never deletes the caller's message", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(text("/base64 hi"), ports);

        expect(sent.some((entry) => entry.kind === "delete")).toBe(false);
    });

    test("the delete button removes the message it is on", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(
            telegramUpdateSchema.parse({
                update_id: 2,
                callback_query: {
                    id: "cb",
                    from: { id: 7 },
                    data: "x",
                    message: { message_id: 90, chat: { id: 7, type: "private" } },
                },
            }),
            ports,
        );

        expect(sent.find((entry) => entry.kind === "delete")).toMatchObject({
            chatId: 7,
            text: "90",
        });
    });

    test("settings change the language and the delay, then redraw", async () => {
        const { ports, store, sent } = build({});
        const press = (data: string) =>
            telegramUpdateSchema.parse({
                update_id: 3,
                callback_query: {
                    id: "cb",
                    from: { id: 7 },
                    data,
                    message: { message_id: 90, chat: { id: 7, type: "private" } },
                },
            });

        await handleTelegramUpdate(press("l:bn"), ports);
        await handleTelegramUpdate(press("d:3600"), ports);

        expect(store.language).toBe("bn");
        expect(store.deleteAfterSeconds).toBe(3600);
        expect(sent.filter((entry) => entry.kind === "edit")).toHaveLength(2);
    });

    test("a delay that is not on offer is ignored", async () => {
        const { ports, store } = build({});

        await handleTelegramUpdate(
            telegramUpdateSchema.parse({
                update_id: 4,
                callback_query: {
                    id: "cb",
                    from: { id: 7 },
                    data: "d:99999",
                    message: { message_id: 90, chat: { id: 7, type: "private" } },
                },
            }),
            ports,
        );

        expect(store.deleteAfterSeconds).toBe(600);
    });

    test("picking a choice rewrites the prompt's options line", async () => {
        const { ports, sent } = build({});
        const operation = BOT_OPERATIONS.find((candidate) => candidate.command === "base64");
        const modeIndex = operation?.fields.findIndex((field) => field.key === "mode") ?? -1;

        await handleTelegramUpdate(
            telegramUpdateSchema.parse({
                update_id: 5,
                callback_query: {
                    id: "cb",
                    from: { id: 7 },
                    data: `s:base64:${modeIndex}:1`,
                    message: {
                        message_id: 90,
                        chat: { id: 7, type: "private" },
                        text: "▸ /base64\nSend the text",
                    },
                },
            }),
            ports,
        );

        expect(sent.find((entry) => entry.kind === "edit")?.text).toStartWith("▸ /base64 --mode ");
    });

    test("inline: a plain tool answers as an article", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(
            telegramUpdateSchema.parse({
                update_id: 6,
                inline_query: { id: "iq", from: { id: 7 }, query: "slug Hello World" },
            }),
            ports,
        );

        expect(sent.find((entry) => entry.kind === "inline")?.text).toContain("hello-world");
    });

    test("inline: a secret tool offers only the way into the private chat", async () => {
        const { ports, sent } = build({});

        await handleTelegramUpdate(
            telegramUpdateSchema.parse({
                update_id: 7,
                inline_query: { id: "iq", from: { id: 7 }, query: "password" },
            }),
            ports,
        );

        const answered = sent.find((entry) => entry.kind === "inline")?.text ?? "";

        expect(answered).toContain('"results":[]');
        expect(answered).toContain('"startParameter":"password"');
    });

    test("a bot's own messages are never answered", async () => {
        const { ports, sent } = build({});
        const update = telegramUpdateSchema.parse({
            update_id: 8,
            message: {
                message_id: 1,
                from: { id: 5, is_bot: true },
                chat: { id: 7, type: "private" },
                text: "/base64 hi",
            },
        });

        await handleTelegramUpdate(update, ports);

        expect(sent).toHaveLength(0);
    });

    test("callerFor is what keeps the platforms apart", () => {
        expect(callerFor("telegram", "7")).toEqual({ kind: "telegram", telegramId: 7 });
    });
});
