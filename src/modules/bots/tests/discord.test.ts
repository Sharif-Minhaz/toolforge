import { describe, expect, mock, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";

import { BOT_LINK_OUTS, BOT_OPERATIONS } from "../domain/catalogue";
import {
    DISCORD_LIMITS,
    MAX_SIGNATURE_AGE_SECONDS,
    MESSAGE_COMMANDS,
    argumentsFromOptions,
    buildDiscordCommands,
    countCommandCharacters,
    fenceSafe,
    formatDiscord,
    interactionSchema,
    verifyDiscordRequest,
    type DiscordCommandOption,
} from "../domain/discord";
import {
    handleDiscordInteraction,
    type DiscordMessage,
    type DiscordPorts,
} from "../domain/discord-handler";
import { resolveCommand } from "../domain/operations";
import { runOperation } from "../domain/run";
import type { RunResult } from "../domain/run";

// ------------------------------------------------------------ the signature

describe("verifyDiscordRequest", () => {
    // A keypair from Node's OpenSSL binding, and a signature from it, checked by
    // the WebCrypto verifier: two implementations, so a mistake in how the
    // message is assembled cannot agree with itself.
    const pair = generateKeyPairSync("ed25519");
    const publicKey = pair.publicKey
        .export({ format: "der", type: "spki" })
        .subarray(-32)
        .toString("hex");
    const now = new Date("2026-12-12T12:00:00Z");
    const timestamp = String(Math.floor(now.getTime() / 1000));
    const body = '{"type":1}';
    const signature = (stamp: string, text: string) =>
        sign(null, Buffer.from(`${stamp}${text}`), pair.privateKey).toString("hex");

    test("a genuine signed request passes", async () => {
        expect(
            await verifyDiscordRequest({
                publicKey,
                signature: signature(timestamp, body),
                timestamp,
                body,
                now,
            }),
        ).toBe(true);
    });

    test("a changed body, a changed timestamp or another key fails", async () => {
        const good = signature(timestamp, body);
        const other = generateKeyPairSync("ed25519")
            .publicKey.export({ format: "der", type: "spki" })
            .subarray(-32)
            .toString("hex");

        expect(
            await verifyDiscordRequest({
                publicKey,
                signature: good,
                timestamp,
                body: '{"type":2}',
                now,
            }),
        ).toBe(false);
        expect(
            await verifyDiscordRequest({
                publicKey,
                signature: good,
                timestamp: String(Number(timestamp) + 1),
                body,
                now,
            }),
        ).toBe(false);
        expect(
            await verifyDiscordRequest({ publicKey: other, signature: good, timestamp, body, now }),
        ).toBe(false);
    });

    test("a signature that is not 64 bytes of hex fails without throwing", async () => {
        for (const bad of ["", "zz", "ab".repeat(63), "ab".repeat(65)]) {
            expect(
                await verifyDiscordRequest({ publicKey, signature: bad, timestamp, body, now }),
            ).toBe(false);
        }
    });

    test("headers that are missing fail", async () => {
        expect(
            await verifyDiscordRequest({ publicKey, signature: null, timestamp, body, now }),
        ).toBe(false);
        expect(
            await verifyDiscordRequest({
                publicKey,
                signature: signature(timestamp, body),
                timestamp: null,
                body,
                now,
            }),
        ).toBe(false);
    });

    test("an unset or malformed public key refuses everything", async () => {
        const good = signature(timestamp, body);

        for (const key of ["", "  ", "not-hex", "ab".repeat(31)]) {
            expect(
                await verifyDiscordRequest({
                    publicKey: key,
                    signature: good,
                    timestamp,
                    body,
                    now,
                }),
            ).toBe(false);
        }
    });

    test("a correctly signed request that is too old is refused as a replay", async () => {
        const stale = String(Number(timestamp) - MAX_SIGNATURE_AGE_SECONDS - 1);

        expect(
            await verifyDiscordRequest({
                publicKey,
                signature: signature(stale, body),
                timestamp: stale,
                body,
                now,
            }),
        ).toBe(false);
    });

    test("a timestamp that is not a number is refused", async () => {
        expect(
            await verifyDiscordRequest({
                publicKey,
                signature: signature("abc", body),
                timestamp: "abc",
                body,
                now,
            }),
        ).toBe(false);
    });
});

// ---------------------------------------------------------- the command list

describe("the generated commands", () => {
    const commands = buildDiscordCommands();
    const chat = commands.filter((command) => command.type === 1);

    test("the whole list fits Discord's 100 commands, with five message commands at most", () => {
        expect(commands.length).toBeLessThanOrEqual(DISCORD_LIMITS.commands);
        expect(commands.filter((command) => command.type === 3)).toHaveLength(
            MESSAGE_COMMANDS.length,
        );
        expect(MESSAGE_COMMANDS.length).toBeLessThanOrEqual(DISCORD_LIMITS.messageCommands);
    });

    test("every command is inside Discord's size caps", () => {
        for (const command of chat) {
            expect(countCommandCharacters(command)).toBeLessThanOrEqual(
                DISCORD_LIMITS.commandCharacters,
            );
            expect(command.name).toMatch(/^[-_a-z0-9]{1,32}$/);
            expect(command.description.length).toBeGreaterThanOrEqual(1);
            expect(command.description.length).toBeLessThanOrEqual(DISCORD_LIMITS.description);
            expect(command.options?.length ?? 0).toBeLessThanOrEqual(DISCORD_LIMITS.subcommands);
        }
    });

    test("every subcommand and option is valid, with required options first and names unique", () => {
        for (const command of chat) {
            for (const sub of command.options ?? []) {
                expect(sub.name).toMatch(/^[-_a-z0-9]{1,32}$/);
                expect(sub.description.length).toBeGreaterThanOrEqual(1);
                expect(sub.description.length).toBeLessThanOrEqual(DISCORD_LIMITS.description);

                const options = sub.options ?? [];

                expect(options.length).toBeLessThanOrEqual(DISCORD_LIMITS.options);
                expect(new Set(options.map((option) => option.name)).size).toBe(options.length);

                let optional = false;

                for (const option of options as DiscordCommandOption[]) {
                    expect(option.name).toMatch(/^[-_a-z0-9]{1,32}$/);
                    expect(option.description.length).toBeLessThanOrEqual(
                        DISCORD_LIMITS.description,
                    );
                    expect(option.choices?.length ?? 0).toBeLessThanOrEqual(DISCORD_LIMITS.choices);
                    expect(option.max_length ?? 0).toBeLessThanOrEqual(DISCORD_LIMITS.optionText);

                    if (option.required !== true) {
                        optional = true;
                    } else {
                        expect(optional).toBe(false);
                    }
                }
            }
        }
    });

    test("every tool, runnable or link-out, is a subcommand somewhere", () => {
        const names = new Set(
            chat.flatMap((command) => command.options ?? []).map((sub) => sub.name),
        );

        for (const operation of BOT_OPERATIONS) {
            expect(names.has(operation.command.replaceAll("_", "-"))).toBe(true);
        }

        for (const linkOut of BOT_LINK_OUTS) {
            expect(names.has(linkOut.command.replaceAll("_", "-"))).toBe(true);
        }
    });

    test("no tool loses an option to the 25-option cap unnoticed", () => {
        const over = BOT_OPERATIONS.filter(
            (operation) =>
                operation.fields.length + (operation.fileInput === null ? 0 : 1) >
                DISCORD_LIMITS.options,
        ).map((operation) => operation.command);

        // Named here so that adding the 26th option to a tool is a decision, not an accident.
        expect(over).toEqual([]);
    });

    test("a primary text option is never required, so leaving it out opens a modal", () => {
        const base64 = chat
            .flatMap((command) => command.options ?? [])
            .find((sub) => sub.name === "base64");
        const text = base64?.options?.find((option) => option.name === "text");

        expect(text).toBeDefined();
        expect(text?.required).not.toBe(true);
    });

    test("the message commands each run a real tool with a preset the tool accepts", async () => {
        for (const entry of MESSAGE_COMMANDS) {
            const operation = resolveCommand(BOT_OPERATIONS, entry.command);

            expect(operation).not.toBeNull();

            if (operation === null || operation.primary === null) {
                continue;
            }

            const outcome = await operation.tool.run({ ...entry.preset, [operation.primary]: "x" });
            const issues = JSON.stringify(outcome.ok ? "" : (outcome.data ?? ""));

            expect(issues).not.toContain("Unrecognized key");
            expect(issues).not.toContain("Invalid option");
        }
    });
});

describe("reading options", () => {
    test("snake_case option names map back to schema fields, and numeric choices to numbers", () => {
        const base64 = resolveCommand(BOT_OPERATIONS, "base64");
        const rsa = resolveCommand(BOT_OPERATIONS, "rsa");

        expect(
            argumentsFromOptions(base64!, [
                { name: "data_uri", type: 5, value: true },
                { name: "text", type: 3, value: "hi" },
                { name: "not_a_field", type: 3, value: "x" },
            ]),
        ).toEqual({ dataUri: true, text: "hi" });
        expect(argumentsFromOptions(rsa!, [{ name: "key_size", type: 3, value: "2048" }])).toEqual({
            keySize: 2048,
        });
    });
});

describe("formatting", () => {
    const reply = { ok: true, reason: null, summary: "s", body: "hello", isJson: false, files: [] };

    test("an answer is fenced, and a fence inside it cannot close the fence", () => {
        expect(formatDiscord(reply, { secret: false })).toBe("```\nhello\n```");
        expect(fenceSafe("a```b")).not.toContain("```");
    });

    test("a secret is a spoiler with its pipes escaped", () => {
        expect(formatDiscord({ ...reply, body: "a|b" }, { secret: true })).toBe("||a\\|b||");
    });

    test("JSON leads with its summary and names its language", () => {
        expect(formatDiscord({ ...reply, isJson: true, body: "{}" }, { secret: false })).toBe(
            "s\n```json\n{}\n```",
        );
    });
});

// ---------------------------------------------------------------- the handler

type Edit = { kind: "edit" | "followup"; message: DiscordMessage & { ephemeral?: boolean } };

function build(run?: () => RunResult | null) {
    const edits: Edit[] = [];
    const ports: DiscordPorts = {
        api: {
            editOriginal: async (_t, _a, message) => {
                edits.push({ kind: "edit", message });
            },
            followUp: async (_t, _a, message) => {
                edits.push({ kind: "followup", message });
            },
            download: async () => new Uint8Array([1, 2, 3]),
        },
        run: async (operation, personId, args) => {
            const forced = run?.();

            if (forced !== undefined && forced !== null) {
                return forced;
            }

            return runOperation(
                {
                    now: () => new Date("2026-12-12T00:00:00Z"),
                    spend: async () => ({ allowed: true, retryAfterSeconds: 1 }),
                },
                { platform: "discord", personId, operation, args },
            );
        },
    };

    return { ports, edits };
}

const OLD = "175928847299117063";

function interaction(data: Record<string, unknown>, type = 2, extra: Record<string, unknown> = {}) {
    return interactionSchema.parse({
        id: "1",
        application_id: "app",
        token: "tok",
        type,
        member: { user: { id: OLD } },
        data,
        ...extra,
    });
}

const slash = (sub: string, options: unknown[] = [], name = "developer") =>
    interaction({ name, type: 1, options: [{ name: sub, type: 1, options }] });

describe("the Discord handler", () => {
    test("a PING is answered with a PONG", async () => {
        const { ports } = build();

        expect(
            (
                await handleDiscordInteraction(
                    interactionSchema.parse({ id: "1", application_id: "a", token: "t", type: 1 }),
                    ports,
                )
            ).response,
        ).toEqual({ type: 1 });
    });

    test("a command is answered at once with an ephemeral placeholder, and the work follows", async () => {
        const { ports, edits } = build();
        const handled = await handleDiscordInteraction(
            slash("base64", [{ name: "text", type: 3, value: "hello" }]),
            ports,
        );

        expect(handled.response).toEqual({ type: 5, data: { flags: 64 } });
        expect(edits).toHaveLength(0);

        await handled.work?.();

        expect(edits[0]?.message.content).toBe("```\naGVsbG8=\n```");
    });

    test("a command with no text opens a modal that remembers the options given", async () => {
        const { ports } = build();
        const handled = await handleDiscordInteraction(
            slash("base64", [{ name: "mode", type: 3, value: "decode" }]),
            ports,
        );
        const response = handled.response as { type: number; data: { custom_id: string } };

        expect(response.type).toBe(9);
        expect(response.data.custom_id).toBe("m:base64:--mode decode");
        expect(handled.work).toBeUndefined();
    });

    test("submitting the modal runs the tool with the options and the pasted text", async () => {
        const { ports, edits } = build();
        const handled = await handleDiscordInteraction(
            interaction(
                {
                    custom_id: "m:base64:--mode decode",
                    components: [{ components: [{ custom_id: "v:text", value: "aGVsbG8=" }] }],
                },
                5,
            ),
            ports,
        );

        await handled.work?.();

        expect(edits[0]?.message.content).toBe("```\nhello\n```");
    });

    test("a message command runs on the right-clicked message's text", async () => {
        const { ports, edits } = build();
        const handled = await handleDiscordInteraction(
            interaction(
                {
                    name: "Decode Base64",
                    type: 3,
                    target_id: "9",
                    resolved: { messages: { "9": { content: "aGVsbG8=" } } },
                },
                2,
            ),
            ports,
        );

        await handled.work?.();

        expect(edits[0]?.message.content).toBe("```\nhello\n```");
    });

    test("a message command on a message with no text says so instead of running", async () => {
        const { ports } = build();
        const handled = await handleDiscordInteraction(
            interaction(
                {
                    name: "Decode JWT",
                    type: 3,
                    target_id: "9",
                    resolved: { messages: { "9": { content: "" } } },
                },
                2,
            ),
            ports,
        );

        expect(handled.work).toBeUndefined();
        expect(JSON.stringify(handled.response)).toContain("needs text");
    });

    test("a result offers Share and Open, and Share posts a public follow-up", async () => {
        const { ports, edits } = build();
        const handled = await handleDiscordInteraction(
            slash("slug", [{ name: "text", type: 3, value: "Hello World" }], "text"),
            ports,
        );

        await handled.work?.();

        const components = JSON.stringify(edits[0]?.message.components);

        expect(components).toContain('"custom_id":"share"');
        expect(components).toContain("/tools/slug");

        const shared = await handleDiscordInteraction(
            interaction({ custom_id: "share" }, 3, {
                message: { content: "```\nhello-world\n```" },
            }),
            ports,
        );

        expect(shared.response).toEqual({ type: 7, data: { components: [] } });

        await shared.work?.();

        expect(edits.at(-1)).toMatchObject({ kind: "followup", message: { ephemeral: false } });
    });

    test("a secret is a spoiler and is never offered for sharing", async () => {
        const { ports, edits } = build();
        const handled = await handleDiscordInteraction(slash("password", [], "developer"), ports);

        await handled.work?.();

        const edit = edits[0]?.message;

        expect(edit?.content?.startsWith("||")).toBe(true);
        expect(JSON.stringify(edit?.components)).not.toContain("share");
    });

    test("a long result is attached whole as a file, with no Share button", async () => {
        const { ports, edits } = build();
        const handled = await handleDiscordInteraction(
            slash("base64", [{ name: "text", type: 3, value: "a".repeat(3000) }]),
            ports,
        );

        await handled.work?.();

        expect(edits[0]?.message.files?.[0]?.filename).toBe("result.txt");
        expect(edits[0]?.message.files?.[0]?.bytes.length).toBe(4000);
        expect(JSON.stringify(edits[0]?.message.components)).not.toContain("share");
    });

    test("a refusal from the limiter is shown in words", async () => {
        const { ports, edits } = build(() => ({
            kind: "refused",
            reason: "account_too_new",
            daysLeft: 3,
        }));
        const handled = await handleDiscordInteraction(
            slash(
                "domain-inspector",
                [{ name: "host", type: 3, value: "example.com" }],
                "internet",
            ),
            ports,
        );

        await handled.work?.();

        expect(edits[0]?.message.content).toContain("3 days");
    });

    test("a link-out tool replies with a button to its page", async () => {
        const { ports } = build();
        const handled = await handleDiscordInteraction(
            slash("image-compressor", [], "images"),
            ports,
        );

        expect(JSON.stringify(handled.response)).toContain("/tools/image-compressor");
        expect(handled.work).toBeUndefined();
    });

    test("an attachment is fetched, and its bytes reach the tool as Base64", async () => {
        const { ports, edits } = build();
        let received = "";
        const wrapped: DiscordPorts = {
            ...ports,
            run: async (operation, person, args) => {
                received = String(args.bytes);

                return ports.run(operation, person, args);
            },
        };
        const handled = await handleDiscordInteraction(
            interaction({
                name: "developer",
                type: 1,
                options: [
                    {
                        name: "hex-editor-dump",
                        type: 1,
                        options: [{ name: "file", type: 11, value: "att" }],
                    },
                ],
                resolved: {
                    attachments: { att: { id: "att", url: "https://cdn.discordapp.com/a" } },
                },
            }),
            wrapped,
        );

        await handled.work?.();

        expect(received).toBe("AQID");
        expect(edits).toHaveLength(1);
    });

    const attach = (command: string, filename: string) =>
        interaction({
            name: "developer",
            type: 1,
            options: [
                { name: command, type: 1, options: [{ name: "file", type: 11, value: "att" }] },
            ],
            resolved: {
                attachments: {
                    att: { id: "att", url: "https://cdn.discordapp.com/a", filename },
                },
            },
        });

    test("the PDF converter is given the attached file's name", async () => {
        const { ports } = build();
        let received = "";
        const handled = await handleDiscordInteraction(attach("pdf-converter", "notes.md"), {
            ...ports,
            run: async (operation, person, args) => {
                received = String(args.filename);

                return ports.run(operation, person, args);
            },
        });

        await handled.work?.();

        expect(received).toBe("notes.md");
    });

    test("a file the converter cannot read is refused with what it can", async () => {
        const { ports } = build();
        const handled = await handleDiscordInteraction(attach("pdf-converter", "cats.webp"), ports);

        expect(JSON.stringify(handled.response)).toContain(".docx");
        expect(handled.work).toBeUndefined();
    });

    test("a file tool missing another option names it", async () => {
        const { ports } = build();
        const handled = await handleDiscordInteraction(attach("hex-editor-find", "a.bin"), ports);

        expect(JSON.stringify(handled.response)).toContain("query");
        expect(handled.work).toBeUndefined();
    });

    test("a tool that needs a file and gets none asks for one", async () => {
        const { ports } = build();
        const handled = await handleDiscordInteraction(
            slash("photo-exif-read", [], "images"),
            ports,
        );

        expect(JSON.stringify(handled.response)).toContain("document");
    });

    test("an unknown subcommand is answered, not crashed on", async () => {
        const { ports } = build();
        const handled = await handleDiscordInteraction(slash("nope"), ports);

        expect(JSON.stringify(handled.response)).toContain("/tools");
    });

    test("/help and /tools answer privately", async () => {
        const { ports } = build();

        for (const name of ["help", "tools"]) {
            const handled = await handleDiscordInteraction(interaction({ name, type: 1 }), ports);

            expect(handled.response).toMatchObject({ type: 4, data: { flags: 64 } });
        }
    });
});

mock.module("server-only", () => ({}));
