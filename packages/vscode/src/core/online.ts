import { z } from "zod";

/**
 * Tools that need the internet but no sign-in: the address the server sees you
 * as. One public GET, with the same two ways to fail as every other call — no
 * connection, and too slow — each its own named state (rule 28).
 */

export const ONLINE_FAILURES = [
    "no_connection",
    "timeout",
    "server_error",
    "bad_response",
] as const;

export type OnlineFailure = (typeof ONLINE_FAILURES)[number];

export const ONLINE_FAILURE_TEXT: Readonly<Record<OnlineFailure, string>> = {
    no_connection: "Could not reach ToolForge. Check your internet connection and try again.",
    timeout: "ToolForge did not answer in time. Try again.",
    server_error: "ToolForge had a problem handling that. Try again.",
    bad_response: "ToolForge sent an answer this version cannot read. Update the extension.",
};

export type IpRow = { readonly field: string; readonly value: string };

export type IpAnswer =
    | { readonly ok: true; readonly rows: readonly IpRow[] }
    | { readonly ok: false; readonly reason: OnlineFailure; readonly summary: string };

export const MY_IP_TIMEOUT_MS = 10_000;

/** The site's CLI JSON: `ip` and `version`, then each detail it could read, as text or number or null. */
const bodySchema = z.record(z.string().max(80), z.union([z.string(), z.number(), z.null()]));

function failure(reason: OnlineFailure): IpAnswer {
    return { ok: false, reason, summary: ONLINE_FAILURE_TEXT[reason] };
}

export type MyIpCall = {
    readonly baseUrl: string;
    readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
    readonly timeoutMs?: number;
};

/** Asks `/api/ip?format=json`; never throws. Fields the server could not read are left out. */
export async function lookupMyIp(call: MyIpCall): Promise<IpAnswer> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, call.timeoutMs ?? MY_IP_TIMEOUT_MS);

    try {
        let response: Response;

        try {
            response = await call.fetch(`${call.baseUrl.replace(/\/+$/, "")}/api/ip?format=json`, {
                method: "GET",
                headers: { accept: "application/json" },
                signal: controller.signal,
            });
        } catch {
            return failure(timedOut ? "timeout" : "no_connection");
        }

        if (!response.ok) {
            return failure(response.status >= 500 ? "server_error" : "bad_response");
        }

        let raw: unknown;

        try {
            raw = await response.json();
        } catch {
            return failure("bad_response");
        }

        const parsed = bodySchema.safeParse(raw);

        if (!parsed.success) {
            return failure("bad_response");
        }

        const rows = Object.entries(parsed.data)
            .filter((entry): entry is [string, string | number] => entry[1] !== null)
            .map(([field, value]) => ({ field, value: String(value).slice(0, 2000) }));

        // An answer with no address is the server saying it could not read one, not a result.
        return rows.some((row) => row.field === "ip")
            ? { ok: true, rows }
            : failure("bad_response");
    } finally {
        clearTimeout(timer);
    }
}
