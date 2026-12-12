import "server-only";

import { logEvent } from "@/modules/observability/domain/logger";
import { spendRateCounters } from "@/modules/tools/repository/rate-counter";

import { BOT_UPDATE_NAMESPACE, BOT_UPDATE_WINDOW_MS } from "../domain/limits";
import { runOperation } from "../domain/run";
import { isTelegramRequest, telegramUpdateSchema } from "../domain/telegram";
import { handleTelegramUpdate, type TelegramPorts } from "../domain/telegram-handler";
import { isBotQuotaConfigured, spendBotCounters } from "./quota";
import { telegramConfig } from "./config";
import { readSettings, scheduleDeletion, sweepDeletions, writeSettings } from "./storage";
import { createTelegramApi } from "./telegram-api";

/**
 * The Telegram webhook, in the order that matters.
 *
 * 1. **Authenticate before reading.** The secret header is compared before the
 *    body is parsed, so a stranger who finds the URL reaches no parser.
 * 2. **Bound the body.** An update is a few kilobytes; anything larger is not one.
 * 3. **De-duplicate by `update_id`.** Telegram redelivers an update it did not
 *    see acknowledged, and running a tool twice is worse than running it once.
 * 4. **Answer 200 whatever happens inside.** A non-2xx makes Telegram retry the
 *    same update, which would repeat whatever just failed. Only authentication
 *    and a missing configuration are not 200.
 *
 * Due deletions are swept *after* the response, so an answer never waits for
 * housekeeping; see `domain/sweep.ts` for why they are rows and not timers.
 */

const MAX_UPDATE_BYTES = 256 * 1024;

export async function handleTelegramWebhook(
    request: Request,
    after: (task: () => Promise<void>) => void,
): Promise<Response> {
    const config = telegramConfig();

    if (config === null) {
        return new Response(null, { status: 503 });
    }

    if (
        !isTelegramRequest(
            request.headers.get("x-telegram-bot-api-secret-token"),
            config.webhookSecret,
        )
    ) {
        return new Response(null, { status: 401 });
    }

    const declared = Number(request.headers.get("content-length") ?? "0");

    if (declared > MAX_UPDATE_BYTES) {
        return new Response(null, { status: 413 });
    }

    const raw = await request.text();

    if (raw.length > MAX_UPDATE_BYTES) {
        return new Response(null, { status: 413 });
    }

    let json: unknown;

    try {
        json = JSON.parse(raw);
    } catch {
        return new Response(null, { status: 400 });
    }

    const parsed = telegramUpdateSchema.safeParse(json);

    if (!parsed.success) {
        // Not an update we model (a poll, a chat-member change): acknowledge and move on.
        return new Response(null, { status: 200 });
    }

    const update = parsed.data;

    if (!(await isFirstDelivery(update.update_id))) {
        return new Response(null, { status: 200 });
    }

    const api = createTelegramApi(config.token);
    const ports: TelegramPorts = {
        api,
        botUsername: config.username,
        run: (operation, personId, args) =>
            runOperation(
                { spend: spendBotCounters, now: () => new Date() },
                { platform: "telegram", personId, operation, args },
            ),
        settings: {
            get: (userId) => readSettings("telegram", String(userId)),
            set: (userId, patch) => writeSettings("telegram", String(userId), patch),
        },
        scheduleDelete: (chatId, messageId, afterSeconds) =>
            scheduleDeletion(chatId, messageId, afterSeconds),
    };

    try {
        await handleTelegramUpdate(update, ports);
    } catch {
        // The reason is not logged: an exception here may carry the person's text.
        logEvent("error", "bots.telegram_failed", { update: update.update_id });
    }

    after(async () => {
        await sweepDeletions((chatId, messageId) => api.deleteMessage(chatId, messageId)).catch(
            () => {
                logEvent("warn", "bots.sweep_failed", { via: "webhook" });
            },
        );
    });

    return new Response(null, { status: 200 });
}

/**
 * Whether this is the first time an update id has been seen.
 *
 * A limit-of-one counter under the id: the first spend is allowed and every
 * later one is not. When the counter cannot run, the update is **dropped** —
 * the limiter is also down, so nothing could run it anyway, and a retry would
 * only repeat the failure.
 */
async function isFirstDelivery(updateId: number): Promise<boolean> {
    if (!isBotQuotaConfigured()) {
        return false;
    }

    const outcome = await spendRateCounters<"update" | "copy">({
        salt: process.env.MCP_IP_SALT ?? "",
        namespace: BOT_UPDATE_NAMESPACE,
        counters: [
            { bucket: "update", value: String(updateId), limit: 1 },
            { bucket: "copy", value: String(updateId), limit: 1 },
        ],
        fallback: { bucket: "update", limit: 1 },
        windowMs: BOT_UPDATE_WINDOW_MS,
    });

    return outcome !== null && outcome.verdict.allowed;
}
