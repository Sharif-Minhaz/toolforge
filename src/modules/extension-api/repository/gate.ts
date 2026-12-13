import "server-only";

import { looksLikeGithubToken } from "@/modules/mcp/domain/github-token";
import { authenticateGithub } from "@/modules/mcp/repository/github-identity";
import { isMcpQuotaConfigured } from "@/modules/mcp/repository/rate-limit";
import { logEvent } from "@/modules/observability/domain/logger";
import { spendRateCounters } from "@/modules/tools/repository/rate-counter";
import { resolveRemoteIp } from "@/modules/tools/repository/turnstile";

/**
 * What every `/api/ext/*` route does first: say who is calling, and refuse everybody else.
 *
 * Authentication comes before anything is read or written, and is the same GitHub check the MCP
 * endpoint uses: a token this instance has not seen spends the calling address's budget before
 * GitHub is asked, and any failure to check is a refusal (rule 10). Nothing trusts a user id from
 * a body; the account is whoever GitHub says the token belongs to.
 *
 * No CORS header anywhere here, on purpose: the extension is not a browser page, and answering
 * other sites' scripts would make these a free hosting API for their visitors.
 */

/** A whole request is a document at most, plus a few small fields. */
export const MAX_BODY_BYTES = 1_500_000;

const BASE_HEADERS = {
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
} as const;

export function reply(body: unknown, status: number, extra?: Record<string, string>): Response {
    return Response.json(body, { status, headers: { ...BASE_HEADERS, ...extra } });
}

function bearerOf(request: Request): string | null {
    const header = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(header);

    return match === null ? null : match[1];
}

export type Authenticated =
    | { readonly ok: true; readonly githubId: number; readonly address: string }
    | { readonly ok: false; readonly response: Response };

export async function authenticate(request: Request): Promise<Authenticated> {
    const token = bearerOf(request);

    if (token === null || !looksLikeGithubToken(token)) {
        return {
            ok: false,
            response: reply({ ok: false, reason: "github_unverified" }, 401, {
                "www-authenticate": 'Bearer error="invalid_token"',
            }),
        };
    }

    const address = resolveRemoteIp(request.headers) ?? "unknown";
    const auth = await authenticateGithub(token, address);

    if (auth.ok) {
        return meter(auth.caller.githubId, address);
    }

    logEvent("warn", "extension_api.github_refused", { reason: auth.reason });

    switch (auth.reason) {
        case "github_unverified":
            return {
                ok: false,
                response: reply({ ok: false, reason: auth.reason }, 401, {
                    "www-authenticate": 'Bearer error="invalid_token"',
                }),
            };
        case "github_account_too_new":
            return { ok: false, response: reply({ ok: false, reason: auth.reason }, 403) };
        case "rate_limited":
            return {
                ok: false,
                response: reply({ ok: false, reason: auth.reason }, 429, { "retry-after": "60" }),
            };
        case "github_unreachable":
        case "unconfigured":
            return { ok: false, response: reply({ ok: false, reason: auth.reason }, 503) };
    }
}

/**
 * Every request, not only creations, spends from a per-minute allowance per account and per
 * address. A list or a re-point is free to the caller but is up to twenty lookups here, so a
 * verified account looping on one is otherwise an unmetered way to load the database. The
 * ceilings sit far above what a person in the editor ever sends. A meter that cannot run
 * refuses (rule 10).
 */
export const EXT_REQUESTS_PER_ACCOUNT_PER_MINUTE = 120;
export const EXT_REQUESTS_PER_ADDRESS_PER_MINUTE = 360;
const EXT_REQUEST_NAMESPACE = "ext:request";
const MINUTE_MS = 60 * 1_000;

async function meter(githubId: number, address: string): Promise<Authenticated> {
    const outcome = isMcpQuotaConfigured()
        ? await spendRateCounters<"account" | "address">({
              salt: process.env.MCP_IP_SALT ?? "",
              namespace: EXT_REQUEST_NAMESPACE,
              counters: [
                  {
                      bucket: "account",
                      value: `gh:${githubId}`,
                      limit: EXT_REQUESTS_PER_ACCOUNT_PER_MINUTE,
                  },
                  { bucket: "address", value: address, limit: EXT_REQUESTS_PER_ADDRESS_PER_MINUTE },
              ],
              fallback: { bucket: "account", limit: EXT_REQUESTS_PER_ACCOUNT_PER_MINUTE },
              windowMs: MINUTE_MS,
          })
        : null;

    if (outcome === null) {
        return {
            ok: false,
            response: reply({ ok: false, reason: "unconfigured" }, 503),
        };
    }

    if (!outcome.verdict.allowed) {
        return {
            ok: false,
            response: reply({ ok: false, reason: "rate_limited" }, 429, {
                "retry-after": String(outcome.verdict.retryAfterSeconds),
            }),
        };
    }

    return { ok: true, githubId, address };
}

/** The JSON body, or `undefined` for anything too big or not JSON. */
export async function readBody(request: Request): Promise<unknown> {
    const declared = Number(request.headers.get("content-length") ?? "0");

    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
        return undefined;
    }

    const text = await request.text();

    if (text.length > MAX_BODY_BYTES) {
        return undefined;
    }

    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}
