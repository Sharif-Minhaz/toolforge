import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";

import type { CallerIdentity } from "./caller";

/**
 * Whether a bearer token is a credential the authorization server issued to an
 * OAuth client, and to whom.
 *
 * The signature check is `jose`'s, and the key it checks against is a
 * parameter, so the repository passes the project's remote key set and a test
 * passes a key pair it generated. Nothing here opens a connection, which is what
 * lets every refusal below be exercised without a network.
 *
 * **Why not `supabase.auth.getClaims()`, which was the first plan.** It
 * verifies locally when it can and otherwise quietly asks the auth server to
 * vouch for the token with `getUser()` — for a symmetric algorithm, for a token
 * with no `kid`, and for a `kid` it does not know. Each of those is a way for an
 * unauthenticated caller to make this endpoint call Supabase on their behalf,
 * and for a legacy HS256 token to be accepted at all. This function accepts the
 * two asymmetric algorithms Supabase signs with and nothing else, so a token
 * naming any other is refused rather than negotiated with, and it never makes a
 * second request to find out.
 *
 * **What makes a token ours.**
 *
 * - The signature verifies against the project's published keys.
 * - `iss` is this project's auth server, so a token minted for a different
 *   project by the same software is refused.
 * - It carries `sub` — a person — and `exp`.
 * - **It carries `client_id`.** The authorization server adds that claim to a
 *   token it issues to an OAuth client and not to an ordinary session token, so
 *   this is what keeps a session minted by the site's own sign-in (or by anyone
 *   who enabled email sign-up on the project) from unlocking this endpoint. It
 *   is the one check here that is about authorization rather than about
 *   authenticity, and the one most worth never weakening.
 *
 * There is no `aud` check because the server does not set one by default.
 */

export const OAUTH_ALGORITHMS = ["ES256", "RS256"] as const;

/** Seconds of clock disagreement tolerated on `exp`. */
export const OAUTH_CLOCK_TOLERANCE_SECONDS = 5;

export const MCP_OAUTH_REFUSALS = [
    "oauth_required",
    "oauth_invalid",
    "oauth_expired",
    "oauth_unavailable",
] as const;

export type McpOAuthRefusal = (typeof MCP_OAUTH_REFUSALS)[number];

export type OAuthVerification =
    | {
          readonly ok: true;
          readonly caller: Extract<CallerIdentity, { kind: "account" }>;
          readonly clientId: string;
      }
    | { readonly ok: false; readonly reason: Exclude<McpOAuthRefusal, "oauth_required"> };

export type OAuthVerifyOptions = {
    /** `https://<project>.supabase.co/auth/v1`. */
    readonly issuer: string;
    /** A key, or a resolver that picks one by `kid`. */
    readonly key: CryptoKey | JWTVerifyGetKey;
    readonly now?: Date;
};

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.length > 0;
}

export async function verifyOAuthToken(
    token: string,
    options: OAuthVerifyOptions,
): Promise<OAuthVerification> {
    try {
        const verifyOptions = {
            issuer: options.issuer,
            algorithms: [...OAUTH_ALGORITHMS],
            requiredClaims: ["sub", "exp", "iss"],
            clockTolerance: OAUTH_CLOCK_TOLERANCE_SECONDS,
            ...(options.now === undefined ? {} : { currentDate: options.now }),
        };

        // `jwtVerify` is overloaded on the shape of its key argument, so the two
        // shapes are called separately rather than through one union.
        const { payload } =
            typeof options.key === "function"
                ? await jwtVerify(token, options.key, verifyOptions)
                : await jwtVerify(token, options.key, verifyOptions);

        if (!isNonEmptyString(payload.sub) || !isNonEmptyString(payload.client_id)) {
            return { ok: false, reason: "oauth_invalid" };
        }

        return {
            ok: true,
            caller: { kind: "account", userId: payload.sub },
            clientId: payload.client_id,
        };
    } catch (caught) {
        return { ok: false, reason: classifyFailure(caught) };
    }
}

/**
 * Which refusal a failed verification is.
 *
 * Three states, not one (rule 28), because the caller does something different
 * in each: an *expired* token is the client's cue to refresh, an *invalid* one
 * is its cue to start the sign-in over, and an *unavailable* key set is nobody's
 * fault and is worth retrying later. Collapsing them would make a healthy
 * client re-authenticate every hour.
 *
 * Anything this does not recognise fails **closed as unavailable**, not as
 * invalid: an exception that is neither a validation failure nor a key lookup
 * failure is a defect on our side, and telling the client its token is bad would
 * send it round the sign-in loop forever.
 */
function classifyFailure(caught: unknown): Exclude<McpOAuthRefusal, "oauth_required"> {
    if (caught instanceof errors.JWTExpired) {
        return "oauth_expired";
    }

    if (caught instanceof errors.JWKSTimeout) {
        return "oauth_unavailable";
    }

    if (
        caught instanceof errors.JWTInvalid ||
        caught instanceof errors.JWTClaimValidationFailed ||
        caught instanceof errors.JWSInvalid ||
        caught instanceof errors.JWSSignatureVerificationFailed ||
        caught instanceof errors.JOSEAlgNotAllowed ||
        caught instanceof errors.JWKSNoMatchingKey ||
        caught instanceof errors.JOSENotSupported
    ) {
        return "oauth_invalid";
    }

    return "oauth_unavailable";
}

/**
 * The `WWW-Authenticate` challenge a client reads to learn it must sign in.
 *
 * `resource_metadata` is RFC 9728's pointer to where the client finds the
 * authorization server, and it is the whole of discovery for a client that
 * knows nothing about us: without it the 401 is a dead end. `error` is added
 * for a token that was presented and refused, because RFC 6750 says
 * `invalid_token` is what tells a client to refresh or re-authorise rather than
 * to give up. A token the server could not check — `oauth_unavailable` — is a
 * 503, not a 401, and carries no challenge: re-authorising would not help.
 */
export function buildChallenge(
    reason: Exclude<McpOAuthRefusal, "oauth_unavailable">,
    resourceMetadataUrl: string,
): string {
    const parts = ["Bearer"];
    const attributes: string[] = [];

    if (reason !== "oauth_required") {
        attributes.push(
            'error="invalid_token"',
            `error_description="${reason === "oauth_expired" ? "The access token expired" : "The access token is not valid for this resource"}"`,
        );
    }

    attributes.push(`resource_metadata="${resourceMetadataUrl}"`);

    return `${parts.join(" ")} ${attributes.join(", ")}`;
}
