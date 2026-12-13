import { z } from "zod";

import { LINK_REFUSALS, type LinkRefusal } from "@/modules/extension-api/domain/links";

import { postExt, type ExtCallDeps } from "./ext-call";
import { REMOTE_FAILURE_TEXT, type RemoteFailure, type SignIn } from "./remote";

/**
 * The URL shortener, from the editor. A short link is owned by whoever holds its edit token, so the
 * editor keeps the tokens in `SecretStorage` and the server answers with what each still reaches.
 * Injected `fetch`, sign-in and storage, so every state is its own tested outcome (rule 28).
 */

import { MAX_TOKENS_PER_LIST } from "@/modules/extension-api/domain/links";

/** `too_many_links` is the editor's own: it holds as many keys as one list can ask about. */
export type LinkReason = RemoteFailure | LinkRefusal | "signed_out" | "too_many_links";

export const LINK_REFUSAL_TEXT: Readonly<Record<LinkRefusal, string>> = {
    invalid_request: "ToolForge could not read that request. Update the extension.",
    quota_exhausted: "You have made too many links in the last hour. Try again later.",
    storage_unavailable: "ToolForge cannot store links right now. Try again later.",
    write_failed: "ToolForge could not save that. Try again.",
    not_owner: "This editor does not hold the key to that link.",
    not_configured: "This ToolForge server has no place to store links.",
    invalid_target: "That is not a web address.",
    target_too_long: "That address is too long.",
    unsupported_scheme: "Only http and https addresses can be shortened.",
    self_referential: "That address already points at ToolForge.",
    invalid_alias: "The custom name needs 3 to 40 letters, digits or single hyphens.",
    alias_reserved: "That custom name is reserved. Choose another.",
    alias_taken: "That custom name is taken. Choose another, or leave it blank.",
    invalid_schedule: "The link must start before it ends.",
    expiry_in_past: "The end date has already passed.",
    weak_password: "That password is too short. Use at least 4 characters.",
    password_too_long: "That password is too long.",
    not_found: "That link no longer exists.",
};

export type LinkItem = {
    readonly slug: string;
    readonly shortUrl: string;
    readonly target: string;
    readonly hasPassword: boolean;
    readonly startsAt: string | null;
    readonly expiresAt: string | null;
    readonly scans: number;
    readonly createdAt: string;
};

export type LinkOutcome =
    | {
          readonly ok: true;
          readonly links: readonly LinkItem[];
          /** The link just made, so the page can show it first. */
          readonly created: LinkItem | null;
      }
    | { readonly ok: false; readonly reason: LinkReason; readonly summary: string };

export type LinkAction =
    | { readonly kind: "list" }
    | {
          readonly kind: "create";
          readonly target: string;
          readonly alias: string | null;
          readonly password: string | null;
          readonly expiresAt: string | null;
      }
    | { readonly kind: "update"; readonly slug: string; readonly target: string };

const linkSchema = z.object({
    slug: z.string().max(80),
    shortUrl: z.string().max(400),
    target: z.string().max(2100),
    hasPassword: z.boolean(),
    startsAt: z.string().max(40).nullable(),
    expiresAt: z.string().max(40).nullable(),
    scans: z.number().int().nonnegative(),
    createdAt: z.string().max(40),
});

const answerSchema = z.union([
    z.object({
        ok: z.literal(true),
        link: linkSchema.optional(),
        editToken: z.string().max(80).optional(),
        links: z.array(linkSchema.extend({ token: z.string().max(80) })).optional(),
        keep: z.array(z.string().max(80)).max(40).optional(),
    }),
    z.object({ ok: z.literal(false), reason: z.string().max(60) }),
]);

export type TokenStore = {
    readonly read: () => Promise<readonly string[]>;
    readonly write: (tokens: readonly string[]) => Promise<void>;
};

export type LinkDeps = ExtCallDeps & {
    readonly signIn: SignIn;
    readonly tokens: TokenStore;
};

function isRefusal(reason: string): reason is LinkRefusal {
    return (LINK_REFUSALS as readonly string[]).includes(reason);
}

