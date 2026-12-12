import "server-only";

import { createClient } from "@/lib/supabase/server";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { absoluteUrl } from "@/modules/seo/domain/site";

/**
 * The signed-in session, as the site's first cookie-bearing state.
 *
 * Every other page on this site is cookie-free and prerendered; the two pages
 * that read this are the exception, and are dynamic on purpose. The session
 * exists for one purpose — letting a person approve an app's access to the MCP
 * endpoint, and later revoke it — and nothing else on the site reads it.
 */

/** Where the OAuth round trip returns to. Must be in the Supabase redirect allow-list. */
export const AUTH_CALLBACK_PATH = "/api/auth/callback";

export type SignedInUser = {
    readonly id: string;
    /** For showing back to the person — never logged, never stored by us. */
    readonly email: string | null;
};

/**
 * Who is signed in, verified against the project's signing keys, or `null`.
 *
 * `getClaims` rather than `getUser`: the page is only deciding what to
 * *render*, and the actions that change anything are authorised by the auth
 * server itself using the session's own token, so a locally verified read is the
 * right cost here.
 */
export async function readSignedInUser(): Promise<SignedInUser | null> {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();

    if (error !== null || data === null) {
        return null;
    }

    const { sub, email } = data.claims;

    if (typeof sub !== "string" || sub.length === 0) {
        return null;
    }

    return { id: sub, email: typeof email === "string" && email.length > 0 ? email : null };
}

/**
 * The address to send somebody to so Google can sign them in, or `null`.
 *
 * `prompt=select_account` because the person is very likely signed in to more
 * than one Google account on this browser, and silently picking one would sign
 * them in as somebody they did not mean to be. The return trip lands on
 * `AUTH_CALLBACK_PATH`, which exchanges the code for a session.
 */
export async function createGoogleSignInUrl(next: string): Promise<string | null> {
    const supabase = await createClient();

    const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
            redirectTo: absoluteUrl(`${AUTH_CALLBACK_PATH}?next=${encodeURIComponent(next)}`),
            queryParams: { prompt: "select_account" },
            skipBrowserRedirect: true,
        },
    });

    if (error !== null || data.url.length === 0) {
        logEvent("error", "account.sign_in_url_failed", {
            detail: error === null ? "empty" : describeError(error),
        });

        return null;
    }

    return data.url;
}

/** Trades the one-time code from the return trip for a session cookie. */
export async function exchangeSignInCode(code: string): Promise<boolean> {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error !== null) {
        logEvent("warn", "account.code_exchange_failed", { detail: describeError(error) });

        return false;
    }

    return true;
}

export async function signOutCurrentSession(): Promise<void> {
    const supabase = await createClient();

    await supabase.auth.signOut();
}
