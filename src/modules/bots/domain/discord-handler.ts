import { convertsWithoutBrowser } from "@/modules/pdf-converter/domain/source-format";
import { absoluteUrl } from "@/modules/seo/domain/site";

import {
    BOT_LINK_OUTS,
    BOT_OPERATIONS,
    allCategories,
    categoryName,
    hrefOf,
    toolName,
} from "./catalogue";
import { argumentRefusal, botRefusal, chrome, languageFor, type BotLanguage } from "./chrome";
import { chooseDelivery, describeSize, DISCORD_TEXT_LIMIT } from "./deliver";
import {
    DISCORD_LIMITS,
    EPHEMERAL,
    INTERACTION,
    MESSAGE_COMMANDS,
    OPTION_TYPE,
    RESPONSE,
    argumentsFromOptions,
    formatDiscord,
    personOf,
    type DiscordComponentValue,
    type DiscordInteraction,
    type DiscordOption,
} from "./discord";
import { kebabName, snakeName } from "./fields";
import {
    MAX_ATTACHMENT_BYTES,
    operationsInCategory,
    resolveCommand,
    type BotOperation,
} from "./operations";
import { parseArguments, serialiseFlags } from "./parse-args";
import { renderOutcome, type ReplyFile } from "./render";
import type { RunResult } from "./run";

/**
 * What the Discord bot does with one interaction.
 *
 * Discord gives three seconds to answer, so the shape is always the same: reply
 * at once with something cheap — a modal, a "thinking…", a short message — and
 * return the slow part as `work` for the route to run after the response. The
 * handler is pure over ports, so every branch is exercised without Discord.
 *
 * **Replies are ephemeral**, visible to the caller alone, because a decoded
 * JWT's claims should not land in a public channel by accident. Sharing is a
 * button the person presses, and is not offered for a secret.
 */

export type DiscordMessage = {
    readonly content?: string;
    readonly components?: readonly unknown[];
    readonly files?: readonly ReplyFile[];
};

export type DiscordApi = {
    /** Replace the "thinking…" placeholder with the answer. */
    readonly editOriginal: (token: string, appId: string, message: DiscordMessage) => Promise<void>;
    /** A new message in the same interaction; public unless `ephemeral`. */
    readonly followUp: (
        token: string,
        appId: string,
        message: DiscordMessage & { readonly ephemeral: boolean },
    ) => Promise<void>;
    /** `null` for a file that is too large, from the wrong host, or unreachable. */
    readonly download: (url: string, maxBytes: number) => Promise<Uint8Array | "too_large" | null>;
};

export type DiscordPorts = {
    readonly api: DiscordApi;
    readonly run: (
        operation: BotOperation,
        personId: string,
        args: Readonly<Record<string, unknown>>,
    ) => Promise<RunResult>;
};

export type Handled = {
    /** The JSON Discord is answered with, within its three seconds. */
    readonly response: Readonly<Record<string, unknown>>;
    /** The rest, to run after the response has gone out. */
    readonly work?: () => Promise<void>;
};

export async function handleDiscordInteraction(
    interaction: DiscordInteraction,
    ports: DiscordPorts,
): Promise<Handled> {
    const language = languageFor(interaction.locale);
    const person = personOf(interaction);

    switch (interaction.type) {
        case INTERACTION.ping:
            return { response: { type: RESPONSE.pong } };
        case INTERACTION.command:
            return person === null
                ? say(chrome(language, "unknownCommand", { command: "?" }))
                : handleCommand(interaction, ports, language, person);
        case INTERACTION.component:
            return handleComponent(interaction, ports);
        case INTERACTION.modalSubmit:
            return person === null
                ? say(chrome(language, "unknownCommand", { command: "?" }))
                : handleModal(interaction, ports, language, person);
        default:
            return say(chrome(language, "unknownCommand", { command: "?" }));
    }
}

// ---------------------------------------------------------------- responses

function say(content: string, components?: readonly unknown[]): Handled {
    return {
        response: {
            type: RESPONSE.message,
            data: {
                content,
                flags: EPHEMERAL,
                allowed_mentions: { parse: [] },
                ...(components === undefined ? {} : { components }),
            },
        },
    };
}

