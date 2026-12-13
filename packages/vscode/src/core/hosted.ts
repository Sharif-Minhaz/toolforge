import { z } from "zod";

import {
    HOSTED_REFUSALS,
    MAX_HOSTED_PER_SERVICE,
    type HostedRefusal,
} from "@/modules/extension-api/domain/hosted";

import { HOSTED_SERVICES, type HostedService } from "./hosted-services";
import { postExt } from "./ext-call";
import { REMOTE_FAILURE_TEXT, type RemoteFailure, type SignIn } from "./remote";

/**
 * The hosted JSON and GraphQL servers, from the editor.
 *
 * The server proves ownership by a secret per server, exactly as the site does with
 * its cookie. The editor keeps those secrets in `SecretStorage` — never in settings,
 * never in the tree — and sends them with each request; the server answers with only
 * the servers they match, and the secret each matched, so what is kept is exactly
 * what is live.
 *
 * Written against injected `fetch`, sign-in and storage so every state is its own
 * tested outcome (rule 28), with no network and no editor.
 */

export { HOSTED_SERVICES, MAX_HOSTED_PER_SERVICE, type HostedService };

/** Everything an answer can be refused with: the call's own failures, or the server's named refusals. */
export type HostedReason = RemoteFailure | HostedRefusal | "signed_out";

export const HOSTED_REFUSAL_TEXT: Readonly<Record<HostedRefusal, string>> = {
    invalid_request: "ToolForge could not read that request. Update the extension.",
    invalid_name: "That name will not do. Use 1 to 60 characters.",
    invalid_key: "That address is not allowed. Use 3 to 32 letters, digits or hyphens.",
    key_taken: "That address is taken. Choose another, or leave it blank to get one.",
    invalid_document: "That document is not valid JSON.",
    storage_unavailable: "ToolForge cannot store servers right now. Try again later.",
    too_many_servers: "You already have the most servers this tool allows. Delete one first.",
    quota_exhausted: "You have created too many servers in the last hour. Try again later.",
    write_failed: "ToolForge could not save that. Try again.",
    not_owner: "This editor does not own that server.",
    server_limit_reached: "You already have the most servers this tool allows. Delete one first.",
    invalid_spec: "That is not an OpenAPI or Postman document ToolForge can read.",
};

export type HostedServerView = {
    readonly id: string;
    readonly key: string;
    readonly name: string;
    readonly isPaused: boolean;
    readonly access: "OPEN" | "PRIVATE";
    readonly hasAccessToken: boolean;
    readonly shapeCount: number;
    readonly recordCount: number;
    readonly createdAt: string;
    readonly url: string;
};

export type HostedOutcome =
    | {
          readonly ok: true;
          readonly servers: readonly HostedServerView[];
          /** Set once, on the answer to creating a server: it is not stored and cannot be shown again. */
          readonly recoveryKey: string | null;
          /** Set once, on creating or rotating the token of a private server: the value callers send as `X-ToolForge-Key`. */
          readonly accessToken: string | null;
      }
    | {
          readonly ok: false;
          readonly reason: HostedReason;
          readonly summary: string;
          readonly line?: number;
          readonly column?: number;
      };

const serverSchema = z.object({
    id: z.string().max(80),
    key: z.string().max(80),
    name: z.string().max(240),
    isPaused: z.boolean(),
    access: z.enum(["OPEN", "PRIVATE"]),
    hasAccessToken: z.boolean(),
    shapeCount: z.number().int().nonnegative(),
    recordCount: z.number().int().nonnegative(),
    createdAt: z.string().max(40),
    url: z.string().max(400),
});

const answerSchema = z.union([
    z.object({
        ok: z.literal(true),
        servers: z.array(serverSchema).max(50).optional(),
        /** The secrets still worth keeping, on a list. */
        keep: z.array(z.string().max(64)).max(20).optional(),
        server: serverSchema.optional(),
        secret: z.string().max(64).nullish(),
        recoveryKey: z.string().max(80).nullish(),
        accessToken: z.string().max(80).nullish(),
    }),
    z.object({
        ok: z.literal(false),
        reason: z.string().max(60),
        line: z.number().int().optional(),
        column: z.number().int().optional(),
    }),
]);

export type SecretStore = {
    readonly read: (service: HostedService) => Promise<readonly string[]>;
    readonly write: (service: HostedService, secrets: readonly string[]) => Promise<void>;
};

export type HostedDeps = {
    readonly signIn: SignIn;
    readonly baseUrl: () => string;
    readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
    readonly secrets: SecretStore;
    readonly timeoutMs?: number;
};

export type HostedAction =
    | { readonly kind: "list" }
    | {
          readonly kind: "create";
          readonly name: string;
          readonly key: string;
          readonly document: string;
          readonly access: "OPEN" | "PRIVATE";
      }
    | { readonly kind: "remove"; readonly serverId: string }
    | { readonly kind: "rotate"; readonly serverId: string };

