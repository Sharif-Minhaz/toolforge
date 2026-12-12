import { logEvent } from "@/modules/observability/domain/logger";

import type { SentMessage, TelegramApi } from "../domain/telegram-handler";

/**
 * The Telegram Bot API over `fetch`.
 *
 * No `server-only` marker, unlike its neighbours: it holds no secret and reads no
 * environment — the token is a parameter — so a test can drive it with a fake
 * `fetch`, which a marker would forbid.
 *
 * A fixed host, so none of the outbound-request guards (CLAUDE.md rule 11) have
 * anything to resolve: nothing a person types ever becomes a URL here. The
 * token is in the path because that is how Telegram defines it, which is why no
 * request or response is ever logged — only the method and Telegram's own error
 * code.
 *
 * A call that fails is `null` or a no-op rather than a throw. Telegram refusing
 * a message is routine — the person blocked the bot, the message is gone — and
 * the handler's job is to decide what that means, not to crash an update.
 */

const HOST = "https://api.telegram.org";
const TIMEOUT_MS = 15_000;

type Fetch = typeof fetch;

type Envelope = { ok: boolean; result?: unknown; error_code?: number; description?: string };

export function createTelegramApi(token: string, fetchImpl: Fetch = fetch): TelegramApi {
    async function call(method: string, body: unknown): Promise<Envelope | null> {
        return send(method, {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
        });
    }

    async function send(
        method: string,
        init: { headers?: Record<string, string>; body: BodyInit },
    ): Promise<Envelope | null> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

        try {
            const response = await fetchImpl(`${HOST}/bot${token}/${method}`, {
                method: "POST",
                ...init,
                signal: controller.signal,
            });
            const envelope = (await response.json()) as Envelope;

            if (!envelope.ok) {
                logEvent("warn", "bots.telegram_refused", {
                    method,
                    code: envelope.error_code ?? response.status,
                });
            }

            return envelope;
        } catch {
            logEvent("warn", "bots.telegram_unreachable", { method });

            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    function idOf(envelope: Envelope | null): SentMessage {
        if (envelope === null || !envelope.ok) {
            return null;
        }

        const result = envelope.result as { message_id?: number } | undefined;

        return typeof result?.message_id === "number" ? result.message_id : 0;
    }

    return {
        sendMessage: async ({ chatId, text, markup, replyTo }) => {
            const payload = {
                chat_id: chatId,
                text,
                parse_mode: "HTML",
                link_preview_options: { is_disabled: true },
                ...(markup === undefined ? {} : { reply_markup: markup }),
                ...(replyTo === undefined
                    ? {}
                    : {
                          reply_parameters: {
                              message_id: replyTo,
                              allow_sending_without_reply: true,
                          },
                      }),
            };
            const first = await call("sendMessage", payload);

            // A 400 here is usually our own markup (an unbalanced tag from a
            // truncated answer). Saying the thing in plain text beats saying nothing.
            if (first !== null && !first.ok && first.error_code === 400) {
                return idOf(
                    await call("sendMessage", {
                        chat_id: chatId,
                        text: stripTags(text),
                        link_preview_options: { is_disabled: true },
                        ...(markup === undefined ? {} : { reply_markup: markup }),
                    }),
                );
            }

            return idOf(first);
        },
        editMessage: async ({ chatId, messageId, text, markup }) => {
            await call("editMessageText", {
                chat_id: chatId,
                message_id: messageId,
                text,
                parse_mode: "HTML",
                link_preview_options: { is_disabled: true },
                ...(markup === undefined ? {} : { reply_markup: markup }),
            });
        },
        sendFile: async ({ chatId, file, caption, markup, replyTo }) => {
            const form = new FormData();
            const field = file.kind === "audio" ? "audio" : "document";

            form.set("chat_id", String(chatId));
            form.set(
                field,
                new Blob([file.bytes.slice().buffer], { type: file.mime }),
                file.filename,
            );

            if (caption !== undefined) {
                form.set("caption", caption);
                form.set("parse_mode", "HTML");
            }

            if (markup !== undefined) {
                form.set("reply_markup", JSON.stringify(markup));
            }

            if (replyTo !== undefined) {
                form.set(
                    "reply_parameters",
                    JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true }),
                );
            }

            return idOf(
                await send(file.kind === "audio" ? "sendAudio" : "sendDocument", { body: form }),
            );
        },
        deleteMessage: async (chatId, messageId) => {
            await call("deleteMessage", { chat_id: chatId, message_id: messageId });
        },
        answerCallback: async (id, text) => {
            await call("answerCallbackQuery", {
                callback_query_id: id,
                ...(text === undefined ? {} : { text }),
            });
        },
        answerInline: async ({ id, results, button }) => {
            await call("answerInlineQuery", {
                inline_query_id: id,
                cache_time: 5,
                is_personal: true,
                results: results.map((result) => ({
                    type: "article",
                    id: result.id,
                    title: result.title,
                    description: result.description,
                    input_message_content: { message_text: result.text, parse_mode: "HTML" },
                })),
                ...(button === undefined
                    ? {}
                    : { button: { text: button.text, start_parameter: button.startParameter } }),
            });
        },
        download: async (fileId, maxBytes) => {
            const located = await call("getFile", { file_id: fileId });
            const info = located?.result as { file_path?: string; file_size?: number } | undefined;

            if (info?.file_path === undefined) {
                return null;
            }

            if ((info.file_size ?? 0) > maxBytes) {
                return "too_large";
            }

            try {
                const response = await fetchImpl(`${HOST}/file/bot${token}/${info.file_path}`);

                if (!response.ok) {
                    return null;
                }

                const bytes = new Uint8Array(await response.arrayBuffer());

                return bytes.length > maxBytes ? "too_large" : bytes;
            } catch {
                return null;
            }
        },
    };
}

/** The visible text of Telegram HTML, for the one retry after a parse refusal. */
export function stripTags(html: string): string {
    return html
        .replace(/<[^>]+>/g, "")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&amp;", "&");
}
