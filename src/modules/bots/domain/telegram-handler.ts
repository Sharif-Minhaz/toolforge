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
import {
    argumentRefusal,
    botRefusal,
    chooseLanguage,
    chrome,
    formatDuration,
    type BotLanguage,
} from "./chrome";
import { chooseDelivery, describeSize, TELEGRAM_TEXT_LIMIT } from "./deliver";
import { kebabName, type Field } from "./fields";
import { hasSecretInput } from "./handling";
import {
    MAX_ATTACHMENT_BYTES,
    operationsInCategory,
    resolveCommand,
    type BotOperation,
} from "./operations";
import { parseArguments, serialiseFlags } from "./parse-args";
import { renderOutcome, type Reply, type ReplyFile } from "./render";
import type { RunResult } from "./run";
import { DELETE_DELAYS } from "./sweep";
import {
    copyableBody,
    decodeCallback,
    encodeCallback,
    escapeHtml,
    formatTelegram,
    parseCommand,
    promptLine,
    readPromptLine,
    rowsOf,
    type InlineButton,
    type ReplyMarkup,
    type TelegramMessage,
    type TelegramUpdate,
} from "./telegram";

/**
 * What the Telegram bot does with one update.
 *
 * Written against ports — the Bot API, the tool runner, the settings store, the
 * clock — so every branch is exercised in memory, including the ones that need
 * Telegram to refuse something. `repository/telegram.ts` supplies the real ones.
 */

export type SentMessage = number | null;

export type TelegramApi = {
    /** `null` when Telegram refused — the person blocked the bot, or never started it. */
    readonly sendMessage: (input: {
        readonly chatId: number;
        readonly text: string;
        readonly markup?: ReplyMarkup;
        readonly replyTo?: number;
    }) => Promise<SentMessage>;
    readonly editMessage: (input: {
        readonly chatId: number;
        readonly messageId: number;
        readonly text: string;
        readonly markup?: ReplyMarkup;
    }) => Promise<void>;
    readonly sendFile: (input: {
        readonly chatId: number;
        readonly file: ReplyFile;
        readonly caption?: string;
        readonly markup?: ReplyMarkup;
        readonly replyTo?: number;
    }) => Promise<SentMessage>;
    readonly deleteMessage: (chatId: number, messageId: number) => Promise<void>;
    readonly answerCallback: (id: string, text?: string) => Promise<void>;
    readonly answerInline: (input: {
        readonly id: string;
        readonly results: readonly InlineArticle[];
        readonly button?: { readonly text: string; readonly startParameter: string };
    }) => Promise<void>;
    /** `null` for a file that is too large or cannot be fetched. */
    readonly download: (
        fileId: string,
        maxBytes: number,
    ) => Promise<Uint8Array | "too_large" | null>;
};

export type InlineArticle = {
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly text: string;
};

export type PersonSettings = {
    readonly language: string | null;
    readonly deleteAfterSeconds: number;
};

export type TelegramPorts = {
    readonly api: TelegramApi;
    readonly botUsername: string;
    readonly run: (
        operation: BotOperation,
        personId: string,
        args: Readonly<Record<string, unknown>>,
    ) => Promise<RunResult>;
    readonly settings: {
        readonly get: (userId: number) => Promise<PersonSettings>;
        readonly set: (
            userId: number,
            patch: { language?: BotLanguage; deleteAfterSeconds?: number },
        ) => Promise<void>;
    };
    /** Promise to delete a message `afterSeconds` from now. */
    readonly scheduleDelete: (
        chatId: number,
        messageId: number,
        afterSeconds: number,
    ) => Promise<void>;
};

export async function handleTelegramUpdate(
    update: TelegramUpdate,
    ports: TelegramPorts,
): Promise<void> {
    if (update.message !== undefined) {
        await handleMessage(update.message, ports);

        return;
    }

    if (update.callback_query !== undefined) {
        await handleCallback(update.callback_query, ports);

        return;
    }

    if (update.inline_query !== undefined) {
        await handleInline(update.inline_query, ports);
    }
}

// ----------------------------------------------------------------- messages

