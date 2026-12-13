import "server-only";

import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { TURNSTILE_VERIFY_TIMEOUT_MS, TURNSTILE_VERIFY_URL } from "../domain/turnstile";
import { turnstileVerificationSchema } from "../validation/turnstile";

export type TurnstileVerification =
    | { readonly ok: true }
    | {
          readonly ok: false;
          readonly reason: "not_configured" | "challenge_failed" | "upstream_unavailable";
      };

/**
 * Confirms a Turnstile token with Cloudflare. The only place `TURNSTILE_SECRET`
 * is read, and the gate that keeps a tool's daily model budget from being
 * drained by a script.
 *
 * A token is single-use: the caller must reset the widget after every attempt,
 * successful or not.
 */
export async function verifyTurnstileToken(
    token: string,
    remoteIp?: string,
): Promise<TurnstileVerification> {
    const secret = process.env.TURNSTILE_SECRET;

    if (!secret) {
        logEvent("error", "turnstile.not_configured");

        return { ok: false, reason: "not_configured" };
    }

    const body = new URLSearchParams({ secret, response: token });

    if (remoteIp) {
        body.set("remoteip", remoteIp);
    }

    try {
        const response = await fetch(TURNSTILE_VERIFY_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body,
            cache: "no-store",
            signal: AbortSignal.timeout(TURNSTILE_VERIFY_TIMEOUT_MS),
        });

        if (!response.ok) {
            logEvent("error", "turnstile.unavailable", { status: response.status });

            return { ok: false, reason: "upstream_unavailable" };
        }

        const parsed = turnstileVerificationSchema.safeParse(await response.json());

        if (!parsed.success) {
            logEvent("error", "turnstile.unreadable");

            return { ok: false, reason: "upstream_unavailable" };
        }

        if (!parsed.data.success) {
            logEvent("warn", "turnstile.rejected", {
                codes: parsed.data["error-codes"]?.join(",") ?? "",
            });

            return { ok: false, reason: "challenge_failed" };
        }

        return { ok: true };
    } catch (caught) {
        logEvent("error", "turnstile.request_failed", { error: describeError(caught) });

        return { ok: false, reason: "upstream_unavailable" };
    }
}

/**
 * The caller's address, as the platform's edge reports it.
 *
 * Every per-address limit on the site keys on this, so it must be a header the
 * caller cannot write. Vercel overwrites `X-Forwarded-For` with the address the
 * connection came from, so its first entry is trustworthy here. `CF-Connecting-IP`
 * is **not** read: the deployment is not behind Cloudflare, so that header
 * arrives exactly as the caller sent it, and trusting it let anyone pick a fresh
 * address per request and walk past every per-address limit. Put Cloudflare in
 * front and this must change with it.
 */
export function resolveRemoteIp(inbound: Headers): string | undefined {
    return inbound.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
}