function linkRow(label: string, url: string): readonly unknown[] {
    return [{ type: 1, components: [{ type: 2, style: 5, label, url }] }];
}

function deferred(work: () => Promise<void>): Handled {
    return { response: { type: RESPONSE.deferred, data: { flags: EPHEMERAL } }, work };
}

// ----------------------------------------------------------------- commands

async function handleCommand(
    interaction: DiscordInteraction,
    ports: DiscordPorts,
    language: BotLanguage,
    person: string,
): Promise<Handled> {
    const data = interaction.data;

    if (data === undefined) {
        return say(chrome(language, "unknownCommand", { command: "?" }));
    }

    if (data.type === 3) {
        return handleMessageCommand(interaction, ports, language, person);
    }

    if (data.name === "help") {
        return say(chrome(language, "helpDiscord"));
    }

    if (data.name === "tools") {
        return say(
            toolsText(language),
            linkRow(chrome(language, "openOnToolForge"), absoluteUrl("/tools")),
        );
    }

    const sub = data.options?.find((option) => option.type === OPTION_TYPE.subCommand);

    if (sub === undefined) {
        return say(chrome(language, "unknownCommand", { command: data.name ?? "?" }));
    }

    const command = sub.name.replaceAll("-", "_");
    const operation = resolveCommand(BOT_OPERATIONS, command);

    if (operation === null) {
        return linkOutReply(command, language);
    }

    const options = sub.options ?? [];
    const args = argumentsFromOptions(operation, options);
    const file = options.find((option) => option.type === OPTION_TYPE.attachment);

    if (operation.fileInput !== null) {
        const attached =
            file?.value === undefined
                ? undefined
                : data.resolved?.attachments?.[String(file.value)];

        if (attached === undefined) {
            return say(chrome(language, "promptFile", { command: operation.command }));
        }

        const filename = attached.filename;

        // The PDF converter reads some files and not others; say which before fetching.
        if (
            operation.tool.name === "toolforge_pdf_converter_convert" &&
            filename !== undefined &&
            !convertsWithoutBrowser(filename)
        ) {
            return say(chrome(language, "unreadableDocument", { command: operation.command }));
        }

        // The file fills its own fields; anything else required has to be an
        // option, because a modal cannot carry the attachment across.
        const unfilled = operation.fields
            .filter((field) => field.required && !(field.key in args))
            .map((field) => field.key)
            .filter(
                (key) =>
                    key !== operation.fileInput?.field &&
                    key !== operation.fileInput?.encodingField &&
                    key !== operation.fileInput?.nameField,
            );

        if (unfilled.length > 0) {
            return say(
                chrome(language, "needsFields", {
                    command: operation.command,
                    flags: unfilled.map(snakeName).join(", "),
                }),
            );
        }

        // The converter picks its reader from the file's name.
        const nameField = operation.fileInput.nameField;
        const filled =
            nameField !== undefined && filename !== undefined && !(nameField in args)
                ? { ...args, [nameField]: filename }
                : { ...args };

        return deferred(() =>
            answerWithFile(interaction, ports, language, person, operation, filled, attached.url),
        );
    }

    const missing = missingText(operation, args);

    if (missing.length > 0) {
        return modalFor(operation, args, missing, language);
    }

    return deferred(() => answer(interaction, ports, language, person, operation, args));
}

function linkOutReply(command: string, language: BotLanguage): Handled {
    const linkOut = BOT_LINK_OUTS.find((candidate) => candidate.command === command);

    if (linkOut === undefined) {
        return say(chrome(language, "unknownCommand", { command }));
    }

    const name = toolName(language, linkOut.toolId);

    return say(
        chrome(language, "opensInBrowser", { name }),
        linkRow(chrome(language, "openTool", { name }), absoluteUrl(linkOut.href)),
    );
}

function toolsText(language: BotLanguage): string {
    const lines = allCategories().map((category) => {
        const ran = operationsInCategory(BOT_OPERATIONS, category).length;
        const opened = BOT_LINK_OUTS.filter((linkOut) => linkOut.category === category).length;

        return `**${categoryName(language, category)}**: ${ran + opened}`;
    });

    return [chrome(language, "pickCategory"), ...lines].join("\n");
}

