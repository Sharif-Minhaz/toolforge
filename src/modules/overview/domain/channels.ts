/**
 * Where else ToolForge runs, as public addresses.
 *
 * Constants rather than environment variables: every one is a published listing
 * anybody can read, and the overview prerenders, so there is nothing to look up
 * per request. Open VSX is left out until its namespace is verified and the
 * listing actually answers.
 */

export const MICROSOFT_STORE_URL = "https://apps.microsoft.com/detail/9N5FWNC4B0CS";

export const VSCODE_MARKETPLACE_URL =
    "https://marketplace.visualstudio.com/items?itemName=toolforge.toolforge-vscode";

export const TELEGRAM_BOT_URL = "https://t.me/toolforge_dev_bot";

export const DISCORD_INSTALL_URL =
    "https://discord.com/oauth2/authorize?client_id=1581272954895863831";
