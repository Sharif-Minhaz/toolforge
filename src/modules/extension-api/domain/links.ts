import { z } from "zod";

import { checkSchedule } from "@/modules/short-links/domain/schedule";
import { checkAlias, checkTarget } from "@/modules/short-links/domain/view";
import {
    EDIT_TOKEN_LENGTH,
    MAX_TARGET_URL_LENGTH,
    PASSWORD_LENGTH,
} from "@/modules/short-links/domain/constants";
import { isValidEditToken } from "@/modules/short-links/domain/slug";
import type {
    NewShortLink,
    ShortLink,
    ShortLinkFailureReason,
    ShortLinkPatch,
    ShortLinkResult,
} from "@/modules/short-links/types";

/**
 * The URL shortener, from the editor: create a short link, see the ones this install made, and
 * re-point one.
 *
 * A link's owner is whoever holds its **edit token**, as on the site (where the browser keeps it in
 * local history). The editor keeps the tokens in `SecretStorage`; the server answers a list with
 * what each token still reaches, and with which tokens are worth keeping. There is no delete: a
 * short link on the site cannot be deleted either, only re-pointed or given an end date, because
 * an address printed on a poster must not become somebody else's.
 *
 * **An open redirect anyone can mint by script is a phishing service.** The site stands a CAPTCHA
 * in front of creation; here the caller is a verified GitHub account, metered by an hourly
 * allowance that is spent before the (deliberately slow) password hash, so the slow work is
 * bounded too. A target that points back at this site is refused, exactly as on the site.
 */

export const MAX_TOKENS_PER_LIST = 20;

export const LINK_REFUSALS = [
    "invalid_request",
    "quota_exhausted",
    "storage_unavailable",
    "write_failed",
    "not_owner",
    "not_configured",
    "invalid_target",
    "target_too_long",
    "unsupported_scheme",
    "self_referential",
    "invalid_alias",
    "alias_reserved",
    "alias_taken",
    "invalid_schedule",
    "expiry_in_past",
    "weak_password",
    "password_too_long",
    "not_found",
] as const;

export type LinkRefusal = (typeof LINK_REFUSALS)[number];

export const LINK_STATUS: Readonly<Record<LinkRefusal, number>> = {
    invalid_request: 400,
    invalid_target: 400,
    target_too_long: 400,
    unsupported_scheme: 400,
    self_referential: 400,
    invalid_alias: 400,
    alias_reserved: 400,
    invalid_schedule: 400,
    expiry_in_past: 400,
    weak_password: 400,
    password_too_long: 400,
    not_owner: 403,
    not_found: 404,
    alias_taken: 409,
    quota_exhausted: 429,
    storage_unavailable: 503,
    not_configured: 503,
    write_failed: 500,
};

const tokenSchema = z.string().length(EDIT_TOKEN_LENGTH).refine(isValidEditToken);

/** Instants, always: the editor turns a date and zone into one before it sends. */
const instantSchema = z.iso.datetime();

export const linkRequestSchema = z.discriminatedUnion("action", [
    z.object({
        action: z.literal("create"),
        target: z.string().trim().min(1).max(MAX_TARGET_URL_LENGTH),
        alias: z.string().trim().max(80).nullable(),
        password: z.string().min(1).max(PASSWORD_LENGTH.max).nullable(),
        startsAt: instantSchema.nullable(),
        expiresAt: instantSchema.nullable(),
    }),
    z.object({
        action: z.literal("list"),
        tokens: z.array(z.string().max(80)).max(MAX_TOKENS_PER_LIST),
    }),
    z.object({
        action: z.literal("update"),
        token: tokenSchema,
        target: z.string().trim().min(1).max(MAX_TARGET_URL_LENGTH),
    }),
]);

export type LinkRequest = z.infer<typeof linkRequestSchema>;

export type LinkView = {
    readonly slug: string;
    readonly shortUrl: string;
    readonly target: string;
    readonly hasPassword: boolean;
    readonly startsAt: string | null;
    readonly expiresAt: string | null;
    readonly scans: number;
    readonly createdAt: string;
};

export type LinkFailure = { readonly ok: false; readonly reason: LinkRefusal };

export type LinkPorts = {
    /** Storage, and the allowance's salt: without both the allowance cannot run, so neither does this. */
    readonly storageReady: () => boolean;
    /** Spends one creation from this account's hourly allowance; `false` is a refusal, including "cannot tell". */
    readonly spendAllowance: () => Promise<boolean>;
    readonly hashPassword: (password: string) => Promise<ShortLinkResult<string>>;
    readonly create: (
        input: NewShortLink,
    ) => Promise<ShortLinkResult<{ readonly link: ShortLink; readonly editToken: string }>>;
    readonly find: (editToken: string) => Promise<ShortLinkResult<ShortLink>>;
    readonly update: (
        editToken: string,
        patch: ShortLinkPatch,
    ) => Promise<ShortLinkResult<ShortLink>>;
    /** The site's own address: a target pointing back at it is refused. */
    readonly siteOrigin: string;
    /** What `<slug>` is appended to. */
    readonly redirectBase: string;
    readonly now: () => number;
};