/** Required text fields the options did not supply, in schema order. */
function missingText(
    operation: BotOperation,
    args: Readonly<Record<string, unknown>>,
): readonly string[] {
    return operation.fields
        .filter((field) => field.kind === "text" && field.required && !(field.key in args))
        .map((field) => field.key);
}

// -------------------------------------------------------------------- modal

/** Discord allows five inputs in a modal; a tool with more required text fields asks for the first five. */
const MODAL_INPUTS = 5;

/** `custom_id` is at most 100 characters. */
const MAX_CUSTOM_ID = 100;

function modalFor(
    operation: BotOperation,
    args: Readonly<Record<string, unknown>>,
    missing: readonly string[],
    language: BotLanguage,
): Handled {
    const flags = serialiseFlags(args, kebabName);
    const customId = `m:${operation.command}:${flags}`;

    // Options too long to carry in the id cannot be kept. Say so, rather than
    // run the tool with options silently dropped.
    if (customId.length > MAX_CUSTOM_ID) {
        return say(chrome(language, "needsInput", { command: operation.command }));
    }

    const inputs = missing.slice(0, MODAL_INPUTS).map((key) => {
        const field = operation.fields.find((candidate) => candidate.key === key);
        const limit =
            field !== undefined && field.kind === "text"
                ? (field.maxLength ?? DISCORD_LIMITS.modalText)
                : DISCORD_LIMITS.modalText;

        return {
            type: 1,
            components: [
                {
                    type: 4,
                    custom_id: `v:${key}`,
                    label: (field?.description || chrome(language, "modalLabel")).slice(0, 45),
                    style: 2,
                    required: true,
                    max_length: Math.min(limit, DISCORD_LIMITS.modalText),
                },
            ],
        };
    });

    return {
        response: {
            type: RESPONSE.modal,
            data: {
                custom_id: customId,
                title: toolName(language, operation.toolId).slice(0, 45),
                components: inputs,
            },
        },
    };
}

async function handleModal(
    interaction: DiscordInteraction,
    ports: DiscordPorts,
    language: BotLanguage,
    person: string,
): Promise<Handled> {
    const customId = interaction.data?.custom_id ?? "";
    const match = /^m:([a-z0-9_]+):?([\s\S]*)$/.exec(customId);
    const operation = match?.[1] === undefined ? null : resolveCommand(BOT_OPERATIONS, match[1]);

    if (match === null || operation === null) {
        return say(chrome(language, "unknownCommand", { command: "?" }));
    }

    const carried = parseArguments({
        fields: operation.fields,
        primary: operation.primary,
        text: match[2] ?? "",
        replied: null,
    });

    if (!carried.ok) {
        return say(
            argumentRefusal(language, carried.reason, {
                flag: carried.flag ?? "",
                accepted: carried.accepted.join(", "),
            }),
        );
    }

    const args: Record<string, unknown> = { ...carried.args };

    for (const [key, value] of modalValues(interaction.data?.components ?? [])) {
        if (operation.fields.some((field) => field.key === key)) {
            args[key] = value;
        }
    }

    return deferred(() => answer(interaction, ports, language, person, operation, args));
}

function modalValues(
    rows: readonly DiscordComponentValue[],
): readonly (readonly [string, string])[] {
    return rows.flatMap((row) =>
        (row.components ?? []).flatMap((input) =>
            input.custom_id?.startsWith("v:") === true && input.value !== undefined
                ? [[input.custom_id.slice(2), input.value] as const]
                : [],
        ),
    );
}

// ----------------------------------------------------------- message command