const SETTINGS_DEFAULT: PersonSettings = { language: null, deleteAfterSeconds: 600 };

async function personSettings(ports: TelegramPorts, userId: number): Promise<PersonSettings> {
    return ports.settings.get(userId).catch(() => SETTINGS_DEFAULT);
}

async function handleMessage(message: TelegramMessage, ports: TelegramPorts): Promise<void> {
    const from = message.from;

    if (from === undefined || from.is_bot === true) {
        return;
    }

    const settings = await personSettings(ports, from.id);
    const language = chooseLanguage(settings.language, from.language_code);
    const text = message.text ?? message.caption ?? "";
    const isPrivate = message.chat.type === "private";

    // An answer to one of our prompts is run as if the whole line had been typed.
    const prompt = promptOf(message);
    const typed = text.startsWith("/") ? parseCommand(text, ports.botUsername) : null;
    const command =
        typed ??
        (prompt === null ? null : { name: prompt.command, rest: joinFlags(prompt.flags, text) });

    if (command === null) {
        // Text that is not for us. In a private chat, point at the way in;
        // in a group, say nothing — privacy mode means we are not meant to read it.
        if (isPrivate && !text.startsWith("/") && message.document === undefined) {
            await ports.api.sendMessage({
                chatId: message.chat.id,
                text: escapeHtml(chrome(language, "inlineHint")),
            });
        }

        return;
    }

    const context: Context = { ports, message, fromId: from.id, language, settings };

    switch (command.name) {
        case "start":
            await handleStart(context, command.rest);

            return;
        case "help":
            await reply(context, escapeHtml(chrome(language, "help", { bot: ports.botUsername })));

            return;
        case "tools":
            await showCategories(context);

            return;
        case "settings":
            await showSettings(context);

            return;
        default:
            await runCommand(context, command.name, command.rest);
    }
}

type Context = {
    readonly ports: TelegramPorts;
    readonly message: TelegramMessage;
    readonly fromId: number;
    readonly language: BotLanguage;
    readonly settings: PersonSettings;
};

function promptOf(message: TelegramMessage): { command: string; flags: string } | null {
    const replied = message.reply_to_message;

    if (replied === undefined || replied.from?.is_bot !== true || replied.text === undefined) {
        return null;
    }

    return readPromptLine(replied.text);
}

function joinFlags(flags: string, text: string): string {
    // `--` ends the options, so an answer that starts with dashes stays text.
    return `${flags}${flags.length > 0 ? " " : ""}-- ${text}`;
}

async function reply(context: Context, text: string, markup?: ReplyMarkup): Promise<SentMessage> {
    return context.ports.api.sendMessage({
        chatId: context.message.chat.id,
        text,
        ...(markup === undefined ? {} : { markup }),
        replyTo: context.message.message_id,
    });
}

async function handleStart(context: Context, payload: string): Promise<void> {
    const operation = resolveCommand(BOT_OPERATIONS, payload.trim());

    // `t.me/<bot>?start=<command>` is how a group hands a secret tool to a
    // private chat: it arrives here as the first message.
    if (operation !== null && context.message.chat.type === "private") {
        await runOperationFlow(context, operation, "", null);

        return;
    }

    await reply(context, escapeHtml(chrome(context.language, "start")), openToolsMarkup(context));
}

function openToolsMarkup(context: Context): ReplyMarkup {
    return {
        inline_keyboard: [[{ text: chrome(context.language, "pickCategory"), callback_data: "t" }]],
    };
}

// ------------------------------------------------------------------ running

async function runCommand(context: Context, name: string, rest: string): Promise<void> {
    const operation = resolveCommand(BOT_OPERATIONS, name);

    if (operation !== null) {
        await runOperationFlow(context, operation, rest, repliedText(context.message));

        return;
    }

    const linkOut = BOT_LINK_OUTS.find((candidate) => candidate.command === name.toLowerCase());

    if (linkOut !== undefined) {
        const label = toolName(context.language, linkOut.toolId);

        await reply(
            context,
            escapeHtml(chrome(context.language, "opensInBrowser", { name: label })),
            {
                inline_keyboard: [
                    [
                        {
                            text: chrome(context.language, "openTool", { name: label }),
                            url: absoluteUrl(linkOut.href),
                        },
                    ],
                ],
            },
        );

        return;
    }

    await reply(context, escapeHtml(chrome(context.language, "unknownCommand", { command: name })));
}