function view(link: ShortLink, base: string): LinkView {
    return {
        slug: link.slug,
        shortUrl: `${base}/${link.slug}`,
        target: link.target,
        hasPassword: link.hasPassword,
        startsAt: link.startsAt?.toISOString() ?? null,
        expiresAt: link.expiresAt?.toISOString() ?? null,
        scans: link.scans,
        createdAt: link.createdAt.toISOString(),
    };
}

/** The site's failure vocabulary folded into this one; anything it has that this does not is a write failure. */
function refusal(reason: ShortLinkFailureReason): LinkFailure {
    switch (reason) {
        case "challenge_required":
        case "challenge_failed":
            // There is no challenge on this door, so this cannot arise; if it ever did it is not the caller's doing.
            return { ok: false, reason: "write_failed" };
        default:
            return { ok: false, reason };
    }
}

export async function createLink(
    ports: LinkPorts,
    input: Extract<LinkRequest, { action: "create" }>,
): Promise<
    { readonly ok: true; readonly link: LinkView; readonly editToken: string } | LinkFailure
> {
    const target = checkTarget(input.target, ports.siteOrigin);

    if (!target.ok) {
        return refusal(target.reason);
    }

    const alias = checkAlias(input.alias);

    if (!alias.ok) {
        return refusal(alias.reason);
    }

    const startsAt = input.startsAt === null ? null : new Date(input.startsAt);
    const expiresAt = input.expiresAt === null ? null : new Date(input.expiresAt);
    const schedule = checkSchedule(startsAt, expiresAt, ports.now());

    if (!schedule.ok) {
        return refusal(schedule.reason);
    }

    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    // Before the hash, which is slow on purpose: what is metered is the work, so the work is bounded.
    if (!(await ports.spendAllowance())) {
        return { ok: false, reason: "quota_exhausted" };
    }

    let passwordHash: string | null = null;

    if (input.password !== null) {
        const hashed = await ports.hashPassword(input.password);

        if (!hashed.ok) {
            return refusal(hashed.reason);
        }

        passwordHash = hashed.value;
    }

    const created = await ports.create({
        target: target.value,
        alias: alias.value,
        passwordHash,
        startsAt,
        expiresAt,
    });

    return created.ok
        ? {
              ok: true,
              link: view(created.value.link, ports.redirectBase),
              editToken: created.value.editToken,
          }
        : refusal(created.reason);
}

export type LinksListed = {
    readonly ok: true;
    readonly links: readonly (LinkView & { readonly token: string })[];
    readonly keep: readonly string[];
};

export async function listLinks(
    ports: LinkPorts,
    input: Extract<LinkRequest, { action: "list" }>,
): Promise<LinksListed | LinkFailure> {
    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    const links: (LinkView & { token: string })[] = [];
    let unreachable = false;

    for (const token of input.tokens) {
        if (!isValidEditToken(token)) {
            continue;
        }

        const found = await ports.find(token);

        if (found.ok) {
            links.push({ ...view(found.value, ports.redirectBase), token });
        } else if (found.reason !== "not_found") {
            // Could not tell: the token is kept, because losing it would orphan a link that is still there.
            unreachable = true;
        }
    }

    return unreachable
        ? { ok: false, reason: "storage_unavailable" }
        : { ok: true, links, keep: links.map((link) => link.token) };
}

export async function updateLink(
    ports: LinkPorts,
    input: Extract<LinkRequest, { action: "update" }>,
): Promise<{ readonly ok: true; readonly link: LinkView } | LinkFailure> {
    const target = checkTarget(input.target, ports.siteOrigin);

    if (!target.ok) {
        return refusal(target.reason);
    }

    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    const current = await ports.find(input.token);

    if (!current.ok) {
        return current.reason === "not_found"
            ? { ok: false, reason: "not_owner" }
            : refusal(current.reason);
    }

    // Only the destination changes: the address, the password and the schedule stay as they were.
    const updated = await ports.update(input.token, {
        target: target.value,
        startsAt: current.value.startsAt,
        expiresAt: current.value.expiresAt,
    });

    return updated.ok
        ? { ok: true, link: view(updated.value, ports.redirectBase) }
        : refusal(updated.reason);
}
