/**
 * Points Telegram at this deployment and publishes the command menu.
 *
 * Run by hand, once per deployment and again whenever the tool list changes:
 *
 *   bun scripts/register-telegram.ts
 *
 * Never run automatically — it changes where a live bot sends its traffic.
 * Reads `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` and `NEXT_PUBLIC_SITE_URL`
 * (the address Telegram will call) from the environment.
 */

import {
    TELEGRAM_ALLOWED_UPDATES,
    TELEGRAM_MAX_COMMANDS,
    telegramCommandList,
} from "../src/modules/bots/domain/telegram-commands";

const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
const secret = (process.env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");

function fail(message: string): never {
    process.stderr.write(`${message}\n`);
    process.exit(1);
}

if (token === "" || secret === "" || site === "") {
    fail("Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and NEXT_PUBLIC_SITE_URL first.");
}

if (!site.startsWith("https://")) {
    fail("Telegram only calls https:// addresses. Set NEXT_PUBLIC_SITE_URL to the deployed one.");
}

const commands = telegramCommandList();

if (commands.length > TELEGRAM_MAX_COMMANDS) {
    fail(`${commands.length} commands is over Telegram's limit of ${TELEGRAM_MAX_COMMANDS}.`);
}

async function call(method: string, body: unknown): Promise<void> {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
    });
    const envelope = (await response.json()) as { ok: boolean; description?: string };

    if (!envelope.ok) {
        fail(`${method} failed: ${envelope.description ?? response.status}`);
    }

    process.stdout.write(`${method}: ok\n`);
}

await call("setWebhook", {
    url: `${site}/api/bots/telegram`,
    secret_token: secret,
    allowed_updates: TELEGRAM_ALLOWED_UPDATES,
    max_connections: 20,
});
await call("setMyCommands", { commands });
process.stdout.write(`${commands.length} commands published to ${site}/api/bots/telegram\n`);
