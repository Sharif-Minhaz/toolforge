import { z } from "zod";

import type { McpToolOutcome } from "@/modules/mcp/types";

/**
 * Calling ToolForge's server for a tool that needs it, and saying what went
 * wrong in the server's own words.
 *
 * Plain HTTP against the stateless MCP endpoint: one JSON-RPC `tools/call` per
 * request, no session. `fetch` is a parameter, so every state below — and there
 * are several, each its own (rule 28) — is tested without a network.
 *
 * - `no_connection` — nothing reached the server. The only one the reader fixes
 *   by getting online, and the only one that says so.
 * - `timeout` — the server did not answer in time; the call was dropped rather
 *   than left hanging.
 * - `github_unverified` — GitHub did not accept the sign-in; sign in again.
 * - `github_unreachable` — the server could not ask GitHub; wait and retry.
 * - `github_account_too_new` — the account is younger than the floor.
 * - `rate_limited` — the allowance is spent; retry after a minute.
 * - `server_error` / `bad_response` — the server failed, or said something this
 *   client cannot read.
 *
 * A refusal *by the tool* (a hostname that does not resolve, a blocked address)
 * is not any of these: it is a normal outcome with the domain's own reason.
 */

export const REMOTE_FAILURES = [
    "no_connection",
    "timeout",
    "github_unverified",
    "github_unreachable",
    "github_account_too_new",
    "rate_limited",
    "server_error",
    "bad_response",
] as const;

export type RemoteFailure = (typeof REMOTE_FAILURES)[number];

export type RemoteResult =
    | { readonly ok: true; readonly outcome: McpToolOutcome }
    | { readonly ok: false; readonly reason: RemoteFailure; readonly summary: string };

/** What each failure says to the reader. */
export const REMOTE_FAILURE_TEXT: Readonly<Record<RemoteFailure, string>> = {
    no_connection: "Could not reach ToolForge. Check your internet connection and try again.",
    timeout: "ToolForge did not answer in time. Try again.",
    github_unverified: "GitHub did not accept the sign-in. Sign in again.",
    github_unreachable:
        "ToolForge could not check your GitHub sign-in right now. Try again shortly.",
    github_account_too_new:
        "That GitHub account is too new to use the network tools yet. Try again in a few days.",
    rate_limited: "Too many requests. Wait a minute and try again.",
    server_error: "ToolForge had a problem handling that. Try again.",
    bad_response: "ToolForge sent an answer this version cannot read. Update the extension.",
};

export const DEFAULT_REMOTE_TIMEOUT_MS = 20_000;

const bodySchema = z.object({
    result: z
        .object({
            structuredContent: z.record(z.string(), z.unknown()).optional(),
            content: z
                .array(z.object({ type: z.string(), text: z.string().optional() }))
                .optional(),
            isError: z.boolean().optional(),
        })
        .optional(),
    error: z
        .object({
            message: z.string().optional(),
            data: z.object({ reason: z.string().optional() }).optional(),
        })
        .optional(),
});

function failure(reason: RemoteFailure): RemoteResult {
    return { ok: false, reason, summary: REMOTE_FAILURE_TEXT[reason] };
}

/** The named refusal a non-200 answer carries, or a failure chosen from its status. */
function fromStatus(status: number, reason: string | undefined): RemoteResult {
    switch (reason) {
        case "github_unverified":
        case "github_unreachable":
        case "github_account_too_new":
        case "rate_limited":
            return failure(reason);
        default:
            break;
    }

    if (status === 401) {
        return failure("github_unverified");
    }

    if (status === 429) {
        return failure("rate_limited");
    }

    return failure(status >= 500 ? "server_error" : "bad_response");
}

/** An MCP result turned back into the outcome the tool produced. */
function toOutcome(
    structured: Record<string, unknown> | undefined,
    isError: boolean,
    fallbackText: string,
): McpToolOutcome {
    const { summary, ...rest } = structured ?? {};
    const text = typeof summary === "string" ? summary : fallbackText;
    const data = rest as Extract<McpToolOutcome, { ok: true }>["data"];

    if (!isError) {
        return { ok: true, summary: text, data };
    }

    const reason = typeof rest.reason === "string" ? rest.reason : "refused";

    return { ok: false, reason, summary: text, data };
}