function repliedText(message: TelegramMessage): string | null {
    const replied = message.reply_to_message;

    // A prompt of ours is not the thing being replied about.
    if (replied === undefined || replied.from?.is_bot === true) {
        return null;
    }

    return replied.text ?? replied.caption ?? null;
}

async function runOperationFlow(
    context: Context,
    operation: BotOperation,
    rest: string,
    replied: string | null,
): Promise<void> {
    const { language } = context;
    const parsed = parseArguments({
        fields: operation.fields,
        primary: operation.primary,
        text: rest,
        replied,
    });

    if (!parsed.ok) {
        await reply(
            context,
            escapeHtml(
                argumentRefusal(language, parsed.reason, {
                    flag: parsed.flag ?? "",
                    accepted: parsed.accepted.join(", "),
                }),
            ),
        );

        return;
    }

    const missing = missingOptions(operation, parsed.args);

    if (missing.length > 0) {
        await showUsage(context, operation, parsed.args, missing);

        return;
    }

    const args: Record<string, unknown> = { ...parsed.args };
    const attached = await attachFile(context, operation, args);

    if (attached === "stop") {
        return;
    }

    const needsText =
        operation.primary !== null &&
        operation.fields.some((field) => field.key === operation.primary && field.required) &&
        !(operation.primary in args);

    if (needsText && operation.fileInput === null) {
        await askForText(context, operation, args);

        return;
    }

    await execute(context, operation, args);
}

/**
 * The required options nothing is going to fill: not the message's own text, not
 * an attached file, and not a button on the prompt.
 *
 * Guided mode asks for one thing, the primary text. A tool that needs a second —
 * `aes` and its passphrase — would otherwise run without it and answer with the
 * schema's own complaint.
 */
function missingOptions(
    operation: BotOperation,
    args: Readonly<Record<string, unknown>>,
): readonly Field[] {
    const file = operation.fileInput;
    const fromFile = file === null ? [] : [file.field, file.encodingField, file.nameField];
    const prompted = operation.primary !== null && !(operation.primary in args);
    const choice = prompted ? firstChoice(operation) : null;
    const button = choice === null ? undefined : operation.fields[choice.index]?.key;

    return operation.fields.filter(
        (field) =>
            field.required &&
            !(field.key in args) &&
            field.key !== operation.primary &&
            field.key !== button &&
            !fromFile.includes(field.key),
    );
}

/**
 * Show the whole line to send, rather than asking for one option at a time.
 *
 * A prompt keeps its answers in its own first line, so asking in turn would
 * leave a passphrase sitting in the bot's message. Nothing typed is echoed back
 * except the choices, switches and numbers.
 */
async function showUsage(
    context: Context,
    operation: BotOperation,
    args: Readonly<Record<string, unknown>>,
    missing: readonly Field[],
): Promise<void> {
    const { language, message, fromId, ports } = context;

    if (Object.keys(args).length > 0) {
        await removeSecretMessage(context, operation);
    }

    const kept = Object.fromEntries(
        operation.fields
            .filter((field) => field.kind !== "text" && field.kind !== "json" && field.key in args)
            .map((field) => [field.key, args[field.key]]),
    );
    const example = [
        `/${operation.command}`,
        serialiseFlags(kept, kebabName),
        ...missing.map((field) => `--${kebabName(field.key)} ${placeholder(field)}`),
        operation.primary !== null && operation.fileInput === null
            ? kebabName(operation.primary).toUpperCase()
            : "",
    ]
        .filter((part) => part.length > 0)
        .join(" ");
    const explanation = chrome(
        language,
        operation.fileInput === null ? "needsOptions" : "needsOptionsFile",
        {
            command: operation.command,
            flags: missing.map((field) => `--${kebabName(field.key)}`).join(", "),
        },
    );
    // A group is no place to type a key, so it gets the way to the private chat.
    const toPrivate =
        hasSecretInput(operation.tool.name) &&
        message.chat.type !== "private" &&
        message.from?.id === fromId;

    await reply(
        context,
        `${escapeHtml(explanation)}\n<code>${escapeHtml(example)}</code>`,
        toPrivate
            ? {
                  inline_keyboard: [
                      [
                          {
                              text: chrome(language, "getPrivately"),
                              url: `https://t.me/${ports.botUsername}?start=${operation.command}`,
                          },
                      ],
                  ],
              }
            : undefined,
    );
}

