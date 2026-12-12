import { z } from "zod";

import { BOT_LINK_OUTS, BOT_OPERATIONS, categoryName, toolName } from "./catalogue";
import { type BotLanguage } from "./chrome";
import { snakeName, spellingsOf, type Field } from "./fields";
import type { BotOperation } from "./operations";
import { categoriesOf } from "./operations";
import type { Reply } from "./render";

/**
 * Discord's side of the seam: the signature check that runs before anything is
 * read, the interaction shapes, and the command list generated from the registry.
 *
 * Nothing here talks to Discord.
 */

// ---------------------------------------------------------------- signature

/** A signed request older than this is refused, so a captured one cannot be replayed later. */
export const MAX_SIGNATURE_AGE_SECONDS = 5 * 60;

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
    if (!/^(?:[0-9a-fA-F]{2})+$/.test(hex)) {
        return null;
    }

    const bytes = new Uint8Array(hex.length / 2);

    for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
    }

    return bytes;
}

/**
 * Whether a request really came from Discord: Ed25519 over `timestamp + body`.
 *
 * Checked on the **raw** body before it is parsed, and on the exact bytes that
 * were received — re-serialising parsed JSON would change them and the
 * signature with them. Any malformed input (a key that is not hex, a signature
 * of the wrong length, a timestamp that is not a number) is `false`, never a
 * throw, and an unset key refuses everything: a deployment that forgot the
 * variable is closed.
 */
export async function verifyDiscordRequest(input: {
    readonly publicKey: string;
    readonly signature: string | null;
    readonly timestamp: string | null;
    readonly body: string;
    readonly now: Date;
}): Promise<boolean> {
    const { publicKey, signature, timestamp, body, now } = input;

    if (publicKey.trim().length === 0 || signature === null || timestamp === null) {
        return false;
    }

    const sent = Number(timestamp);

    if (
        !Number.isInteger(sent) ||
        Math.abs(now.getTime() / 1000 - sent) > MAX_SIGNATURE_AGE_SECONDS
    ) {
        return false;
    }

    const key = hexToBytes(publicKey.trim());
    const proof = hexToBytes(signature);

    if (key === null || proof === null || key.length !== 32 || proof.length !== 64) {
        return false;
    }

    try {
        const imported = await crypto.subtle.importKey("raw", key, "Ed25519", false, ["verify"]);

        return await crypto.subtle.verify(
            "Ed25519",
            imported,
            proof,
            new TextEncoder().encode(`${timestamp}${body}`),
        );
    } catch {
        return false;
    }
}

// -------------------------------------------------------------- interactions

const user = z.looseObject({ id: z.string() });

const optionSchema: z.ZodType<DiscordOption> = z.lazy(() =>
    z.looseObject({
        name: z.string(),
        type: z.number().int(),
        value: z.union([z.string(), z.number(), z.boolean()]).optional(),
        options: z.array(optionSchema).optional(),
    }),
);

export type DiscordOption = {
    name: string;
    type: number;
    value?: string | number | boolean;
    options?: DiscordOption[];
};

const attachment = z.looseObject({
    id: z.string(),
    url: z.string(),
    filename: z.string().optional(),
    size: z.number().optional(),
});

const component: z.ZodType<DiscordComponentValue> = z.lazy(() =>
    z.looseObject({
        custom_id: z.string().optional(),
        value: z.string().optional(),
        components: z.array(component).optional(),
    }),
);

export type DiscordComponentValue = {
    custom_id?: string;
    value?: string;
    components?: DiscordComponentValue[];
};

export const interactionSchema = z.looseObject({
    id: z.string(),
    application_id: z.string(),
    token: z.string(),
    type: z.number().int(),
    locale: z.string().optional(),
    member: z.looseObject({ user }).optional(),
    user: user.optional(),
    message: z.looseObject({ content: z.string().optional() }).optional(),
    data: z
        .looseObject({
            name: z.string().optional(),
            type: z.number().int().optional(),
            custom_id: z.string().optional(),
            target_id: z.string().optional(),
            options: z.array(optionSchema).optional(),
            components: z.array(component).optional(),
            resolved: z
                .looseObject({
                    messages: z
                        .record(z.string(), z.looseObject({ content: z.string().optional() }))
                        .optional(),
                    attachments: z.record(z.string(), attachment).optional(),
                })
                .optional(),
        })
        .optional(),
});

export type DiscordInteraction = z.infer<typeof interactionSchema>;

export const INTERACTION = {
    ping: 1,
    command: 2,
    component: 3,
    modalSubmit: 5,
} as const;

export const RESPONSE = {
    pong: 1,
    message: 4,
    deferred: 5,
    updateMessage: 7,
    modal: 9,
} as const;

/** Discord's flag for a message only its recipient can see. */
export const EPHEMERAL = 64;

