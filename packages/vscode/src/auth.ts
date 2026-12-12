import * as vscode from "vscode";

import { t } from "./l10n";

import { looksLikeGithubToken } from "@/modules/mcp/domain/github-token";

import type { SignIn, SignInResult } from "./core/remote";

const SECRET_KEY = "toolforge.githubToken";

/**
 * Who the network tools think you are: the editor's own GitHub sign-in.
 *
 * The first network call asks; nothing else does, and nothing is requested at
 * start-up. Dismissing the prompt leaves that one tool refused and touches no
 * other. The token is the editor's session token, handed to ToolForge's server
 * on each call and checked there against GitHub; it is never written to a
 * setting.
 *
 * **Where the editor has no GitHub provider** (some VS Code forks), the reader
 * can paste a fine-grained personal access token with no permissions at all —
 * it proves who they are and grants nothing. It is kept in the editor's secret
 * storage, never in settings, and is forgotten if the server refuses it.
 */
export class GithubSignIn implements SignIn {
    constructor(private readonly secrets: vscode.SecretStorage) {}

    async token(): Promise<SignInResult> {
        const stored = await this.secrets.get(SECRET_KEY);

        if (stored !== undefined && looksLikeGithubToken(stored)) {
            return { ok: true, token: stored };
        }

        let session: vscode.AuthenticationSession | undefined;

        try {
            session = await vscode.authentication.getSession("github", ["read:user"], {
                createIfNone: true,
            });
        } catch (caught) {
            // The two ways this throws are different: the reader declining the prompt, and an
            // editor with no GitHub provider at all. Only the second is answered by a token.
            const message = caught instanceof Error ? caught.message : "";

            return /provider/i.test(message)
                ? this.askForToken()
                : { ok: false, reason: "cancelled" };
        }

        return session === undefined
            ? { ok: false, reason: "cancelled" }
            : { ok: true, token: session.accessToken };
    }

    private async askForToken(): Promise<SignInResult> {
        const typed = await vscode.window.showInputBox({
            title: t("Sign in to ToolForge with a GitHub token"),
            prompt: t(
                "This editor has no GitHub sign-in. Paste a fine-grained personal access token with no permissions; it only proves who you are.",
            ),
            password: true,
            ignoreFocusOut: true,
            validateInput: (value) =>
                looksLikeGithubToken(value.trim())
                    ? undefined
                    : t("That does not look like a GitHub token."),
        });

        if (typed === undefined) {
            return { ok: false, reason: "cancelled" };
        }

        const token = typed.trim();

        await this.secrets.store(SECRET_KEY, token);

        return { ok: true, token };
    }

    /**
     * Whether a sign-in is already there, without asking for one: a stored token, or a GitHub session
     * the editor already holds. Never prompts and never touches the network; it only decides which
     * word the tree and the page show beside a tool that needs a sign-in.
     */
    async isSignedIn(): Promise<boolean> {
        const stored = await this.secrets.get(SECRET_KEY);

        if (stored !== undefined && looksLikeGithubToken(stored)) {
            return true;
        }

        try {
            return (
                (await vscode.authentication.getSession("github", ["read:user"], {
                    silent: true,
                })) !== undefined
            );
        } catch {
            return false;
        }
    }

    async forget(): Promise<void> {
        await this.secrets.delete(SECRET_KEY);
    }
}
