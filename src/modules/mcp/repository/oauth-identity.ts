import "server-only";

import { createRemoteJWKSet, type JWTVerifyGetKey } from "jose";

import { verifyOAuthToken, type OAuthVerification } from "../domain/oauth-token";

/**
 * The project's authorization server, as this site sees it: where its keys are
 * published, and the issuer its tokens name.
 *
 * Derived from `NEXT_PUBLIC_SUPABASE_URL`, the variable the site already has, so
 * Phase M adds no configuration. The issuer is Supabase's documented
 * `<project>/auth/v1`; the keys are at the standard `jwks.json` beside it.
 */
export function oauthIssuer(): string | null {
    const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");

    return base.length === 0 ? null : `${base}/auth/v1`;
}

/**
 * One key set per issuer, kept for the life of the instance.
 *
 * `createRemoteJWKSet` caches the document for ten minutes and, on a `kid` it
 * has not seen, refetches at most once per thirty seconds. That cooldown is the
 * property this module leans on: an unauthenticated caller who sends tokens
 * naming made-up keys cannot make this endpoint fetch the key set on every
 * request, which is the amplification `getClaims()` would allow.
 */
let held: { readonly issuer: string; readonly keys: JWTVerifyGetKey } | null = null;

function keysFor(issuer: string): JWTVerifyGetKey {
    if (held?.issuer !== issuer) {
        held = {
            issuer,
            keys: createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)),
        };
    }

    return held.keys;
}

/**
 * Verifies the bearer token on `/api/mcp/account`.
 *
 * **Fails closed.** With no project URL configured, or a key set that cannot be
 * fetched, the answer is `oauth_unavailable` — a refusal — and never an
 * anonymous pass. The endpoint exists to demand sign-in; a failure to check one
 * must not turn into the absence of the demand.
 */
export async function verifyAccountToken(token: string): Promise<OAuthVerification> {
    const issuer = oauthIssuer();

    if (issuer === null) {
        return { ok: false, reason: "oauth_unavailable" };
    }

    return verifyOAuthToken(token, { issuer, key: keysFor(issuer) });
}