export const OPTION_TYPE = {
    subCommand: 1,
    string: 3,
    integer: 4,
    boolean: 5,
    number: 10,
    attachment: 11,
} as const;

export function personOf(interaction: DiscordInteraction): string | null {
    return interaction.member?.user.id ?? interaction.user?.id ?? null;
}

// ------------------------------------------------------------ the commands

/** Discord's per-command ceilings: 25 subcommands, 25 options, 8,000 characters. */
export const DISCORD_LIMITS = {
    subcommands: 25,
    options: 25,
    choices: 25,
    optionText: 6000,
    modalText: 4000,
    description: 100,
    commandCharacters: 8000,
    commands: 100,
    messageCommands: 5,
} as const;

/** Stay under the limit with room for how Discord counts what it counts. */
const COMMAND_BUDGET = 7000;

export type DiscordCommandOption = {
    name: string;
    description: string;
    type: number;
    required?: boolean;
    max_length?: number;
    min_value?: number;
    max_value?: number;
    choices?: { name: string; value: string }[];
    options?: DiscordCommandOption[];
};

export type DiscordCommand = {
    name: string;
    type: 1 | 3;
    description: string;
    options?: DiscordCommandOption[];
};

function clip(text: string, length: number): string {
    return text.length <= length ? text : `${text.slice(0, length - 1)}…`;
}

function describe(field: Field): string {
    return clip(field.description.length > 0 ? field.description : snakeName(field.key), 100);
}

function optionFor(field: Field): DiscordCommandOption {
    const base = { name: snakeName(field.key), description: describe(field) };

    switch (field.kind) {
        case "text":
            return {
                ...base,
                type: OPTION_TYPE.string,
                max_length: Math.min(
                    field.maxLength ?? DISCORD_LIMITS.optionText,
                    DISCORD_LIMITS.optionText,
                ),
            };
        case "number":
            return { ...base, type: field.integer ? OPTION_TYPE.integer : OPTION_TYPE.number };
        case "boolean":
            return { ...base, type: OPTION_TYPE.boolean };
        case "choice":
            return {
                ...base,
                type: OPTION_TYPE.string,
                ...(field.options.length <= DISCORD_LIMITS.choices
                    ? { choices: field.options.map((value) => ({ name: clip(value, 100), value })) }
                    : {}),
            };
        case "json":
            return { ...base, type: OPTION_TYPE.string, max_length: DISCORD_LIMITS.optionText };
    }
}

/**
 * One operation as a subcommand.
 *
 * The primary text option is **never required**: leaving it out opens a modal,
 * because a slash option is one line and the input to most of these tools is
 * not. Everything else keeps what the schema says, with required options first
 * as Discord demands. A tool with more than 25 fields keeps the first 25 — the
 * rest are reachable on the site — and the test names any that does.
 */
export function subcommandFor(
    operation: BotOperation,
    language: BotLanguage,
): DiscordCommandOption {
    const options = operation.fields.map((field) => {
        const option = optionFor(field);
        const modalHandled = field.kind === "text" && field.required;

        return {
            field,
            option: { ...option, ...(field.required && !modalHandled ? { required: true } : {}) },
        };
    });

    const ordered = [
        ...options.filter((entry) => entry.option.required === true),
        ...options.filter((entry) => entry.option.required !== true),
    ].map((entry) => entry.option);

    if (operation.fileInput !== null) {
        ordered.push({
            name: "file",
            description: "A file to read",
            type: OPTION_TYPE.attachment,
        });
    }

    return {
        name: operation.command.replaceAll("_", "-"),
        description: clip(
            language === "bn" ? toolName("bn", operation.toolId) : operation.tool.title,
            DISCORD_LIMITS.description,
        ),
        type: OPTION_TYPE.subCommand,
        options: ordered.slice(0, DISCORD_LIMITS.options),
    };
}

function linkOutSubcommand(
    toolId: Parameters<typeof toolName>[1],
    command: string,
): DiscordCommandOption {
    return {
        name: command.replaceAll("_", "-"),
        description: clip(
            `${toolName("en", toolId)} (opens the website)`,
            DISCORD_LIMITS.description,
        ),
        type: OPTION_TYPE.subCommand,
    };
}

function weigh(option: DiscordCommandOption): number {
    return JSON.stringify(option).length;
}

/**
 * Message commands: right-click a message → Apps. Each runs one tool on the
 * message's text, which is what "selection" is in the editor.
 */
export const MESSAGE_COMMANDS = [
    { name: "Decode Base64", command: "base64", preset: { mode: "decode" } },
    { name: "Decode JWT", command: "jwt_decode", preset: {} },
    { name: "Format JSON", command: "json", preset: { mode: "beautify" } },
    { name: "Explain cron", command: "cron", preset: {} },
    { name: "Convert timestamp", command: "timestamp", preset: {} },
] as const satisfies readonly {
    readonly name: string;
    readonly command: string;
    readonly preset: Readonly<Record<string, string>>;
}[];