async function handleMessageCommand(
    interaction: DiscordInteraction,
    ports: DiscordPorts,
    language: BotLanguage,
    person: string,
): Promise<Handled> {
    const data = interaction.data;
    const entry = MESSAGE_COMMANDS.find((candidate) => candidate.name === data?.name);
    const operation = entry === undefined ? null : resolveCommand(BOT_OPERATIONS, entry.command);
    const content =
        data?.target_id === undefined
            ? ""
            : (data.resolved?.messages?.[data.target_id]?.content ?? "").trim();

    if (entry === undefined || operation === null || operation.primary === null) {
        return say(chrome(language, "unknownCommand", { command: data?.name ?? "?" }));
    }

    if (content.length === 0) {
        return say(chrome(language, "needsInput", { command: operation.command }));
    }

    const args: Record<string, unknown> = { ...entry.preset, [operation.primary]: content };

    return deferred(() => answer(interaction, ports, language, person, operation, args));
}

// ---------------------------------------------------------------- components

function handleComponent(interaction: DiscordInteraction, ports: DiscordPorts): Handled {
    const language = languageFor(interaction.locale);
    const content = interaction.message?.content ?? "";

    if (interaction.data?.custom_id !== "share" || content.length === 0) {
        return { response: { type: RESPONSE.updateMessage, data: { components: [] } } };
    }

    // The button goes away on the private copy, and a public copy is posted as
    // a follow-up — which needs no permission in the channel, unlike a bot post.
    return {
        response: { type: RESPONSE.updateMessage, data: { components: [] } },
        work: () =>
            ports.api.followUp(interaction.token, interaction.application_id, {
                content: `${content}\n${chrome(language, "shared")}`.slice(0, DISCORD_TEXT_LIMIT),
                ephemeral: false,
            }),
    };
}

// ------------------------------------------------------------------- running

async function answerWithFile(
    interaction: DiscordInteraction,
    ports: DiscordPorts,
    language: BotLanguage,
    person: string,
    operation: BotOperation,
    args: Record<string, unknown>,
    url: string,
): Promise<void> {
    const input = operation.fileInput;
    const bytes = await ports.api.download(url, MAX_ATTACHMENT_BYTES);

    if (bytes === "too_large" || bytes === null || input === null) {
        await ports.api.editOriginal(interaction.token, interaction.application_id, {
            content:
                bytes === "too_large"
                    ? chrome(language, "attachmentTooLarge", {
                          max: describeSize(MAX_ATTACHMENT_BYTES),
                      })
                    : chrome(language, "attachmentFailed"),
        });

        return;
    }

    let binary = "";

    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }

    const filled: Record<string, unknown> = { ...args, [input.field]: btoa(binary) };

    if (input.encodingField !== undefined) {
        filled[input.encodingField] = "base64";
    }

    await answer(interaction, ports, language, person, operation, filled);
}

async function answer(
    interaction: DiscordInteraction,
    ports: DiscordPorts,
    language: BotLanguage,
    person: string,
    operation: BotOperation,
    args: Readonly<Record<string, unknown>>,
): Promise<void> {
    const { api } = ports;
    const result = await ports.run(operation, person, args);

    if (result.kind === "refused") {
        await api.editOriginal(interaction.token, interaction.application_id, {
            content: botRefusal(language, result.reason, {
                seconds: result.retryAfterSeconds ?? 60,
                days: result.daysLeft ?? 7,
            }),
        });

        return;
    }

    const reply = renderOutcome(result.outcome);
    const secret = operation.handling === "secret";
    const delivery = chooseDelivery(
        reply,
        formatDiscord(reply, { secret }),
        DISCORD_TEXT_LIMIT,
        chrome(language, "resultAttached", { size: describeSize(reply.body.length) }),
    );
    const href = hrefOf(operation.toolId);
    const buttons: unknown[] = [];

    // A secret is never offered for sharing, and neither is an attached result.
    if (!secret && delivery.text !== null && delivery.files.length === 0 && reply.ok) {
        buttons.push({
            type: 2,
            style: 2,
            label: chrome(language, "shareToChannel"),
            custom_id: "share",
        });
    }

    if (href !== null) {
        buttons.push({
            type: 2,
            style: 5,
            label: chrome(language, "openOnToolForge"),
            url: absoluteUrl(href),
        });
    }

    await api.editOriginal(interaction.token, interaction.application_id, {
        ...(delivery.text === null ? {} : { content: delivery.text }),
        components: buttons.length === 0 ? [] : [{ type: 1, components: buttons }],
        files: delivery.files,
    });
}

export type { DiscordOption };
