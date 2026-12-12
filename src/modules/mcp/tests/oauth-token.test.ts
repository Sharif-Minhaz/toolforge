import { beforeAll, describe, expect, test } from "bun:test";

import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";

import {
    buildChallenge,
    MCP_OAUTH_REFUSALS,
    verifyOAuthToken,
} from "@/modules/mcp/domain/oauth-token";

/**
 * The account endpoint's gate, against real signatures.
 *
 * Every token below is signed by a key pair generated here and verified through
 * the same `jwtVerify` the endpoint uses, so these tests exercise the actual
 * cryptographic refusal rather than a stub that agrees with our own reading.
 * The key is passed in, which is the seam that makes that possible without a
 * network: the repository hands over the project's remote key set, and this
 * file hands over its own.
 */

const ISSUER = "https://example.supabase.co/auth/v1";
const NOW = new Date("2026-06-01T12:00:00Z");
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

let signingKey: CryptoKey;
let verifyingKey: CryptoKey;
let strangerKey: CryptoKey;
let strangerJwk: JWK;

beforeAll(async () => {
    const pair = await generateKeyPair("ES256");
    const stranger = await generateKeyPair("ES256");

    signingKey = pair.privateKey;
    verifyingKey = pair.publicKey;
    strangerKey = stranger.privateKey;
    strangerJwk = await exportJWK(stranger.publicKey);
});

type Claims = {
    sub?: string;
    client_id?: string;
    iss?: string;
    exp?: number;
};

async function sign(claims: Claims, key: CryptoKey = signingKey, alg = "ES256"): Promise<string> {
    const { sub, client_id, iss, exp } = claims;
    const jwt = new SignJWT({ ...(client_id === undefined ? {} : { client_id }) })
        .setProtectedHeader({ alg, kid: "test" })
        .setIssuer(iss ?? ISSUER)
        .setIssuedAt(NOW_SECONDS - 60)
        .setExpirationTime(exp ?? NOW_SECONDS + 3600);

    if (sub !== undefined) {
        jwt.setSubject(sub);
    }

    return jwt.sign(key);
}

const verify = (token: string) =>
    verifyOAuthToken(token, { issuer: ISSUER, key: verifyingKey, now: NOW });

describe("verifyOAuthToken", () => {
    test("accepts a token issued to an OAuth client and names the account", async () => {
        const result = await verify(await sign({ sub: "user-1", client_id: "client-9" }));

        expect(result).toEqual({
            ok: true,
            caller: { kind: "account", userId: "user-1" },
            clientId: "client-9",
        });
    });

    // The check that matters most. A session token from the site's own sign-in
    // — or from anyone who signed up by email — is correctly signed and has a
    // `sub`, and must still not unlock the endpoint.
    test("refuses a correctly signed session token that carries no client_id", async () => {
        const result = await verify(await sign({ sub: "user-1" }));

        expect(result).toEqual({ ok: false, reason: "oauth_invalid" });
    });

    test("refuses a token with no subject", async () => {
        expect(await verify(await sign({ client_id: "client-9" }))).toEqual({
            ok: false,
            reason: "oauth_invalid",
        });
    });

    test("refuses a token signed by somebody else's key", async () => {
        const forged = await sign({ sub: "user-1", client_id: "c" }, strangerKey);

        expect(await verify(forged)).toEqual({ ok: false, reason: "oauth_invalid" });
    });

    test("refuses a token from another project's issuer", async () => {
        const foreign = await sign({
            sub: "user-1",
            client_id: "c",
            iss: "https://other.supabase.co/auth/v1",
        });

        expect(await verify(foreign)).toEqual({ ok: false, reason: "oauth_invalid" });
    });

    test("names an expired token as expired, so the client refreshes", async () => {
        const stale = await sign({
            sub: "user-1",
            client_id: "c",
            exp: NOW_SECONDS - 3600,
        });

        expect(await verify(stale)).toEqual({ ok: false, reason: "oauth_expired" });
    });

    test("tolerates a few seconds of clock disagreement", async () => {
        const justExpired = await sign({ sub: "u", client_id: "c", exp: NOW_SECONDS - 2 });

        expect((await verify(justExpired)).ok).toBe(true);
    });

    test("refuses garbage rather than throwing", async () => {
        for (const junk of ["", "abc", "a.b.c", "Bearer x"]) {
            expect(await verify(junk)).toEqual({ ok: false, reason: "oauth_invalid" });
        }
    });

    // Algorithm confusion: the project's public key is, by definition, public.
    // A caller who signs an HS256 token with it as the "secret" must be
    // refused by the algorithm allowlist, not by luck.
    test("refuses a symmetric token, whatever its key", async () => {
        const secret = new TextEncoder().encode(JSON.stringify(strangerJwk));
        const confused = await new SignJWT({ client_id: "c" })
            .setProtectedHeader({ alg: "HS256", kid: "test" })
            .setIssuer(ISSUER)
            .setSubject("user-1")
            .setExpirationTime(NOW_SECONDS + 3600)
            .sign(secret);

        expect(await verify(confused)).toEqual({ ok: false, reason: "oauth_invalid" });
    });

    test("reports a key set that cannot be fetched as unavailable, not invalid", async () => {
        const token = await sign({ sub: "user-1", client_id: "c" });
        const failing = async (): Promise<never> => {
            throw new Error("fetch failed");
        };

        expect(await verifyOAuthToken(token, { issuer: ISSUER, key: failing, now: NOW })).toEqual({
            ok: false,
            reason: "oauth_unavailable",
        });
    });
});

describe("buildChallenge", () => {
    const metadata = "https://example.com/.well-known/oauth-protected-resource/api/mcp/account";

    test("points a client with no token at the resource metadata", () => {
        expect(buildChallenge("oauth_required", metadata)).toBe(
            `Bearer resource_metadata="${metadata}"`,
        );
    });

    test("tells a client its token was refused with invalid_token, and still points the way", () => {
        for (const reason of ["oauth_invalid", "oauth_expired"] as const) {
            const header = buildChallenge(reason, metadata);

            expect(header).toContain('error="invalid_token"');
            expect(header).toContain(`resource_metadata="${metadata}"`);
        }
    });

    test("says expired in words only for an expired token", () => {
        expect(buildChallenge("oauth_expired", metadata)).toContain("expired");
        expect(buildChallenge("oauth_invalid", metadata)).not.toContain("expired");
    });
});

describe("the refusal names", () => {
    test("are four distinct states (rule 28)", () => {
        expect(new Set(MCP_OAUTH_REFUSALS).size).toBe(4);
    });
});
