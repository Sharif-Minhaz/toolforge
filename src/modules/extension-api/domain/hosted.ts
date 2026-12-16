import { z } from "zod";

import { GRAPHQL_SERVICE } from "@/modules/graphql-server/domain/constants";
import { JSON_SERVICE } from "@/modules/json-server/domain/constants";
import { MOCK_SERVICE } from "@/modules/mock-server/domain/constants";
import { readDocument } from "@/modules/tools/domain/json-document";
import type { RandomBytes } from "@/modules/tools/types";
import { createAccessToken } from "@/modules/tools/domain/access-token";
import {
    createBrowserSecret,
    hashCredential,
    isBrowserSecret,
} from "@/modules/tools/domain/browser-secret";
import { createRecoveryKey, formatRecoveryKey } from "@/modules/tools/domain/recovery-key";
import {
    checkServerKey,
    createServerKey,
    suggestServerKey,
} from "@/modules/tools/domain/server-key";
import { checkServerName } from "@/modules/tools/domain/server-name";
import {
    SERVICE_DOMAIN,
    serviceBase,
    type PublicService,
} from "@/modules/tools/domain/service-hosts";
import type { JsonDocument } from "@/modules/tools/types/json-document";
import { MAX_UPLOAD_BYTES } from "@/modules/tools/domain/document-limits";

/**
 * The hosted fixtures — a REST server from a `db.json`, a GraphQL server from the
 * same file — as the VS Code extension reaches them.
 *
 * On the site, ownership is a cookie of secrets, one per server. The extension has no
 * cookie jar worth the name, so it keeps the same secrets itself (in the editor's
 * `SecretStorage`) and presents them when it asks. Nothing about ownership changes
 * in the database: a secret still proves a server is yours, and a signed-in GitHub
 * account is what is *metered*, never what *owns* — so a person who signs in with a
 * different account still reaches the servers whose secrets they hold.
 *
 * The gates run in the order the site's own create action runs them, cheapest
 * first, and each refusal keeps its own name (rule 28):
 *
 * 1. **Shape, document, storage** — free; a stray comma costs a message, not a write.
 * 2. **Capacity** — also free; a person already holding five is told before anything is spent.
 * 3. **Quota** — the only gate that limits volume, and the last. There is no CAPTCHA
 *    here: the caller is a signed-in, verified GitHub account, which is what a CAPTCHA is
 *    standing in for on the site. The allowance is keyed on that account.
 *
 * Written against ports so every refusal is tested with no database.
 */

export const HOSTED_SERVICES = ["json-server", "graphql-server", "mock-server"] as const;

/** The two that are a document served back: the rest of this file. Mock Server is `mock.ts`. */
export const DOCUMENT_SERVICES = ["json-server", "graphql-server"] as const;

export type HostedService = (typeof HOSTED_SERVICES)[number];

const PUBLIC_SERVICES: Readonly<Record<HostedService, PublicService>> = {
    "json-server": JSON_SERVICE,
    "graphql-server": GRAPHQL_SERVICE,
    "mock-server": MOCK_SERVICE,
};

/**
 * The address a server is handed out on. `host` is the one the request arrived at, so the
 * extension shows the same `json.<domain>` address the studio does, and the path form when it
 * is pointed at a deployment outside the domain.
 */
export function hostedUrl(
    service: HostedService,
    key: string,
    origin: string,
    host: string | null,
    domain: string | null = SERVICE_DOMAIN,
): string {
    return `${serviceBase(PUBLIC_SERVICES[service], origin, host, domain)}/${key}`;
}
export type DocumentService = (typeof DOCUMENT_SERVICES)[number];

/** The most servers one install holds, per service — the site's own per-browser cap. */
export const MAX_HOSTED_PER_SERVICE = 5;

export const HOSTED_REFUSALS = [
    "invalid_request",
    "invalid_name",
    "invalid_key",
    "key_taken",
    "invalid_document",
    "storage_unavailable",
    "too_many_servers",
    "quota_exhausted",
    "write_failed",
    "not_owner",
    "server_limit_reached",
    "invalid_spec",
] as const;

export type HostedRefusal = (typeof HOSTED_REFUSALS)[number];

/** What the extension shows of a server: enough to name it, open it and tell it from another. */
export type AccessMode = "OPEN" | "PRIVATE";