export type RemoteCall = {
    readonly baseUrl: string;
    readonly token: string;
    readonly operation: string;
    readonly args: Record<string, unknown>;
    readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
};

export async function callRemote(call: RemoteCall): Promise<RemoteResult> {
    // One controller that either the clock or the caller can fire, and a flag for which did,
    // so a cancelled call is never reported as a slow server.
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, call.timeoutMs ?? DEFAULT_REMOTE_TIMEOUT_MS);
    const onCancel = (): void => controller.abort();

    call.signal?.addEventListener("abort", onCancel, { once: true });

    try {
        return await send(call, controller.signal, () => timedOut);
    } finally {
        clearTimeout(timer);
        call.signal?.removeEventListener("abort", onCancel);
    }
}

async function send(
    call: RemoteCall,
    signal: AbortSignal,
    timedOut: () => boolean,
): Promise<RemoteResult> {
    let response: Response;

    try {
        response = await call.fetch(`${call.baseUrl.replace(/\/+$/, "")}/api/mcp`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                accept: "application/json, text/event-stream",
                authorization: `Bearer ${call.token}`,
            },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/call",
                params: { name: call.operation, arguments: call.args },
            }),
            signal,
        });
    } catch {
        // The caller cancelling is not a timeout, and neither is a missing connection.
        return failure(timedOut() ? "timeout" : "no_connection");
    }

    let raw: unknown;

    try {
        raw = await response.json();
    } catch {
        return fromStatus(response.status, undefined);
    }

    const parsed = bodySchema.safeParse(raw);

    if (!parsed.success) {
        return failure("bad_response");
    }

    if (!response.ok) {
        return fromStatus(response.status, parsed.data.error?.data?.reason);
    }

    if (parsed.data.error !== undefined) {
        return fromStatus(
            response.status === 200 ? 500 : response.status,
            parsed.data.error.data?.reason,
        );
    }

    const result = parsed.data.result;

    if (result === undefined) {
        return failure("bad_response");
    }

    const text = result.content?.find((block) => block.type === "text")?.text ?? "";

    return {
        ok: true,
        outcome: toOutcome(result.structuredContent, result.isError === true, text),
    };
}

/** What signing in can end as. `unavailable` is a provider the editor does not have and a stored token that is not there. */
export type SignInResult =
    | { readonly ok: true; readonly token: string }
    | { readonly ok: false; readonly reason: "cancelled" | "unavailable" };

export type SignIn = {
    /** Asks for a sign-in if there is none; this is only called when a network tool is run. */
    readonly token: () => Promise<SignInResult>;
    /** Forgets a token the server refused, so the next call asks again. */
    readonly forget: () => Promise<void>;
};

export type NetworkDeps = {
    readonly signIn: SignIn;
    readonly baseUrl: () => string;
    readonly fetch: RemoteCall["fetch"];
};

/** A refusal of the call itself, in the shape the Workbench shows every result. */
export type NetworkOutcome =
    | { readonly kind: "outcome"; readonly outcome: McpToolOutcome }
    | { readonly kind: "refusal"; readonly reason: string; readonly summary: string };

/**
 * Runs a networked tool for the Workbench: sign in if needed, call, and say
 * which of the named states it ended in. Never throws, and calls the server only
 * with a token in hand.
 */
export async function runNetworkTool(
    deps: NetworkDeps,
    operation: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
): Promise<NetworkOutcome> {
    const signedIn = await deps.signIn.token();

    if (!signedIn.ok) {
        return {
            kind: "refusal",
            reason: "signed_out",
            summary:
                signedIn.reason === "cancelled"
                    ? "Sign in with GitHub to use this tool. Nothing was sent."
                    : "GitHub sign-in is not available in this editor.",
        };
    }

    const result = await callRemote({
        baseUrl: deps.baseUrl(),
        token: signedIn.token,
        operation,
        args,
        fetch: deps.fetch,
        ...(signal === undefined ? {} : { signal }),
    });

    if (result.ok) {
        return { kind: "outcome", outcome: result.outcome };
    }

    if (result.reason === "github_unverified") {
        await deps.signIn.forget();
    }

    return { kind: "refusal", reason: result.reason, summary: result.summary };
}
