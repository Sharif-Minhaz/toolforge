import { after } from "next/server";

import { handleTelegramWebhook } from "@/modules/bots/repository/telegram";

/**
 * Telegram's webhook. A Route Handler because the caller is Telegram, not our
 * UI (CLAUDE.md rule 22). See `bots/repository/telegram.ts` for the order of
 * the gates.
 */
export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
    return handleTelegramWebhook(request, after);
}