function placeholder(field: Field): string {
    if (field.kind === "choice") {
        return field.options.join("|");
    }

    const name = kebabName(field.key).toUpperCase();

    return field.kind === "text" ? `"${name}"` : name;
}

/**
 * The caller's own message holds the key. Remove it where the platform lets us —
 * and only when the message is theirs: a button press arrives on *our* message.
 */
async function removeSecretMessage(context: Context, operation: BotOperation): Promise<void> {
    const { ports, message, fromId } = context;

    if (hasSecretInput(operation.tool.name) && message.from?.id === fromId) {
        await ports.api.deleteMessage(message.chat.id, message.message_id).catch(() => undefined);
    }
}

/** Fills the file field from an attached document, or says why it cannot. */
async function attachFile(
    context: Context,
    operation: BotOperation,
    args: Record<string, unknown>,
): Promise<"ok" | "stop"> {
    const input = operation.fileInput;

    if (input === null) {
        return "ok";
    }

    const { ports, message, language } = context;
    const photo = message.photo ?? message.reply_to_message?.photo;
    const converting = operation.tool.name === "toolforge_pdf_converter_convert";
    const attached = message.document ?? message.reply_to_message?.document;

    // A photo sent as a photo has lost its metadata, which only matters to a tool
    // that reads metadata. On a PDF page it is still the picture. Telegram lists
    // its sizes smallest first, and always as JPEG.
    const largest = photo?.at(-1);
    const document =
        attached ??
        (converting && largest !== undefined
            ? { file_id: largest.file_id, file_name: "photo.jpg" }
            : undefined);

    // Said before the download rather than after it.
    if (
        converting &&
        document?.file_name !== undefined &&
        !convertsWithoutBrowser(document.file_name)
    ) {
        await reply(
            context,
            escapeHtml(chrome(language, "unreadableDocument", { command: operation.command })),
        );

        return "stop";
    }

    if (document === undefined) {
        const compressed = photo !== undefined;

        await reply(
            context,
            escapeHtml(
                compressed
                    ? chrome(language, "photoCompressed")
                    : chrome(language, "promptFile", { command: operation.command }),
            ),
        );

        return "stop";
    }

    const bytes = await ports.api.download(document.file_id, MAX_ATTACHMENT_BYTES);

    if (bytes === "too_large") {
        await reply(
            context,
            escapeHtml(
                chrome(language, "attachmentTooLarge", { max: describeSize(MAX_ATTACHMENT_BYTES) }),
            ),
        );

        return "stop";
    }

    if (bytes === null) {
        await reply(context, escapeHtml(chrome(language, "attachmentFailed")));

        return "stop";
    }

    args[input.field] = toBase64(bytes);

    if (input.encodingField !== undefined) {
        args[input.encodingField] = "base64";
    }

    if (input.nameField !== undefined && document.file_name !== undefined) {
        args[input.nameField] = document.file_name;
    }

    return "ok";
}

function toBase64(bytes: Uint8Array): string {
    let binary = "";

    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }

    return btoa(binary);
}

/**
 * No text was given: ask for it, and keep the tool and its options in the
 * prompt itself so nothing has to be stored.
 *
 * A tool with a choice field gets that field as buttons, and so cannot also
 * carry a force-reply (Telegram allows one markup per message), so its prompt
 * says to reply to it. A tool without gets the force-reply, which in a private
 * chat opens the reply box by itself.
 */
