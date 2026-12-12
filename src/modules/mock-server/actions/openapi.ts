"use server";

import { z } from "zod";

import { describeError, logEvent } from "@/modules/observability/domain/logger";

import { writeOpenApi, type ExportEndpoint } from "../domain/openapi";
import { toJson } from "../domain/value-edit";
import { isMockStorageConfigured } from "../repository/config";
import { importIntoWorkspace, type ImportResult } from "../repository/import";
import { MAX_DOCUMENT_BYTES } from "../repository/openapi";
import { findServerDetail } from "../repository/servers";
import { readWorkspaceSecrets } from "../repository/session";
import { findEndpoint } from "../repository/endpoints";
import { findOwningSecret } from "../repository/workspaces";
import type { JsonValue } from "../types/graph";
import { workspaceIdSchema } from "../validation";

/**
 * Importing an API document, and exporting an OpenAPI one back.
 *
 * Two notations come in — an OpenAPI or Swagger specification, and a Postman
 * collection — and which one arrived is read off the document rather than asked
 * for. Everything after that point is the same: `ImportedDocument` in, one
 * server and a row per endpoint out.
 *
 * The import is chunked in the sense that matters: endpoints are inserted one
 * at a time and a failure on any single one is recorded rather than rolling the
 * batch back. A four-hundred-operation document with three odd paths should
 * produce three hundred and ninety-seven working endpoints and a list of what
 * it could not take — not an error and nothing to show for it.
 */

const importSchema = z.object({
    workspaceId: workspaceIdSchema,
    name: z.string().max(200),
    text: z.string().max(MAX_DOCUMENT_BYTES),
    /**
     * Whether required headers, query keys and body fields become a guard node.
     * Absent means yes — an older client, and the honest reading of a document
     * that marks a field required.
     */
    enforceRequired: z.boolean().optional(),
});

async function ownsWorkspace(workspaceId: string): Promise<boolean> {
    if (!isMockStorageConfigured()) {
        return false;
    }

    try {
        return (await findOwningSecret(await readWorkspaceSecrets(), workspaceId)) !== null;
    } catch (caught) {
        logEvent("error", "mock_server.ownership_check_failed", { error: describeError(caught) });

        return false;
    }
}

export type { ImportReport, ImportResult } from "../repository/import";

export async function importDocument(input: unknown): Promise<ImportResult> {
    const parsed = importSchema.safeParse(input);

    if (!parsed.success) {
        return { ok: false, reason: "invalid_document" };
    }

    if (!(await ownsWorkspace(parsed.data.workspaceId))) {
        return { ok: false, reason: "not_owner" };
    }

    return importIntoWorkspace({
        workspaceId: parsed.data.workspaceId,
        name: parsed.data.name,
        key: null,
        text: parsed.data.text,
        enforceRequired: parsed.data.enforceRequired ?? true,
    });
}

const exportSchema = z.object({
    workspaceId: workspaceIdSchema,
    serverId: z.uuid(),
    baseUrl: z.string().max(512),
});

export type ExportResult =
    | { readonly ok: true; readonly document: string; readonly filename: string }
    | { readonly ok: false; readonly reason: string };

export async function exportOpenApi(input: unknown): Promise<ExportResult> {
    const parsed = exportSchema.safeParse(input);

    if (!parsed.success) {
        return { ok: false, reason: "not_found" };
    }

    if (!(await ownsWorkspace(parsed.data.workspaceId))) {
        return { ok: false, reason: "not_owner" };
    }

    const server = await findServerDetail(parsed.data.workspaceId, parsed.data.serverId);

    if (server === null) {
        return { ok: false, reason: "not_found" };
    }

    const endpoints: ExportEndpoint[] = [];

    for (const summary of server.endpoints) {
        const detail = await findEndpoint(summary.id);

        if (detail === null) {
            continue;
        }

        endpoints.push({
            method: detail.method,
            path: detail.path,
            name: detail.name,
            status: detail.status,
            contentType: detail.contentType,
            // `toJson` returns null for a dynamic tree, and null is the honest
            // example for "this generates a different value every call".
            example: (toJson(detail.body) ?? null) as JsonValue,
        });
    }

    return {
        ok: true,
        filename: `${server.key}-openapi.json`,
        document: JSON.stringify(
            writeOpenApi(server.name, `${parsed.data.baseUrl}/${server.key}`, endpoints),
            null,
            4,
        ),
    };
}
