import { after } from "next/server";

import { handleDiscordWebhook } from "@/modules/bots/repository/discord";

/**
 * Discord's interactions endpoint. A Route Handler because the caller is
 * Discord, not our UI (CLAUDE.md rule 22).
 *
 * `after()` runs inside this budget, so it has to cover the slowest network tool
 * (the subdomain lookup), not just the three seconds Discord waits for an
 * answer. The function's plan caps it, so check the cap before raising this.
 */
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
    return handleDiscordWebhook(request, after);
}
