import "server-only";

import { createClient } from "@/lib/supabase/server";
import { describeError, logEvent } from "@/modules/observability/domain/logger";

import { isSafeRedirectUrl } from "../domain/consent";

/**
 * The consent step of the OAuth flow, as the auth server exposes it to a
 * signed-in person.
 *
 * Three outcomes for a lookup, and the third is deliberately one name for
 * several causes. An id that is unknown, expired, already used or for another
 * person's session all come back from the server as the same failure, and
 * telling a stranger which one it was would only help someone probing ids.
 */

export type PendingAuthorization = {
    readonly authorizationId: string;
    readonly clientName: string;
    readonly redirectUri: string;
    readonly scope: string;
    readonly email: string;
};

export type AuthorizationLookup =
    | { readonly kind: "pending"; readonly details: PendingAuthorization }
    | { readonly kind: "redirect"; readonly url: string }
    | { readonly kind: "unavailable" };

export async function lookupAuthorization(authorizationId: string): Promise<AuthorizationLookup> {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);

    if (error !== null || data === null) {
        return { kind: "unavailable" };
    }

    // A person who already approved this app is sent straight back to it, with
    // no card to click through.
    if (!("authorization_id" in data)) {
        return isSafeRedirectUrl(data.redirect_url)
            ? { kind: "redirect", url: data.redirect_url }
            : { kind: "unavailable" };
    }

    return {
        kind: "pending",
        details: {
            authorizationId: data.authorization_id,
            clientName: data.client.name,
            redirectUri: data.redirect_uri,
            scope: data.scope,
            email: data.user.email,
        },
    };
}

export type Decision = "approve" | "deny";

/** Where to send the person once they have decided, or `null` if it failed. */
export async function decideAuthorization(
    authorizationId: string,
    decision: Decision,
): Promise<string | null> {
    const supabase = await createClient();

    // `skipBrowserRedirect`: this runs on the server, where there is no window
    // to navigate. The caller redirects with the URL returned here.
    const { data, error } =
        decision === "approve"
            ? await supabase.auth.oauth.approveAuthorization(authorizationId, {
                  skipBrowserRedirect: true,
              })
            : await supabase.auth.oauth.denyAuthorization(authorizationId, {
                  skipBrowserRedirect: true,
              });

    if (error !== null || data === null || !isSafeRedirectUrl(data.redirect_url)) {
        logEvent("warn", "account.decision_failed", {
            decision,
            detail: error === null ? "no_redirect" : describeError(error),
        });

        return null;
    }

    logEvent("warn", "account.consent_decided", { decision });

    return data.redirect_url;
}