/**
 * Every tool as a slash command: one top-level command per category, one
 * subcommand per tool, split into `category`, `category-2`, … whenever either
 * Discord's 25-subcommand cap or its 8,000-character cap would be passed.
 */
export function buildDiscordCommands(
    operations: readonly BotOperation[] = BOT_OPERATIONS,
    language: BotLanguage = "en",
): readonly DiscordCommand[] {
    const commands: DiscordCommand[] = [];
    const categories = [
        ...new Set([
            ...categoriesOf(operations),
            ...BOT_LINK_OUTS.map((linkOut) => linkOut.category),
        ]),
    ];

    for (const category of categories) {
        const subcommands = [
            ...operations
                .filter((operation) => operation.category === category)
                .map((operation) => subcommandFor(operation, language)),
            ...BOT_LINK_OUTS.filter((linkOut) => linkOut.category === category).map((linkOut) =>
                linkOutSubcommand(linkOut.toolId, linkOut.command),
            ),
        ];

        let chunk: DiscordCommandOption[] = [];
        let size = 0;
        let part = 1;

        const flush = () => {
            if (chunk.length === 0) {
                return;
            }

            commands.push({
                name: part === 1 ? category : `${category}-${part}`,
                type: 1,
                description: clip(categoryName(language, category), DISCORD_LIMITS.description),
                options: chunk,
            });
            chunk = [];
            size = 0;
            part += 1;
        };

        for (const subcommand of subcommands) {
            const weight = weigh(subcommand);

            if (chunk.length >= DISCORD_LIMITS.subcommands || size + weight > COMMAND_BUDGET) {
                flush();
            }

            chunk.push(subcommand);
            size += weight;
        }

        flush();
    }

    return [
        ...commands,
        { name: "help", type: 1, description: "How to use ToolForge in Discord" },
        { name: "tools", type: 1, description: "Every tool, with a link to its page" },
        ...MESSAGE_COMMANDS.map((entry) => ({
            name: entry.name,
            type: 3 as const,
            description: "",
        })),
    ];
}

/** Discord's own count of a command's characters: names, descriptions, choices, recursively. */
export function countCommandCharacters(command: DiscordCommand | DiscordCommandOption): number {
    const own = command.name.length + command.description.length;
    const choices =
        "choices" in command && command.choices !== undefined
            ? command.choices.reduce(
                  (sum, choice) => sum + choice.name.length + choice.value.length,
                  0,
              )
            : 0;
    const nested = (command.options ?? []).reduce(
        (sum, option) => sum + countCommandCharacters(option),
        0,
    );

    return own + choices + nested;
}

// ------------------------------------------------------------- reading input

/**
 * The tool arguments a subcommand's options spell, keyed by schema field.
 *
 * Names come back as the snake_case Discord was given, so each is matched to a
 * field through every spelling. A numeric choice arrives as a string and leaves
 * as the number it spells; an option that matches no field is ignored, since
 * Discord only ever sends options this file offered.
 */
export function argumentsFromOptions(
    operation: BotOperation,
    options: readonly DiscordOption[],
): Record<string, unknown> {
    const args: Record<string, unknown> = {};

    for (const option of options) {
        const field = operation.fields.find((candidate) =>
            spellingsOf(candidate.key).includes(option.name),
        );

        if (field === undefined || option.value === undefined) {
            continue;
        }

        args[field.key] = coerceOption(field, option.value);
    }

    return args;
}

function coerceOption(field: Field, value: string | number | boolean): unknown {
    if (field.kind === "choice" && field.numeric && typeof value === "string") {
        return Number(value);
    }

    if (field.kind === "json" && typeof value === "string") {
        try {
            return JSON.parse(value) as unknown;
        } catch {
            return value;
        }
    }

    return value;
}

// ------------------------------------------------------------- formatting

/** A body that cannot close its own code fence. */
export function fenceSafe(text: string): string {
    return text.replaceAll("```", "`​``");
}

/**
 * A reply as Discord markdown.
 *
 * A secret is a spoiler (`||…||`), which is the closest Discord has to
 * Telegram's, and is not fenced because a spoiler cannot wrap a code block.
 */
export function formatDiscord(reply: Reply, options: { readonly secret: boolean }): string {
    if (!reply.ok) {
        const detail = reply.body.length > 0 ? `\n\`\`\`\n${fenceSafe(reply.body)}\n\`\`\`` : "";

        return `${reply.summary}${detail}`;
    }

    if (reply.body.length === 0) {
        return reply.summary;
    }

    if (options.secret) {
        return `||${reply.body.replaceAll("|", "\\|")}||`;
    }

    const language = reply.isJson ? "json" : "";
    const lead = reply.isJson ? `${reply.summary}\n` : "";

    return `${lead}\`\`\`${language}\n${fenceSafe(reply.body)}\n\`\`\``;
}
