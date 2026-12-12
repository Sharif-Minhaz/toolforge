import "server-only";

/**
 * The bots' secrets, read on every call rather than at load so a deployment that
 * sets one does not need a restart to mean it. A bot with a missing variable is
 * **closed**, not open: its route answers 503 and does nothing.
 */

export type TelegramConfig = {
    readonly token: string;
    readonly webhookSecret: string;
    readonly username: string;
};

export function telegramConfig(): TelegramConfig | null {
    const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
    const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
    const username = (process.env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@/, "");

    return token.length > 0 && webhookSecret.length > 0 && username.length > 0
        ? { token, webhookSecret, username }
        : null;
}

export type DiscordConfig = {
    readonly publicKey: string;
};

/**
 * Only the public key: replying to an interaction is authorised by the
 * interaction's own token, so the running endpoint holds no bot secret at all.
 * `DISCORD_APP_ID` and `DISCORD_BOT_TOKEN` are for `scripts/register-discord.ts`,
 * which is run by hand.
 */
export function discordConfig(): DiscordConfig | null {
    const publicKey = (process.env.DISCORD_PUBLIC_KEY ?? "").trim();

    return publicKey.length > 0 ? { publicKey } : null;
}

export function cronSecret(): string {
    return (process.env.CRON_SECRET ?? "").trim();
}