async function askForText(
    context: Context,
    operation: BotOperation,
    args: Readonly<Record<string, unknown>>,
): Promise<void> {
    const { language } = context;
    const flags = serialiseFlags(args, kebabName);
    const choice = firstChoice(operation);
    const lines = [
        promptLine(operation.command, flags),
        chrome(language, "promptText", { command: operation.command }),
    ];

    if (choice !== null) {
        lines.push(chrome(language, "replyToThis"));
    }

    const markup: ReplyMarkup =
        choice === null
            ? { force_reply: true, selective: true }
            : { inline_keyboard: choiceRows(operation, choice.index, args) };

    await reply(context, escapeHtml(lines.join("\n")), markup);
}

function firstChoice(operation: BotOperation): { index: number } | null {
    const index = operation.fields.findIndex(
        (field) =>
            field.kind === "choice" && field.options.length >= 2 && field.options.length <= 6,
    );

    return index === -1 ? null : { index };
}

function choiceRows(
    operation: BotOperation,
    fieldIndex: number,
    args: Readonly<Record<string, unknown>>,
): readonly (readonly InlineButton[])[] {
    const field = operation.fields[fieldIndex];

    if (field === undefined || field.kind !== "choice") {
        return [];
    }

    const current = args[field.key];
    const buttons = field.options.map((option, optionIndex) => ({
        text: String(current) === option ? `${option} ✓` : option,
        callback_data: encodeCallback({
            kind: "choose",
            command: operation.command,
            field: fieldIndex,
            option: optionIndex,
        }),
    }));

    return rowsOf(buttons, 3);
}

async function execute(
    context: Context,
    operation: BotOperation,
    args: Readonly<Record<string, unknown>>,
): Promise<void> {
    const { ports, message, language, fromId } = context;
    const secret = operation.handling === "secret";
    const isPrivate = message.chat.type === "private";

    await removeSecretMessage(context, operation);

    const result = await ports.run(operation, String(fromId), args);

    if (result.kind === "refused") {
        await reply(context, escapeHtml(refusalText(language, result)));

        return;
    }

    const answer = renderOutcome(result.outcome);
    const target = secret && !isPrivate ? fromId : message.chat.id;
    const sent = await deliver(context, operation, answer, target, secret);

    if (secret && !isPrivate) {
        if (sent === null) {
            await reply(context, escapeHtml(chrome(language, "startFirst")), {
                inline_keyboard: [
                    [
                        {
                            text: chrome(language, "getPrivately"),
                            url: `https://t.me/${ports.botUsername}?start=${operation.command}`,
                        },
                    ],
                ],
            });

            return;
        }

        await reply(context, escapeHtml(chrome(language, "sentPrivately")));
    }
}

function refusalText(
    language: BotLanguage,
    result: Extract<RunResult, { kind: "refused" }>,
): string {
    return botRefusal(language, result.reason, {
        seconds: result.retryAfterSeconds ?? 60,
        days: result.daysLeft ?? 7,
    });
}

