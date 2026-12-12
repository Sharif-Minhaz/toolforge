import { handleSweep } from "@/modules/bots/repository/sweep";

/** Vercel Cron's daily backstop for the Telegram bot's scheduled deletions. */
export async function GET(request: Request): Promise<Response> {
    return handleSweep(request);
}