function reasonOf(status: number, named: string): LinkReason {
    if (isRefusal(named)) {
        return named;
    }

    switch (named) {
        case "github_unverified":
        case "github_unreachable":
        case "github_account_too_new":
        case "rate_limited":
            return named;
        default:
            break;
    }

    if (status === 401) {
        return "github_unverified";
    }

    if (status === 429) {
        return "rate_limited";
    }

    return status >= 500 ? "server_error" : "bad_response";
}

function textOf(reason: LinkReason): string {
    if (reason === "signed_out") {
        return "Sign in with GitHub to use this tool. Nothing was sent.";
    }

    if (reason === "too_many_links") {
        return "This editor already holds the most links it can manage. Nothing was sent.";
    }

    return isRefusal(reason) ? LINK_REFUSAL_TEXT[reason] : REMOTE_FAILURE_TEXT[reason];
}

function failure(reason: LinkReason): LinkOutcome {
    return { ok: false, reason, summary: textOf(reason) };
}

function item(link: z.infer<typeof linkSchema>): LinkItem {
    return {
        slug: link.slug,
        shortUrl: link.shortUrl,
        target: link.target,
        hasPassword: link.hasPassword,
        startsAt: link.startsAt,
        expiresAt: link.expiresAt,
        scans: link.scans,
        createdAt: link.createdAt,
    };
}

/**
 * One request and what it leaves behind: after a create or a re-point the list is read again, so the
 * page shows what the server holds. Never throws.
 */
export async function runLinks(
    deps: LinkDeps,
    action: LinkAction,
    signal?: AbortSignal,
): Promise<LinkOutcome> {
    const signedIn = await deps.signIn.token();

    if (!signedIn.ok) {
        return failure("signed_out");
    }

    const held = await deps.tokens.read();
    const call = async (body: Record<string, unknown>) => {
        const result = await postExt(
            deps,
            "/api/ext/links",
            signedIn.token,
            body,
            answerSchema,
            signal,
        );

        if (typeof result === "string") {
            return { ok: false as const, outcome: failure(result) };
        }

        if (result.answer.ok) {
            return { ok: true as const, answer: result.answer };
        }

        const reason = reasonOf(result.status, result.answer.reason);

        if (reason === "github_unverified") {
            await deps.signIn.forget();
        }

        return { ok: false as const, outcome: failure(reason) };
    };

    let tokens = held;
    let created: LinkItem | null = null;

    if (action.kind === "create") {
        if (held.length >= MAX_TOKENS_PER_LIST) {
            return failure("too_many_links");
        }

        const made = await call({
            action: "create",
            target: action.target,
            alias: action.alias,
            password: action.password,
            startsAt: null,
            expiresAt: action.expiresAt,
        });

        if (!made.ok) {
            return made.outcome;
        }

        if (made.answer.editToken === undefined || made.answer.link === undefined) {
            return failure("bad_response");
        }

        // Kept before anything else happens: without the token the link could never be changed again.
        tokens = [made.answer.editToken, ...held];
        await deps.tokens.write(tokens);
        created = item(made.answer.link);
    }

    if (action.kind === "update") {
        // The page names a link by its address; the token that reaches it is found in the list.
        const current = await call({ action: "list", tokens });

        if (!current.ok) {
            return current.outcome;
        }

        const token = current.answer.links?.find((link) => link.slug === action.slug)?.token;

        if (token === undefined) {
            return failure("not_owner");
        }

        const updated = await call({ action: "update", token, target: action.target });

        if (!updated.ok) {
            return updated.outcome;
        }
    }

    const listed = await call({ action: "list", tokens });

    if (!listed.ok) {
        return listed.outcome;
    }

    // An answer without `keep` says nothing about which tokens are dead, so none are dropped:
    // forgetting an edit token orphans its link for good.
    if (listed.answer.keep !== undefined) {
        await deps.tokens.write(listed.answer.keep);
    }

    return {
        ok: true,
        created,
        links: (listed.answer.links ?? []).map(item),
    };
}
