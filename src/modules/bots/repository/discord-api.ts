import { logEvent } from "@/modules/observability/domain/logger";

import type { DiscordApi, DiscordMessage } from "../domain/discord-handler";
import type { ReplyFile } from "../domain/render";

/**
 * Discord's interaction webhooks over `fetch`.
 *
 * An interaction token is the credential for replying to *that* interaction, so
 * this needs no bot token and no channel permission — which is also why a
 * public share can be a follow-up rather than a post. The token is in the path
 * and is never logged.
 *
 * Like the Telegram client it carries no `server-only` marker: it reads no
 * environment, so a test can drive it with a fake `fetch`.
 */

const HOST = "https://discord.com/api/v10";
const TIMEOUT_MS = 15_000;

/**
 * The only hosts an attachment may be fetched from.
 *
 * The URL comes inside a signed interaction, so it is Discord's and not the
 * caller's — but "the platform said so" is still not a reason to let a fetch
 * follow it anywhere, and a CDN host list costs nothing. https only, no
 * redirects, and a hard size cap (CLAUDE.md rule 11).
 */
export const ATTACHMENT_HOSTS = ["cdn.discordapp.com", "media.discordapp.net"] as const;

export function isAttachmentUrl(raw: string): boolean {
    try {
        const url = new URL(raw);

        return (
            url.protocol === "https:" &&
            url.username === "" &&
            url.password === "" &&
            (ATTACHMENT_HOSTS as readonly string[]).includes(url.hostname)
        );
    } catch {
        return false;
    }
}

type Fetch = typeof fetch;

export function createDiscordApi(fetchImpl: Fetch = fetch): DiscordApi {
    async function send(
        method: "PATCH" | "POST",
        path: string,
        message: DiscordMessage,
        flags: number | undefined,
    ): Promise<void> {
        const payload = {
            ...(message.content === undefined ? {} : { content: message.content }),
            ...(message.components === undefined ? {} : { components: message.components }),
            allowed_mentions: { parse: [] },
            ...(flags === undefined ? {} : { flags }),
        };
        const files = message.files ?? [];
        const init = files.length === 0 ? jsonBody(payload) : multipartBody(payload, files);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

        try {
            const response = await fetchImpl(`${HOST}${path}`, {
                method,
                ...init,
                signal: controller.signal,
            });

            if (!response.ok) {
                logEvent("warn", "bots.discord_refused", { method, code: response.status });
            }
        } catch {
            logEvent("warn", "bots.discord_unreachable", { method });
        } finally {
            clearTimeout(timer);
        }
    }

    return {
        editOriginal: (token, appId, message) =>
            send("PATCH", `/webhooks/${appId}/${token}/messages/@original`, message, undefined),
        followUp: (token, appId, message) =>
            send(
                "POST",
                `/webhooks/${appId}/${token}`,
                message,
                message.ephemeral ? 64 : undefined,
            ),
        download: async (url, maxBytes) => {
            if (!isAttachmentUrl(url)) {
                return null;
            }

            try {
                const response = await fetchImpl(url, { redirect: "error" });

                if (!response.ok) {
                    return null;
                }

                const declared = Number(response.headers.get("content-length") ?? "0");

                if (declared > maxBytes) {
                    return "too_large";
                }

                const bytes = new Uint8Array(await response.arrayBuffer());

                return bytes.length > maxBytes ? "too_large" : bytes;
            } catch {
                return null;
            }
        },
    };
}

function jsonBody(payload: unknown): { headers: Record<string, string>; body: string } {
    return {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
    };
}

function multipartBody(
    payload: Record<string, unknown>,
    files: readonly ReplyFile[],
): { body: FormData } {
    const form = new FormData();

    form.set(
        "payload_json",
        JSON.stringify({
            ...payload,
            attachments: files.map((file, index) => ({ id: index, filename: file.filename })),
        }),
    );

    for (const [index, file] of files.entries()) {
        form.set(
            `files[${index}]`,
            new Blob([file.bytes.slice().buffer], { type: file.mime }),
            file.filename,
        );
    }

    return { body: form };
}
