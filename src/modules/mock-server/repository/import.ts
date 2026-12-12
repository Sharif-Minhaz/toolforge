import "server-only";

import type { ImportFormat } from "../domain/import";
import { readOpenApi } from "../domain/openapi";
import { parsePathPattern } from "../domain/path-pattern";
import { readPostman } from "../domain/postman";
import { checkWorkspaceName } from "../domain/workspace-name";
import { MAX_ENDPOINTS_PER_SERVER } from "../domain/constants";
import { cryptoRandomBytes } from "@/modules/tools/domain/random";
import { createServerKey, suggestServerKey } from "@/modules/tools/domain/server-key";

import { insertEndpoint } from "./endpoints";
import { parseImportText } from "./openapi";
import { insertServer, isServerLimitReached } from "./servers";

/**
 * Turning an OpenAPI or Postman document into one server and a row per endpoint, in a workspace the
 * caller has already been shown to own.
 *
 * Lifted out of the import action when the VS Code extension needed the same thing without a cookie:
 * the action proves ownership from the cookie, the extension from the secret it holds, and neither
 * may import the other. Nothing here checks ownership.
 */

export type ImportReport = {
    readonly ok: true;
    readonly serverId: string;
    readonly serverKey: string;
    /** Which notation the document turned out to be, for the report's wording. */
    readonly format: ImportFormat;
    readonly created: number;
    /**
     * How many answer with a body the document itself supplied.
     *
     * The rest answer the placeholder a hand-built route starts on, and the
     * difference is the one thing a Postman import has to say out loud: a
     * collection whose requests were never sent carries no saved responses at
     * all, so every route it produces is a working route with nothing in it.
     * Reported as a count rather than discovered one endpoint at a time.
     */
    readonly examples: number;
    /**
     * How many of those carry a guard over required fields.
     *
     * Reported rather than left to be discovered, because a guard changes what
     * the mock answers: a route that used to reply 200 to anything now replies
     * 400 to a request missing a header. That is the point of it, and it is
     * still a thing the reader should be told in the same breath as the count.
     */
    readonly guarded: number;
    /** Operations the document had that could not be taken, with a reason. */
    readonly skipped: readonly { readonly path: string; readonly reason: string }[];
};

export type ImportResult = ImportReport | { readonly ok: false; readonly reason: string };

export type ImportInput = {
    readonly workspaceId: string;
    readonly name: string;
    /** A chosen address. `null` draws one from the name, falling back to a random one on a collision. */
    readonly key: string | null;
    readonly text: string;
    readonly enforceRequired: boolean;
};

export async function importIntoWorkspace(input: ImportInput): Promise<ImportResult> {
    const document = await parseImportText(input.text);

    if (!document.ok) {
        return { ok: false, reason: document.reason };
    }

    const options = { enforceRequired: input.enforceRequired };
    const read =
        document.format === "postman"
            ? readPostman(document.document, options)
            : readOpenApi(document.document, options);

    if (read.endpoints.length === 0) {
        return { ok: false, reason: "no_operations" };
    }

    if (await isServerLimitReached(input.workspaceId)) {
        return { ok: false, reason: "server_limit_reached" };
    }

    const name = checkWorkspaceName(input.name || read.title || "Imported API");

    if (!name.ok) {
        return { ok: false, reason: "invalid_name" };
    }

    const drawn =
        suggestServerKey(name.name) === ""
            ? createServerKey(cryptoRandomBytes)
            : suggestServerKey(name.name);
    const created = await insertServer({
        workspaceId: input.workspaceId,
        key: input.key ?? drawn,
        name: name.name,
    });

    // A key somebody chose is theirs to change. One drawn from the title may already be taken by
    // another workspace, so a collision falls back to a random one rather than failing an import
    // somebody just waited for.
    const server =
        created.ok || input.key !== null
            ? created
            : await insertServer({
                  workspaceId: input.workspaceId,
                  key: createServerKey(cryptoRandomBytes),
                  name: name.name,
              });

    if (!server.ok) {
        return { ok: false, reason: server.reason };
    }

    const skipped = [...read.skipped];
    let inserted = 0;
    let guarded = 0;
    let examples = 0;

    for (const endpoint of read.endpoints.slice(0, MAX_ENDPOINTS_PER_SERVER)) {
        const pattern = parsePathPattern(endpoint.path);

        if (!pattern.ok) {
            skipped.push({ path: endpoint.path, reason: pattern.reason });
            continue;
        }

        const result = await insertEndpoint({
            serverId: server.server.id,
            collectionId: null,
            name: endpoint.name,
            method: endpoint.method,
            parsed: pattern.parsed,
            // The whole document the reader built: the response shaped from the schema, the declared
            // request shape on the entry node, and the guard when the operation marks anything required.
            graph: endpoint.graph,
        });

        if (!result.ok) {
            // Recorded rather than rolled back: 397 working endpoints and a list beats an error and nothing.
            skipped.push({ path: endpoint.path, reason: result.reason });
            continue;
        }

        inserted += 1;

        if (endpoint.required.length > 0) {
            guarded += 1;
        }

        if (endpoint.fromExample) {
            examples += 1;
        }
    }

    return {
        ok: true,
        serverId: server.server.id,
        serverKey: server.server.key,
        format: document.format,
        created: inserted,
        examples,
        guarded,
        skipped,
    };
}