export type HostedServer = {
    readonly id: string;
    readonly key: string;
    readonly name: string;
    readonly isPaused: boolean;
    /** `PRIVATE` answers only a request that carries the access token. */
    readonly access: AccessMode;
    readonly hasAccessToken: boolean;
    /** Collections for a REST server, types for a GraphQL one. */
    readonly shapeCount: number;
    readonly recordCount: number;
    readonly createdAt: string;
};

export type HostedFailure = {
    readonly ok: false;
    readonly reason: HostedRefusal;
    /** For `invalid_document`: where the document stopped making sense. */
    readonly line?: number;
    readonly column?: number;
    readonly problem?: string;
};

export type HostedCreated = {
    readonly ok: true;
    readonly server: HostedServer;
    /**
     * Proves ownership; the extension keeps it and shows it to nobody. `null` when the server joined
     * something the extension already owns (a Mock Server workspace), so there is nothing new to keep.
     */
    readonly secret: string | null;
    /** Shown once and never stored unhashed; `null` along with `secret`. */
    readonly recoveryKey: string | null;
    /** Set when the server is private: the value callers send as `X-ToolForge-Key`. Shown once. */
    readonly accessToken: string | null;
};

export type InsertHosted = {
    readonly key: string;
    readonly name: string;
    readonly secret: string;
    readonly recoveryKey: string;
    readonly document: JsonDocument;
    readonly bytes: number;
};

export type HostedPorts = {
    readonly storageReady: () => boolean;
    readonly insert: (input: InsertHosted) => Promise<HostedServer | null>;
    readonly list: (secrets: readonly string[]) => Promise<readonly HostedServer[]>;
    readonly owning: (secrets: readonly string[], serverId: string) => Promise<string | null>;
    readonly remove: (serverId: string) => Promise<boolean>;
    /** Either half of the access gate; the digest arrives already hashed. */
    readonly setAccess: (
        serverId: string,
        data: { readonly access?: AccessMode; readonly accessTokenHash?: string },
    ) => Promise<boolean>;
    /** Spends one creation from this account's allowance; `false` is a refusal, including "cannot tell". */
    readonly spendQuota: () => Promise<boolean>;
    readonly sampleDocument: string;
    readonly random: RandomBytes;
};

// ─── What arrives ───────────────────────────────────────────────────────────

const serviceSchema = z.enum(HOSTED_SERVICES);

/** Shape only: whether a name or key is *usable* is the domain's call, so it can say why. */
const secretsSchema = z
    .array(z.string().max(64))
    .max(MAX_HOSTED_PER_SERVICE)
    .transform((secrets) => secrets.filter(isBrowserSecret));

export const hostedRequestSchema = z.discriminatedUnion("action", [
    z.object({
        action: z.literal("create"),
        service: serviceSchema,
        name: z.string().max(240),
        key: z.string().max(64),
        document: z.string().max(MAX_UPLOAD_BYTES * 2),
        /** Private unless asked otherwise: the site's own default, and the safe one. */
        access: z.enum(["OPEN", "PRIVATE"]).default("PRIVATE"),
        secrets: secretsSchema,
    }),
    z.object({
        action: z.literal("rotate"),
        service: serviceSchema,
        serverId: z.uuid(),
        secrets: secretsSchema,
    }),
    z.object({ action: z.literal("list"), service: serviceSchema, secrets: secretsSchema }),
    z.object({
        action: z.literal("remove"),
        service: serviceSchema,
        serverId: z.uuid(),
        secrets: secretsSchema,
    }),
]);

export type HostedRequest = z.infer<typeof hostedRequestSchema>;

// ─── What is done ───────────────────────────────────────────────────────────

