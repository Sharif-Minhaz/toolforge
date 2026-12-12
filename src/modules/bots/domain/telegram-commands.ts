import { BOT_OPERATIONS } from "./catalogue";

/**
 * The command menu Telegram shows when a person types `/`, and the webhook
 * settings that go with it.
 *
 * Generated from the registry so the menu cannot describe a smaller or older
 * ToolForge than the one that answers (CLAUDE.md rule 20a). Telegram allows at
 * most 100 commands and a description of 3–256 characters; a test holds both,
 * because the failure otherwise is `setMyCommands` refusing the whole list on
 * the day somebody adds the hundred-and-first tool.
 */

export const TELEGRAM_MAX_COMMANDS = 100;

export type TelegramCommandEntry = { readonly command: string; readonly description: string };

const FIXED: readonly TelegramCommandEntry[] = [
    { command: "tools", description: "Browse every tool by category" },
    { command: "help", description: "How to use this bot" },
    { command: "settings", description: "Language, and how long secrets stay" },
];

export function telegramCommandList(): readonly TelegramCommandEntry[] {
    return [
        ...FIXED,
        ...BOT_OPERATIONS.map((operation) => ({
            command: operation.command,
            description: operation.tool.title.slice(0, 256),
        })),
    ];
}

/** The update kinds the bot reads; everything else is never delivered. */
export const TELEGRAM_ALLOWED_UPDATES = ["message", "callback_query", "inline_query"] as const;
