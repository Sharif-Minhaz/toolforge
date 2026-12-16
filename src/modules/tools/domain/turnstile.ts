/**
 * Cloudflare Turnstile, shared by every tool that spends a metered upstream
 * call. The endpoints and bounds live here; the per-tool part is the `action`
 * string, which each widget passes in so Cloudflare's dashboard can tell the
 * challenges apart.
 */

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export const TURNSTILE_SCRIPT_URL =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** Cloudflare's own floor for the `normal` and `flexible` widgets, in CSS pixels. */
export const TURNSTILE_FLEXIBLE_MIN_WIDTH = 300;

/**
 * The widget size that fits a slot this wide. `flexible` never draws narrower
 * than 300px, so inside a card on a 320px phone it runs out over the edge;
 * `compact` is the 150px form Cloudflare ships for exactly that.
 */
export function turnstileSizeFor(width: number): "flexible" | "compact" {
    return width >= TURNSTILE_FLEXIBLE_MIN_WIDTH ? "flexible" : "compact";
}

/** Turnstile tokens are ~600 characters today; the cap only bounds abuse. */
export const MAX_TURNSTILE_TOKEN_LENGTH = 2_048;

/** siteverify answers in well under a second; past this it is a stall. */
export const TURNSTILE_VERIFY_TIMEOUT_MS = 10_000;
