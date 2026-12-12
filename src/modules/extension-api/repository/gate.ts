import "server-only";

import { looksLikeGithubToken } from "@/modules/mcp/domain/github-token";
import { authenticateGithub } from "@/modules/mcp/repository/github-identity";
import { logEvent } from "@/modules/observability/domain/logger";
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
        return { ok: true, githubId: auth.caller.githubId, address };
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
