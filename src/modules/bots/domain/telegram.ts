import { z } from "zod";

import { timingSafeEqual } from "@/modules/tools/domain/timing-safe";
import type { ToolCategory } from "@/modules/tools/types";

import { TELEGRAM_COPY_LIMIT } from "./deliver";
import type { Reply } from "./render";

/**
 * Telegram's side of the seam: what an update looks like, the one check that
 * runs before anything is read, how a callback button carries its meaning, and
 * how a reply is dressed. Nothing here talks to Telegram.
 */

/** The marker that makes a bot message recognisable as a prompt, whatever its language. */
export const PROMPT_MARKER = "▸ ";

/**
 * Whether a webhook really came from Telegram.
 *
 * Telegram echoes back the `secret_token` given to `setWebhook`, so this header
 * is the whole authentication of the endpoint, and it is checked **before the
 * body is parsed** — an unauthenticated caller reaches no parser. Timing-safe,
 * and an unset secret refuses everything rather than comparing to nothing: a
 * deployment that forgot the variable is closed, not open.
 */
export function isTelegramRequest(presented: string | null, configured: string): boolean {
    const expected = configured.trim();

    if (expected.length === 0 || presented === null) {
        return false;
    }

    return timingSafeEqual(presented, expected);
}

const user = z.looseObject({
    id: z.number().int(),
    is_bot: z.boolean().optional(),
    language_code: z.string().optional(),
});

const chat = z.looseObject({
    id: z.number().int(),
    type: z.enum(["private", "group", "supergroup", "channel"]),
});

const document = z.looseObject({
    file_id: z.string(),
    file_name: z.string().optional(),
    file_size: z.number().optional(),
});

const baseMessage = z.looseObject({
    message_id: z.number().int(),
    from: user.optional(),
    chat,
    text: z.string().optional(),
    caption: z.string().optional(),
    document: document.optional(),
    photo: z.array(z.looseObject({ file_id: z.string() })).optional(),
});

const message = baseMessage.extend({ reply_to_message: baseMessage.optional() });

export const telegramUpdateSchema = z.looseObject({
    update_id: z.number().int(),
    message: message.optional(),
    callback_query: z
        .looseObject({
            id: z.string(),
            from: user,
            message: baseMessage.optional(),
            data: z.string().optional(),
        })
        .optional(),
    inline_query: z.looseObject({ id: z.string(), from: user, query: z.string() }).optional(),
});

export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>;
export type TelegramMessage = z.infer<typeof message>;

export type TelegramCommand = {
    /** Lower-cased, without the slash or the `@bot` suffix. */
    readonly name: string;
    /** Everything after the command, untouched. */
    readonly rest: string;
};

/**
 * `/base64@toolforge_bot hello` → `base64`, `hello`.
 *
 * Returns `null` for text that is not a command, and for a command addressed to
 * a *different* bot — in a group with several, answering another bot's command
 * is the surest way to be removed from it. Leading `—` or `–` is read as `--`,
 * because iOS turns a typed double hyphen into a dash and a person cannot tell.
 */
