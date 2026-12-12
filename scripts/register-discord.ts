/**
 * Publishes the slash and message commands to Discord.
 *
 * Run by hand, once per deployment and again whenever the tool list changes:
 *
 *   bun scripts/register-discord.ts
 *
 * Never run automatically — it replaces every global command the application
 * has. Reads `DISCORD_APP_ID` and `DISCORD_BOT_TOKEN`. The interactions URL
 * itself (`/api/bots/discord`) is set in the Developer Portal, which sends a
 * signed `PING` and a deliberately bad one before it will accept the address.
 */

import { buildDiscordCommands, DISCORD_LIMITS } from "../src/modules/bots/domain/discord";

const appId = (process.env.DISCORD_APP_ID ?? "").trim();
const token = (process.env.DISCORD_BOT_TOKEN ?? "").trim();

function fail(message: string): never {
    process.stderr.write(`${message}\n`);
    process.exit(1);
}

if (appId === "" || token === "") {
    fail("Set DISCORD_APP_ID and DISCORD_BOT_TOKEN first.");
}

const commands = buildDiscordCommands();

if (commands.length > DISCORD_LIMITS.commands) {
    fail(`${commands.length} commands is over Discord's limit of ${DISCORD_LIMITS.commands}.`);
}

const response = await fetch(`https://discord.com/api/v10/applications/${appId}/commands`, {
    method: "PUT",
    headers: { authorization: `Bot ${token}`, "content-type": "application/json" },
    body: JSON.stringify(commands),
});

if (!response.ok) {
    fail(`Discord refused the commands: ${response.status} ${await response.text()}`);
}

process.stdout.write(`${commands.length} commands published.\n`);