/** Sends one answer to `target`; returns the first message id, or `null` if Telegram refused. */
async function deliver(
    context: Context,
    operation: BotOperation,
    answer: Reply,
    target: number,
    secret: boolean,
): Promise<SentMessage> {
    const { ports, language, message, settings } = context;
    const formatted = formatTelegram(answer, { secret });
    const delivery = chooseDelivery(
        answer,
        formatted,
        TELEGRAM_TEXT_LIMIT,
        escapeHtml(
            chrome(language, "resultAttached", {
                size: describeSize(answer.body.length),
            }),
        ),
    );
    const inGroup = target === message.chat.id && message.chat.type !== "private";
    const buttons = resultButtons(context, operation, answer, secret);
    const markup: ReplyMarkup | undefined =
        buttons.length === 0 ? undefined : { inline_keyboard: [buttons] };
    const replyTo = inGroup ? message.message_id : undefined;
    const sentIds: number[] = [];

    if (delivery.text !== null) {
        const id = await ports.api.sendMessage({
            chatId: target,
            text: delivery.text,
            ...(markup === undefined || delivery.files.length > 0 ? {} : { markup }),
            ...(replyTo === undefined ? {} : { replyTo }),
        });

        if (id === null) {
            return null;
        }

        sentIds.push(id);
    }

    for (const [index, file] of delivery.files.entries()) {
        const last = index === delivery.files.length - 1;
        const id = await ports.api.sendFile({
            chatId: target,
            file,
            ...(last && markup !== undefined ? { markup } : {}),
            ...(replyTo === undefined ? {} : { replyTo }),
        });

        if (id === null) {
            return sentIds[0] ?? null;
        }

        sentIds.push(id);
    }

    if (secret && message.chat.type === "private") {
        // Only the private chat is swept: a group copy would not exist at all.
        for (const id of sentIds) {
            await ports
                .scheduleDelete(target, id, settings.deleteAfterSeconds)
                .catch(() => undefined);
        }

        if (sentIds.length > 0) {
            const note = await ports.api.sendMessage({
                chatId: target,
                text: escapeHtml(
                    chrome(language, "deletesIn", {
                        time: formatDuration(language, settings.deleteAfterSeconds),
                    }),
                ),
            });

            if (note !== null) {
                await ports
                    .scheduleDelete(target, note, settings.deleteAfterSeconds)
                    .catch(() => undefined);
            }
        }
    }

    return sentIds[0] ?? 0;
}

function resultButtons(
    context: Context,
    operation: BotOperation,
    answer: Reply,
    secret: boolean,
): readonly InlineButton[] {
    const { language } = context;
    const buttons: InlineButton[] = [];
    const copy = copyableBody(answer, secret);

    if (copy !== null) {
        buttons.push({ text: chrome(language, "copy"), copy_text: { text: copy } });
    }

    if (secret) {
        buttons.push({ text: chrome(language, "delete"), callback_data: "x" });

        return buttons;
    }

    const href = hrefOf(operation.toolId);

    if (href !== null) {
        buttons.push({ text: chrome(language, "openOnToolForge"), url: absoluteUrl(href) });
    }

    return buttons;
}

// -------------------------------------------------------------------- tools

async function showCategories(context: Context): Promise<void> {
    const { language } = context;

    await reply(context, escapeHtml(chrome(language, "pickCategory")), categoriesMarkup(language));
}

function categoriesMarkup(language: BotLanguage): ReplyMarkup {
    const buttons = allCategories().map((category) => ({
        text: categoryName(language, category),
        callback_data: encodeCallback({ kind: "category", category }),
    }));

    return { inline_keyboard: rowsOf(buttons, 2) };
}

function toolsMarkup(
    language: BotLanguage,
    category: Parameters<typeof operationsInCategory>[1],
): ReplyMarkup {
    const operations = operationsInCategory(BOT_OPERATIONS, category);
    const perTool = new Map<string, number>();

    for (const operation of operations) {
        perTool.set(operation.toolId, (perTool.get(operation.toolId) ?? 0) + 1);
    }

    const run: InlineButton[] = operations.map((operation) => ({
        text: operationLabel(language, operation, (perTool.get(operation.toolId) ?? 0) > 1),
        callback_data: encodeCallback({ kind: "operation", command: operation.command }),
    }));
    const open: InlineButton[] = BOT_LINK_OUTS.filter(
        (linkOut) => linkOut.category === category,
    ).map((linkOut) => ({
        text: `${toolName(language, linkOut.toolId)} ↗`,
        url: absoluteUrl(linkOut.href),
    }));

    return {
        inline_keyboard: [
            ...rowsOf([...run, ...open], 2),
            [{ text: chrome(language, "back"), callback_data: "t" }],
        ],
    };
}

function operationLabel(language: BotLanguage, operation: BotOperation, shared: boolean): string {
    const name = toolName(language, operation.toolId);

    if (!shared) {
        return name;
    }

    const verb = operation.command.slice(operation.toolId.replaceAll("-", "_").length + 1);

    return `${name} · ${verb.replaceAll("_", " ")}`;
}

// ---------------------------------------------------------------- callbacks