export function parseCommand(text: string, botUsername: string): TelegramCommand | null {
    const match = /^\/([A-Za-z0-9_]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/.exec(text.trim());

    if (match === null) {
        return null;
    }

    const [, name, target, rest] = match;

    if (name === undefined) {
        return null;
    }

    if (target !== undefined && target.toLowerCase() !== botUsername.toLowerCase()) {
        return null;
    }

    return { name: name.toLowerCase(), rest: normaliseDashes(rest ?? "") };
}

function normaliseDashes(text: string): string {
    return text.replace(/(^|\s)[—–](?=[A-Za-z-])/g, "$1--");
}

// ---------------------------------------------------------------- callbacks

export type Callback =
    | { readonly kind: "categories" }
    | { readonly kind: "category"; readonly category: ToolCategory }
    | { readonly kind: "operation"; readonly command: string }
    | {
          readonly kind: "choose";
          readonly command: string;
          readonly field: number;
          readonly option: number;
      }
    | { readonly kind: "delete" }
    | { readonly kind: "language"; readonly language: string }
    | { readonly kind: "delay"; readonly seconds: number };

/** Telegram refuses callback data over 64 bytes, so the codec is tight and tested at the limit. */
export const MAX_CALLBACK_BYTES = 64;

export function encodeCallback(callback: Callback): string {
    switch (callback.kind) {
        case "categories":
            return "t";
        case "category":
            return `c:${callback.category}`;
        case "operation":
            return `o:${callback.command}`;
        case "choose":
            return `s:${callback.command}:${callback.field}:${callback.option}`;
        case "delete":
            return "x";
        case "language":
            return `l:${callback.language}`;
        case "delay":
            return `d:${callback.seconds}`;
    }
}

export function decodeCallback(data: string, categories: readonly ToolCategory[]): Callback | null {
    const [tag, first, second, third] = data.split(":");

    switch (tag) {
        case "t":
            return { kind: "categories" };
        case "x":
            return { kind: "delete" };
        case "c": {
            const category = categories.find((candidate) => candidate === first);

            return category === undefined ? null : { kind: "category", category };
        }
        case "o":
            return first === undefined || first === ""
                ? null
                : { kind: "operation", command: first };
        case "s": {
            const field = Number(second);
            const option = Number(third);

            return first !== undefined &&
                Number.isInteger(field) &&
                Number.isInteger(option) &&
                field >= 0 &&
                option >= 0
                ? { kind: "choose", command: first, field, option }
                : null;
        }
        case "l":
            return first === "en" || first === "bn" ? { kind: "language", language: first } : null;
        case "d": {
            const seconds = Number(first);

            return Number.isInteger(seconds) && seconds > 0 ? { kind: "delay", seconds } : null;
        }
        default:
            return null;
    }
}

// ----------------------------------------------------------------- markup

export type InlineButton = {
    readonly text: string;
    readonly url?: string;
    readonly callback_data?: string;
    readonly copy_text?: { readonly text: string };
};

export type ReplyMarkup =
    | { readonly inline_keyboard: readonly (readonly InlineButton[])[] }
    | {
          readonly force_reply: true;
          readonly selective: true;
          readonly input_field_placeholder?: string;
      };

export function rowsOf<T>(items: readonly T[], perRow: number): readonly (readonly T[])[] {
    const rows: T[][] = [];

    for (let index = 0; index < items.length; index += perRow) {
        rows.push(items.slice(index, index + perRow));
    }

    return rows;
}

// ------------------------------------------------------------- formatting

export function escapeHtml(text: string): string {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export type FormatOptions = {
    /** A secret is hidden behind a spoiler and shown without a code block. */
    readonly secret: boolean;
};

/**
 * A reply as Telegram HTML.
 *
 * A single short answer is a `<code>` span, which Telegram copies on tap; a
 * longer one is a `<pre>` block; JSON is a `<pre>` with its language. A secret
 * is a spoiler instead — `<tg-spoiler>` may not wrap `code` or `pre`, so the
 * answer loses its monospace to be hidden, which is the right trade.
 */
export function formatTelegram(reply: Reply, options: FormatOptions): string {
    if (!reply.ok) {
        const detail = reply.body.length > 0 ? `\n<pre>${escapeHtml(reply.body)}</pre>` : "";

        return `${escapeHtml(reply.summary)}${detail}`;
    }

    if (reply.body.length === 0) {
        return escapeHtml(reply.summary);
    }

    const escaped = escapeHtml(reply.body);

    if (options.secret) {
        return `<tg-spoiler>${escaped}</tg-spoiler>`;
    }

    if (reply.isJson) {
        return `${escapeHtml(reply.summary)}\n<pre><code class="language-json">${escaped}</code></pre>`;
    }

    return reply.body.includes("\n") || reply.body.length > 80
        ? `<pre>${escaped}</pre>`
        : `<code>${escaped}</code>`;
}

/** Whether a copy button may carry this reply: short, a single answer, never a secret. */
export function copyableBody(reply: Reply, secret: boolean): string | null {
    if (secret || !reply.ok || reply.isJson) {
        return null;
    }

    return reply.body.length > 0 && reply.body.length <= TELEGRAM_COPY_LIMIT ? reply.body : null;
}

// ------------------------------------------------------------ prompt line

/**
 * The first line of a prompt: `▸ /base64 --mode decode`.
 *
 * It is how a guided conversation holds its state with no store: the tool and
 * its chosen options live in the message the person replies to, and the reply
 * is run as if they had typed the whole line.
 */
export function promptLine(command: string, flags: string): string {
    return `${PROMPT_MARKER}/${command}${flags.length > 0 ? ` ${flags}` : ""}`;
}

export function readPromptLine(text: string): { command: string; flags: string } | null {
    const first = text.split("\n")[0] ?? "";

    if (!first.startsWith(PROMPT_MARKER)) {
        return null;
    }

    const match = /^\/([a-z0-9_]+)(?:\s+(.*))?$/.exec(first.slice(PROMPT_MARKER.length));

    return match?.[1] === undefined ? null : { command: match[1], flags: match[2] ?? "" };
}
