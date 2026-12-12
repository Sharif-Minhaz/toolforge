import "server-only";

import { logEvent } from "@/modules/observability/domain/logger";
import { timingSafeEqual } from "@/modules/tools/domain/timing-safe";

import { cronSecret, telegramConfig } from "./config";
import { sweepDeletions } from "./storage";
import { createTelegramApi } from "./telegram-api";

/**
 * The cron backstop for Telegram's scheduled deletions.
 *
 * The webhook sweeps whenever a message arrives; this catches the quiet hours.
 * Vercel Cron sends `Authorization: Bearer $CRON_SECRET`, and with no secret
 * configured the route is closed — a public URL that deletes messages on
 * request, however harmless today, is not one to leave open by default.
 */
export async function handleSweep(request: Request): Promise<Response> {
    const secret = cronSecret();
    const header = request.headers.get("authorization") ?? "";
    const presented = /^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? "";

    if (secret.length === 0 || !timingSafeEqual(presented, secret)) {
        return new Response(null, { status: 401 });
    }

    const config = telegramConfig();

    if (config === null) {
        return new Response(null, { status: 503 });
    }

    const api = createTelegramApi(config.token);

    try {
        const result = await sweepDeletions((chatId, messageId) =>
            api.deleteMessage(chatId, messageId),
        );

        logEvent("warn", "bots.sweep", { via: "cron", ...result });

        return Response.json(result, { headers: { "cache-control": "no-store" } });
    } catch {
        logEvent("error", "bots.sweep_failed", { via: "cron" });

        return new Response(null, { status: 500 });
    }
}