type CallbackQuery = NonNullable<TelegramUpdate["callback_query"]>;

async function handleCallback(query: CallbackQuery, ports: TelegramPorts): Promise<void> {
    const settings = await personSettings(ports, query.from.id);
    const language = chooseLanguage(settings.language, query.from.language_code);
    const callback = decodeCallback(query.data ?? "", allCategories());
    const message = query.message;

    if (callback === null || message === undefined) {
        await ports.api.answerCallback(query.id);

        return;
    }

    const chatId = message.chat.id;

    switch (callback.kind) {
        case "categories":
            await ports.api.editMessage({
                chatId,
                messageId: message.message_id,
                text: escapeHtml(chrome(language, "pickCategory")),
                markup: categoriesMarkup(language),
            });
            break;
        case "category":
            await ports.api.editMessage({
                chatId,
                messageId: message.message_id,
                text: escapeHtml(
                    `${categoryName(language, callback.category)}\n${chrome(language, "pickTool")}`,
                ),
                markup: toolsMarkup(language, callback.category),
            });
            break;
        case "operation": {
            const operation = resolveCommand(BOT_OPERATIONS, callback.command);

            if (operation !== null) {
                const context = syntheticContext(ports, message, query.from.id, language, settings);

                await runOperationFlow(context, operation, "", null);
            }

            break;
        }
        case "choose":
            await chooseOption(ports, message, callback);
            break;
        case "delete":
            await ports.api.deleteMessage(chatId, message.message_id).catch(() => undefined);
            break;
        case "language":
            await ports.settings.set(query.from.id, {
                language: callback.language === "bn" ? "bn" : "en",
            });
            await showSettingsAt(ports, chatId, message.message_id, query.from);
            break;
        case "delay":
            if ((DELETE_DELAYS as readonly number[]).includes(callback.seconds)) {
                await ports.settings.set(query.from.id, { deleteAfterSeconds: callback.seconds });
                await showSettingsAt(ports, chatId, message.message_id, query.from);
            }

            break;
    }

    await ports.api.answerCallback(query.id);
}

/** A callback has no command message to reply to, so the keyboard's own message stands in. */
function syntheticContext(
    ports: TelegramPorts,
    message: NonNullable<CallbackQuery["message"]>,
    fromId: number,
    language: BotLanguage,
    settings: PersonSettings,
): Context {
    return { ports, message, fromId, language, settings };
}

async function chooseOption(
    ports: TelegramPorts,
    message: NonNullable<CallbackQuery["message"]>,
    callback: Extract<ReturnType<typeof decodeCallback>, { kind: "choose" }>,
): Promise<void> {
    const operation = resolveCommand(BOT_OPERATIONS, callback.command);
    const field = operation?.fields[callback.field];
    const prompt = message.text === undefined ? null : readPromptLine(message.text);

    if (
        operation === undefined ||
        operation === null ||
        field === undefined ||
        field.kind !== "choice" ||
        prompt === null
    ) {
        return;
    }

    const option = field.options[callback.option];

    if (option === undefined) {
        return;
    }

    const current = parseArguments({
        fields: operation.fields,
        primary: operation.primary,
        text: prompt.flags,
        replied: null,
    });
    const args: Record<string, unknown> = current.ok ? { ...current.args } : {};

    args[field.key] = field.numeric ? Number(option) : option;

    const lines = (message.text ?? "").split("\n");

    lines[0] = promptLine(operation.command, serialiseFlags(args, kebabName));

    await ports.api.editMessage({
        chatId: message.chat.id,
        messageId: message.message_id,
        text: escapeHtml(lines.join("\n")),
        markup: { inline_keyboard: choiceRows(operation, callback.field, args) },
    });
}

// ----------------------------------------------------------------- settings

async function showSettings(context: Context): Promise<void> {
    const { language, settings } = context;

    await reply(
        context,
        escapeHtml(settingsText(language, settings)),
        settingsMarkup(language, settings),
    );
}

