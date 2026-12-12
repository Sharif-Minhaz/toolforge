/**
 * Whether a bearer token is a GitHub credential, and whose.
 *
 * The VS Code extension signs the reader in with the editor's own GitHub
 * provider and sends that token. This module decides what it proves: GitHub is
 * asked who it belongs to (`GET /user` on a fixed host, so rule 11's
 * user-typed-host path does not apply), and the numeric account id that comes
 * back is the identity the limiter meters.
 *
 * The network call is a parameter, so every refusal below is exercised without
 * one, and the token is never stored — only a digest of it keys the short cache.
 *
 * **What it refuses, each as its own state (rule 28).** `github_unverified` is
 * GitHub saying the token is not valid: the extension signs in again.
 * `github_unreachable` is GitHub timing out, rate-limiting this server or
 * failing: retrying later is right and signing in again is not.
 * `github_account_too_new` is an account younger than the floor below, which
 * exists only to make minting throwaway accounts to farm quota cost something.
 *
 * **Fails closed** (rule 10): a verification that cannot run is a refusal, never
 * a pass as an anonymous caller.
 */

export const GITHUB_API_USER_URL = "https://api.github.com/user";

export const GITHUB_REFUSALS = [
    "github_unverified",
    "github_unreachable",
    "github_account_too_new",
] as const;

export type GithubRefusal = (typeof GITHUB_REFUSALS)[number];

/** How young an account may be and still be served. Three days: long enough to make farming a wait, short enough not to turn away a new developer. */
export const GITHUB_MIN_ACCOUNT_AGE_DAYS = 3;

/** How long a good answer is reused, so a burst of calls is one GitHub request. */
export const GITHUB_CACHE_TTL_MS = 5 * 60 * 1000;

/** How long a refusal is reused, so a bad token cannot make this server call GitHub on every request. */
export const GITHUB_REFUSAL_TTL_MS = 60 * 1000;

/** Distinct tokens kept; past this the oldest is dropped. */
export const GITHUB_CACHE_MAX_ENTRIES = 2000;

/** GitHub's own limit on the call is long; ours is short, so a stalled GitHub cannot hold a request. */
export const GITHUB_TIMEOUT_MS = 5000;

/**
 * The shapes GitHub issues: OAuth (`gho_`), user-to-server (`ghu_`), classic
 * personal (`ghp_`), server-to-server (`ghs_`), refresh (`ghr_`) and fine-grained
 * personal (`github_pat_`). A bearer that is none of these is not sent to GitHub
 * at all, so junk costs nothing outbound.
 */
const GITHUB_TOKEN_SHAPE = /^(?:gh[opusr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})$/;

export function looksLikeGithubToken(token: string): boolean {
    return GITHUB_TOKEN_SHAPE.test(token);
}

export type GithubVerification =
    | { readonly ok: true; readonly githubId: number }
    | { readonly ok: false; readonly reason: GithubRefusal };

/** What GitHub's `/user` answer is read for: the id, and when the account was made. */
export function readGithubUser(
    body: unknown,
    now: Date,
    minAgeDays = GITHUB_MIN_ACCOUNT_AGE_DAYS,
): GithubVerification {
    if (typeof body !== "object" || body === null) {
        return { ok: false, reason: "github_unverified" };
    }

    const { id, created_at: createdAt } = body as { id?: unknown; created_at?: unknown };

    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
        return { ok: false, reason: "github_unverified" };
    }

    const created = typeof createdAt === "string" ? Date.parse(createdAt) : Number.NaN;

    // An account with no readable creation date cannot be shown to be old enough.
    if (!Number.isFinite(created)) {
        return { ok: false, reason: "github_unverified" };
    }

    return now.getTime() - created < minAgeDays * 24 * 60 * 60 * 1000
        ? { ok: false, reason: "github_account_too_new" }
        : { ok: true, githubId: id };
}

type Entry = { readonly result: GithubVerification; readonly until: number };

/** A small in-memory cache keyed by a digest of the token, never the token. */
export class GithubVerificationCache {
    private readonly entries = new Map<string, Entry>();

    get(key: string, nowMs: number): GithubVerification | null {
        const entry = this.entries.get(key);

        if (entry === undefined) {
            return null;
        }

        if (entry.until <= nowMs) {
            this.entries.delete(key);

            return null;
        }

        return entry.result;
    }

    set(key: string, result: GithubVerification, nowMs: number): void {
        // Unreachable is never cached: it says nothing about the token.
        if (!result.ok && result.reason === "github_unreachable") {
            return;
        }

        const ttl = result.ok ? GITHUB_CACHE_TTL_MS : GITHUB_REFUSAL_TTL_MS;

        this.entries.delete(key);
        this.entries.set(key, { result, until: nowMs + ttl });

        if (this.entries.size > GITHUB_CACHE_MAX_ENTRIES) {
            const oldest = this.entries.keys().next();

            if (oldest.done !== true) {
                this.entries.delete(oldest.value);
            }
        }
    }

    get size(): number {
        return this.entries.size;
    }
}

export type GithubVerifyDeps = {
    readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
    readonly now: () => Date;
    readonly cache: GithubVerificationCache;
    readonly digest: (token: string) => Promise<string>;
};

export async function sha256Hex(text: string): Promise<string> {
    const bytes = new TextEncoder().encode(text);
    const hash = await crypto.subtle.digest("SHA-256", bytes);

    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Asks GitHub whose token this is. Anything that is not a clear answer —
 * a timeout, a network error, a 5xx, GitHub's own rate limit — is
 * `github_unreachable`; a 401 is `github_unverified`.
 */
export async function verifyGithubToken(
    token: string,
    deps: GithubVerifyDeps,
): Promise<GithubVerification> {
    const now = deps.now();
    const key = await deps.digest(token);
    const cached = deps.cache.get(key, now.getTime());

    if (cached !== null) {
        return cached;
    }

    let result: GithubVerification;

    try {
        const response = await deps.fetch(GITHUB_API_USER_URL, {
            headers: {
                authorization: `Bearer ${token}`,
                accept: "application/vnd.github+json",
                "x-github-api-version": "2022-11-28",
                "user-agent": "toolforge-extension-gate",
            },
            signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
            cache: "no-store",
        });

        if (response.status === 401) {
            result = { ok: false, reason: "github_unverified" };
        } else if (!response.ok) {
            // 403 is GitHub throttling this server, 5xx is GitHub failing: neither says
            // anything about the token, so neither may be taken for a bad one.
            result = { ok: false, reason: "github_unreachable" };
        } else {
            result = readGithubUser(await response.json(), now);
        }
    } catch {
        result = { ok: false, reason: "github_unreachable" };
    }

    deps.cache.set(key, result, now.getTime());

    return result;
}