export async function createHosted(
    ports: HostedPorts,
    input: Extract<HostedRequest, { action: "create" }>,
): Promise<HostedCreated | HostedFailure> {
    const name = checkServerName(input.name);

    if (!name.ok) {
        return { ok: false, reason: "invalid_name" };
    }

    const wantsKey = input.key.trim().length > 0;
    const checked = checkServerKey(wantsKey ? input.key : suggestServerKey(name.name));

    if (wantsKey && !checked.ok) {
        return { ok: false, reason: "invalid_key" };
    }

    const text = input.document.trim().length === 0 ? ports.sampleDocument : input.document;
    const document = readDocument(text);

    if (!document.ok) {
        return {
            ok: false,
            reason: "invalid_document",
            problem: document.reason,
            ...(document.line === undefined ? {} : { line: document.line }),
            ...(document.column === undefined ? {} : { column: document.column }),
        };
    }

    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    if (input.secrets.length >= MAX_HOSTED_PER_SERVICE) {
        return { ok: false, reason: "too_many_servers" };
    }

    // Spent before the write and kept when the write fails: a refusal that costs nothing is
    // a free retry loop, and retrying is what an abuser does.
    if (!(await ports.spendQuota())) {
        return { ok: false, reason: "quota_exhausted" };
    }

    const secret = createBrowserSecret(ports.random);
    const recoveryKey = createRecoveryKey(ports.random);
    const attempt = (key: string): Promise<HostedServer | null> =>
        ports.insert({
            key,
            name: name.name,
            secret,
            recoveryKey,
            document: document.document,
            bytes: document.bytes,
        });

    let server = await attempt(checked.ok ? checked.key : createServerKey(ports.random));

    if (server === null) {
        // The unique index on `key` is what lands here. A key the person chose is theirs to
        // change; one this drew is redrawn once, because "your random key collided" has no action in it.
        if (wantsKey) {
            return { ok: false, reason: "key_taken" };
        }

        server = await attempt(createServerKey(ports.random));
    }

    if (server === null) {
        return { ok: false, reason: "write_failed" };
    }

    // A server is private from the moment it exists, so the only thing left to do is open it or
    // give it a token. If that write fails the server is taken down again rather than left
    // private with no way in, which is a server nobody can use and nobody was told about.
    const accessToken = input.access === "PRIVATE" ? createAccessToken(ports.random) : null;
    const configured = await ports.setAccess(
        server.id,
        accessToken === null
            ? { access: "OPEN" }
            : { accessTokenHash: await hashCredential(accessToken) },
    );

    if (!configured) {
        await ports.remove(server.id);

        return { ok: false, reason: "write_failed" };
    }

    return {
        ok: true,
        server: { ...server, access: input.access, hasAccessToken: accessToken !== null },
        secret,
        recoveryKey: formatRecoveryKey(recoveryKey),
        accessToken,
    };
}

/**
 * What is live, and which secrets still prove something. The extension keeps exactly `keep`: a
 * secret whose server was deleted elsewhere is dropped, and stops taking a slot for ever.
 */
export type HostedListed = {
    readonly ok: true;
    readonly servers: readonly HostedServer[];
    readonly keep: readonly string[];
};

export async function listHosted(
    ports: HostedPorts,
    input: Extract<HostedRequest, { action: "list" }>,
): Promise<HostedListed | HostedFailure> {
    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    const servers = await ports.list(input.secrets);
    const keep = new Set<string>();

    for (const server of servers) {
        const secret = await ports.owning(input.secrets, server.id);

        if (secret !== null) {
            keep.add(secret);
        }
    }

    return { ok: true, servers, keep: [...keep] };
}

/** A new token for a private server; the old one stops working on the next request. */
export async function rotateHosted(
    ports: HostedPorts,
    input: Extract<HostedRequest, { action: "rotate" }>,
): Promise<{ readonly ok: true; readonly accessToken: string } | HostedFailure> {
    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    if ((await ports.owning(input.secrets, input.serverId)) === null) {
        return { ok: false, reason: "not_owner" };
    }

    const accessToken = createAccessToken(ports.random);

    return (await ports.setAccess(input.serverId, {
        accessTokenHash: await hashCredential(accessToken),
    }))
        ? { ok: true, accessToken }
        : { ok: false, reason: "write_failed" };
}

export async function removeHosted(
    ports: HostedPorts,
    input: Extract<HostedRequest, { action: "remove" }>,
): Promise<{ readonly ok: true } | HostedFailure> {
    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    // Ownership is a secret that matches this server, and nothing the caller says about themselves.
    if ((await ports.owning(input.secrets, input.serverId)) === null) {
        return { ok: false, reason: "not_owner" };
    }

    return (await ports.remove(input.serverId))
        ? { ok: true }
        : { ok: false, reason: "write_failed" };
}

/** The HTTP status each refusal travels with, so a program can branch without reading the body. */
export const HOSTED_STATUS: Readonly<Record<HostedRefusal, number>> = {
    invalid_request: 400,
    invalid_name: 400,
    invalid_key: 400,
    invalid_document: 400,
    key_taken: 409,
    too_many_servers: 409,
    not_owner: 403,
    quota_exhausted: 429,
    storage_unavailable: 503,
    write_failed: 500,
    server_limit_reached: 409,
    invalid_spec: 400,
};