function failure(reason: HostedReason, summary: string): HostedOutcome {
    return { ok: false, reason, summary };
}

function isRefusal(reason: string): reason is HostedRefusal {
    return (HOSTED_REFUSALS as readonly string[]).includes(reason);
}

/** A status or a named reason, turned into the one state it is. */
function reasonOf(status: number, named: string): HostedReason {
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

function textOf(reason: HostedReason): string {
    if (reason === "signed_out") {
        return "Sign in with GitHub to use this tool. Nothing was sent.";
    }

    return isRefusal(reason) ? HOSTED_REFUSAL_TEXT[reason] : REMOTE_FAILURE_TEXT[reason];
}

const post = (
    deps: HostedDeps,
    token: string,
    body: Record<string, unknown>,
    signal: AbortSignal | undefined,
) => postExt(deps, "/api/ext/hosted", token, body, answerSchema, signal);

/**
 * One request, and what it leaves behind. After a create or a remove the list is read
 * again, so what the page shows is what the server holds and not what this call
 * guessed. Never throws.
 */
export async function runHosted(
    deps: HostedDeps,
    service: HostedService,
    action: HostedAction,
    signal?: AbortSignal,
): Promise<HostedOutcome> {
    const signedIn = await deps.signIn.token();

    if (!signedIn.ok) {
        return failure(
            "signed_out",
            signedIn.reason === "cancelled"
                ? textOf("signed_out")
                : "GitHub sign-in is not available in this editor.",
        );
    }

    const held = await deps.secrets.read(service);

    const send = async (
        body: Record<string, unknown>,
    ): Promise<
        | {
              readonly ok: true;
              readonly answer: Extract<z.infer<typeof answerSchema>, { ok: true }>;
          }
        | { readonly ok: false; readonly outcome: HostedOutcome }
    > => {
        const result = await post(
            deps,
            signedIn.token,
            { service, secrets: held, ...body },
            signal,
        );

        if (typeof result === "string") {
            return { ok: false, outcome: failure(result, textOf(result)) };
        }

        if (result.answer.ok) {
            return { ok: true, answer: result.answer };
        }

        const reason = reasonOf(result.status, result.answer.reason);

        if (reason === "github_unverified") {
            await deps.signIn.forget();
        }

        return {
            ok: false,
            outcome: {
                ok: false,
                reason,
                summary: textOf(reason),
                ...(result.answer.line === undefined ? {} : { line: result.answer.line }),
                ...(result.answer.column === undefined ? {} : { column: result.answer.column }),
            },
        };
    };

    let recoveryKey: string | null = null;
    let accessToken: string | null = null;
    let secrets = held;

    if (action.kind === "create") {
        const created = await send({
            action: "create",
            name: action.name,
            key: action.key,
            document: action.document,
            access: action.access,
        });

        if (!created.ok) {
            return created.outcome;
        }

        // Kept before anything else happens: if the list that follows fails, the server still exists and
        // losing its secret would orphan it.
        if (created.answer.secret !== undefined && created.answer.secret !== null) {
            secrets = [created.answer.secret, ...held];
            await deps.secrets.write(service, secrets);
        }

        recoveryKey = created.answer.recoveryKey ?? null;
        accessToken = created.answer.accessToken ?? null;
    }

    if (action.kind === "rotate") {
        const rotated = await send({ action: "rotate", serverId: action.serverId });

        if (!rotated.ok) {
            return rotated.outcome;
        }

        accessToken = rotated.answer.accessToken ?? null;
    }

    if (action.kind === "remove") {
        const removed = await send({ action: "remove", serverId: action.serverId });

        if (!removed.ok) {
            return removed.outcome;
        }
    }

    const listed = await post(deps, signedIn.token, { action: "list", service, secrets }, signal);

    if (typeof listed === "string") {
        return failure(listed, textOf(listed));
    }

    if (!listed.answer.ok) {
        const reason = reasonOf(listed.status, listed.answer.reason);

        if (reason === "github_unverified") {
            await deps.signIn.forget();
        }

        return failure(reason, textOf(reason));
    }

    const servers = listed.answer.servers ?? [];

    // What the server could match is what is live; anything else was deleted elsewhere.
    // Without `keep` nothing is known to be dead, so nothing is dropped: a lost secret is a
    // server nobody can delete again.
    if (listed.answer.keep !== undefined) {
        await deps.secrets.write(service, listed.answer.keep);
    }

    return {
        ok: true,
        recoveryKey,
        accessToken,
        servers: servers.map((server) => ({
            id: server.id,
            key: server.key,
            name: server.name,
            isPaused: server.isPaused,
            access: server.access,
            hasAccessToken: server.hasAccessToken,
            shapeCount: server.shapeCount,
            recordCount: server.recordCount,
            createdAt: server.createdAt,
            url: server.url,
        })),
    };
}
