/**
 * Everything the sign-in and consent pages decide before they touch the auth
 * server: what an identifier may look like, where a redirect may go, and how
 * untrusted text from a registered client is shown.
 *
 * Framework-free and I/O-free, so each refusal is a unit test. The auth server
 * is the authority on whether a request is real; this file's job is that
 * nothing the *browser* hands us — a query parameter, a `next` path — is ever
 * trusted to be anything but a plain string until it has passed through here.
 */

import { ACCOUNT_PATH, CONSENT_PATH } from "./constants";

/**
 * What an authorization id may look like.
 *
 * The id is interpolated into a request path by the auth client
 * (`/oauth/authorizations/<id>`), so the only safe shape is one that cannot
 * contain a slash, a dot or a query. Unreserved URL characters, bounded.
 */
const AUTHORIZATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function parseAuthorizationId(value: unknown): string | null {
    return typeof value === "string" && AUTHORIZATION_ID_PATTERN.test(value) ? value : null;
}

/**
 * Where the sign-in callback may send somebody afterwards.
 *
 * A closed list, not a "same-origin path" check: the callback sits behind a
 * link anybody can craft, so an open `next` is an open redirect with our name
 * in the address bar. Two destinations exist, so two are allowed. The consent
 * page's `authorization_id` is rebuilt from its validated value rather than
 * copied through, so nothing else can ride along in the query.
 */
export const SIGN_IN_DESTINATIONS = [CONSENT_PATH, ACCOUNT_PATH] as const;

export function safeNextPath(value: unknown): string | null {
    if (typeof value !== "string" || value.length === 0 || value.length > 300) {
        return null;
    }

    // `//host` and `/\host` read as a path to us and as a host to a browser; the
    // parse below catches both, because they change the origin.
    const base = "https://destination.invalid";
    let parsed: URL;

    try {
        parsed = new URL(value, base);
    } catch {
        return null;
    }

    if (parsed.origin !== base) {
        return null;
    }

    const path = SIGN_IN_DESTINATIONS.find((allowed) => allowed === parsed.pathname);

    if (path === undefined) {
        return null;
    }

    if (path === ACCOUNT_PATH) {
        return path;
    }

    const id = parseAuthorizationId(parsed.searchParams.get("authorization_id"));

    return id === null ? null : `${path}?authorization_id=${id}`;
}

/** Scopes the page has wording for. Anything else is shown as the raw string. */
export const KNOWN_SCOPES = ["openid", "email", "profile", "phone"] as const;

export type KnownScope = (typeof KNOWN_SCOPES)[number];

export type ScopeLine = { readonly scope: KnownScope } | { readonly raw: string };

export function describeScopes(scope: string): readonly ScopeLine[] {
    const seen = new Set<string>();
    const lines: ScopeLine[] = [];

    for (const item of scope.split(/\s+/)) {
        if (item.length === 0 || item.length > 64 || seen.has(item)) {
            continue;
        }

        seen.add(item);

        const known = KNOWN_SCOPES.find((candidate) => candidate === item);

        lines.push(known === undefined ? { raw: item } : { scope: known });
    }

    return lines;
}

const MAX_CLIENT_NAME_LENGTH = 80;

/**
 * Control characters, zero-width characters and the bidirectional overrides.
 * Matched by code point rather than by a regular expression, because a pattern
 * spelling out control characters is exactly what the `no-control-regex` rule
 * exists to refuse, and the rule is right: this reads better as ranges.
 */
function isStrippedCharacter(code: number): boolean {
    return (
        code <= 0x1f ||
        code === 0x7f ||
        (code >= 0x200b && code <= 0x200f) ||
        (code >= 0x202a && code <= 0x202e) ||
        (code >= 0x2066 && code <= 0x2069)
    );
}

/**
 * A client's name, made safe to print.
 *
 * Clients register themselves, so the name is whatever a stranger typed. React
 * escapes it, so this is not about markup: it is about a name that is a paragraph
 * long, empty, or made of control characters meant to scroll the real
 * information off the card. Capped, stripped of control and bidirectional
 * override characters, and replaced by a plain word when nothing is left.
 */
export function displayClientName(name: string, fallback: string): string {
    const cleaned = Array.from(name)
        .filter((character) => !isStrippedCharacter(character.codePointAt(0) ?? 0))
        .join("")
        .replace(/\s+/g, " ")
        .trim();

    if (cleaned.length === 0) {
        return fallback;
    }

    return cleaned.length > MAX_CLIENT_NAME_LENGTH
        ? `${cleaned.slice(0, MAX_CLIENT_NAME_LENGTH)}…`
        : cleaned;
}

/**
 * Where approving would send the reader, in a form they can recognise.
 *
 * The one piece of evidence on the consent card that a client cannot fake: its
 * name is whatever it registered, but the address its code is delivered to is
 * what decides who actually receives access. So the card prints it, and a
 * reader who sees `claude.ai` can approve while one who sees something else
 * can refuse. A custom scheme (`cursor://…`) is shown whole, because there is
 * no host to show.
 */
export function describeRedirect(uri: string): string {
    try {
        const parsed = new URL(uri);

        return parsed.host.length > 0 ? parsed.host : `${parsed.protocol}//`;
    } catch {
        return "";
    }
}

/** What a page can be told went wrong on the way back from a form or a callback. */
export const ACCOUNT_NOTICES = ["sign_in_failed", "decision_failed", "revoke_failed"] as const;

export type AccountNotice = (typeof ACCOUNT_NOTICES)[number];

export function parseNotice(value: unknown): AccountNotice | null {
    return ACCOUNT_NOTICES.find((notice) => notice === value) ?? null;
}

/**
 * The same destination with a notice attached, for a redirect that has to say
 * something went wrong without a body to say it in.
 */
export function withNotice(path: string, notice: AccountNotice): string {
    return `${path}${path.includes("?") ? "&" : "?"}notice=${notice}`;
}

/**
 * Whether a URL the auth server returned is one a browser should be sent to.
 *
 * The server is trusted, but the address in it began as a redirect URI that a
 * stranger registered, and a redirect to a scheme that runs code or reads local
 * files is never what an OAuth client means. Everything else — `https:`, a
 * loopback `http:` for a desktop client, a custom scheme for an app — is.
 */
export function isSafeRedirectUrl(url: string): boolean {
    try {
        const { protocol } = new URL(url);

        return !["javascript:", "data:", "vbscript:", "file:", "blob:", "about:"].includes(
            protocol,
        );
    } catch {
        return false;
    }
}