async function showSettingsAt(
    ports: TelegramPorts,
    chatId: number,
    messageId: number,
    person: CallbackQuery["from"],
): Promise<void> {
    const settings = await personSettings(ports, person.id);
    const language = chooseLanguage(settings.language, person.language_code);

    await ports.api.editMessage({
        chatId,
        messageId,
        text: escapeHtml(settingsText(language, settings)),
        markup: settingsMarkup(language, settings),
    });
}

function settingsText(language: BotLanguage, settings: PersonSettings): string {
    return [
        chrome(language, "settingsTitle"),
        chrome(language, "settingsLanguage", {
            language: chrome(language, language === "bn" ? "languageBangla" : "languageEnglish"),
        }),
        chrome(language, "settingsDelete", {
            time: formatDuration(language, settings.deleteAfterSeconds),
        }),
    ].join("\n");
}

function settingsMarkup(language: BotLanguage, settings: PersonSettings): ReplyMarkup {
    return {
        inline_keyboard: [
            [
                {
                    text: chrome(language, "languageEnglish"),
                    callback_data: encodeCallback({ kind: "language", language: "en" }),
                },
                {
                    text: chrome(language, "languageBangla"),
                    callback_data: encodeCallback({ kind: "language", language: "bn" }),
                },
            ],
            DELETE_DELAYS.map((seconds) => ({
                text: `${seconds === settings.deleteAfterSeconds ? "✓ " : ""}${formatDuration(language, seconds)}`,
                callback_data: encodeCallback({ kind: "delay", seconds }),
            })),
        ],
    };
}

// ------------------------------------------------------------------- inline

type InlineQuery = NonNullable<TelegramUpdate["inline_query"]>;

/** Telegram allows a title this long in an inline result. */
const INLINE_TITLE = 64;

async function handleInline(query: InlineQuery, ports: TelegramPorts): Promise<void> {
    const settings = await personSettings(ports, query.from.id);
    const language = chooseLanguage(settings.language, query.from.language_code);
    const [first = ""] = query.query.trim().split(/\s+/);
    const operation = first === "" ? null : resolveCommand(BOT_OPERATIONS, first);

    if (operation === null) {
        await ports.api.answerInline({ id: query.id, results: [] });

        return;
    }

    // Inline answers are posted into a chat the bot may not be in, so they can
    // never be deleted afterwards, and the query must be answered in seconds.
    // Secret and network tools therefore answer with one way into the private chat.
    if (operation.handling !== "plain" || operation.fileInput !== null) {
        await ports.api.answerInline({
            id: query.id,
            results: [],
            button: {
                text: chrome(language, "getPrivately"),
                startParameter: operation.command,
            },
        });

        return;
    }

    const parsed = parseArguments({
        fields: operation.fields,
        primary: operation.primary,
        text: normaliseInlineDashes(query.query.trim().slice(first.length).trim()),
        replied: null,
    });

    if (!parsed.ok || (operation.primary !== null && !(operation.primary in parsed.args))) {
        await ports.api.answerInline({ id: query.id, results: [] });

        return;
    }

    const result = await ports.run(operation, String(query.from.id), parsed.args);

    if (result.kind === "refused") {
        await ports.api.answerInline({ id: query.id, results: [] });

        return;
    }

    const answer = renderOutcome(result.outcome);

    if (!answer.ok || answer.files.length > 0) {
        await ports.api.answerInline({ id: query.id, results: [] });

        return;
    }

    const formatted = formatTelegram(answer, { secret: false });

    if (formatted.length > TELEGRAM_TEXT_LIMIT) {
        await ports.api.answerInline({ id: query.id, results: [] });

        return;
    }

    const headline = (answer.body.length > 0 ? answer.body : answer.summary).split("\n")[0] ?? "";

    await ports.api.answerInline({
        id: query.id,
        results: [
            {
                id: `${operation.command}-${answer.body.length}`.slice(0, 64),
                title: headline.slice(0, INLINE_TITLE),
                description: answer.summary.slice(0, 120),
                text: formatted,
            },
        ],
    });
}

function normaliseInlineDashes(text: string): string {
    return text.replace(/(^|\s)[—–](?=[A-Za-z-])/g, "$1--");
}
