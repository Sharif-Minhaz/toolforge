import * as vscode from "vscode";

/**
 * Host-side strings: prompts, quick-pick labels, notifications.
 *
 * The English text *is* the key, which is how `vscode.l10n` works: with no bundle
 * for the editor's language the call returns its first argument unchanged, so a
 * missing translation is English, never a blank or a key name. Bangla is in
 * `l10n/bundle.l10n.bn.json` (declared by `"l10n"` in the manifest), and a test
 * fails when a string here has no entry there.
 *
 * What is *not* routed through here: the Workbench page (its own `strings.ts`,
 * both languages), the manifest (`package.nls*.json`), and what the tools say —
 * a result and a refusal keep the domain's English, for the reason
 * `mcp/domain/result.ts` gives.
 */
export function t(message: string, ...args: readonly (string | number)[]): string {
    return vscode.l10n.t(message, ...args);
}
