import "server-only";

import {
    isGraphqlQuotaConfigured,
    isGraphqlStorageConfigured,
} from "@/modules/graphql-server/repository/config";
import { SAMPLE_DOCUMENT as GRAPHQL_SAMPLE } from "@/modules/graphql-server/domain/samples";
import { spendCreateQuota as spendGraphqlQuota } from "@/modules/graphql-server/repository/quota";
import * as graphql from "@/modules/graphql-server/repository/servers";
import { isJsonQuotaConfigured } from "@/modules/json-server/repository/config";
import { SAMPLE_DOCUMENT as JSON_SAMPLE } from "@/modules/json-server/domain/samples";
import { spendCreateQuota as spendJsonQuota } from "@/modules/json-server/repository/quota";
import * as json from "@/modules/json-server/repository/servers";
import { isMockQuotaConfigured } from "@/modules/mock-server/repository/config";
import { importIntoWorkspace } from "@/modules/mock-server/repository/import";
import { spendCreateQuota as spendMockQuota } from "@/modules/mock-server/repository/quota";
import {
    deleteServer as deleteMockServer,
    findServerWorkspace,
    isServerLimitReached,
    listServers as listMockServers,
    updateServer as updateMockServer,
} from "@/modules/mock-server/repository/servers";
import {
    deleteWorkspace,
    findOwningSecret as findWorkspaceOwningSecret,
    insertWorkspace,
    listWorkspacesBySecrets,
} from "@/modules/mock-server/repository/workspaces";
import { cryptoRandomBytes } from "@/modules/tools/domain/random";

import type { MockPorts } from "../domain/mock";
import type { AccessMode, DocumentService, HostedPorts, HostedServer } from "../domain/hosted";

/**
 * The two studios' repositories, behind the one shape `domain/hosted.ts` is
 * written against. Only `repository/` may import Prisma, and this is where the
 * hosted fixtures' own repositories are reached from outside their modules.
 *
 * The creation allowance is the studios' own, keyed on `gh:<id>` instead of an
 * address. The studios hash `<salt>:<service>:create:<key>`, so a GitHub subject
 * can never land in the same row as an address — an address has no `gh:` prefix.
 */

type Summary = {
    readonly id: string;
    readonly key: string;
    readonly name: string;
    readonly isPaused: boolean;
    readonly access: AccessMode;
    readonly hasAccessToken: boolean;
    readonly recordCount: number;
    readonly createdAt: string;
};

function toHosted(summary: Summary, shapeCount: number): HostedServer {
    return {
        id: summary.id,
        key: summary.key,
        name: summary.name,
        isPaused: summary.isPaused,
        access: summary.access,
        hasAccessToken: summary.hasAccessToken,
        shapeCount,
        recordCount: summary.recordCount,
        createdAt: summary.createdAt,
    };
}

export function portsFor(service: DocumentService, githubId: number): HostedPorts {
    const subject = `gh:${githubId}`;

    if (service === "json-server") {
        return {
            storageReady: isJsonQuotaConfigured,
            insert: async (input) => {
                const row = await json.insertServer(input);

                return row === null ? null : toHosted(row, row.resourceCount);
            },
            list: async (secrets) =>
                (await json.listServersBySecrets(secrets)).map((row) =>
                    toHosted(row, row.resourceCount),
                ),
            owning: json.findOwningSecret,
            remove: json.deleteServer,
            setAccess: json.setAccess,
            // The studio's quota function refuses when its limiter cannot run (rule 10).
            spendQuota: async () => (await spendJsonQuota(subject)).ok,
            sampleDocument: JSON_SAMPLE,
            random: cryptoRandomBytes,
        };
    }

    return {
        storageReady: () => isGraphqlStorageConfigured() && isGraphqlQuotaConfigured(),
        insert: async (input) => {
            const row = await graphql.insertServer(input);

            return row === null ? null : toHosted(row, row.typeCount);
        },
        list: async (secrets) =>
            (await graphql.listServersBySecrets(secrets)).map((row) =>
                toHosted(row, row.typeCount),
            ),
        owning: graphql.findOwningSecret,
        remove: graphql.deleteServer,
        setAccess: graphql.setAccess,
        spendQuota: async () => (await spendGraphqlQuota(subject)).ok,
        sampleDocument: GRAPHQL_SAMPLE,
        random: cryptoRandomBytes,
    };
}

/** The Mock Server studio's repositories behind `MockPorts`; the allowance is the studio's own, keyed `gh:<id>`. */
export function mockPortsFor(githubId: number): MockPorts {
    const subject = `gh:${githubId}`;

    return {
        storageReady: isMockQuotaConfigured,
        workspaces: async (secrets) => {
            const rows = await listWorkspacesBySecrets(secrets);
            const owned: { id: string; secret: string }[] = [];

            for (const row of rows) {
                const secret = await findWorkspaceOwningSecret(secrets, row.id);

                if (secret !== null) {
                    owned.push({ id: row.id, secret });
                }
            }

            return owned;
        },
        createWorkspace: async (input) => (await insertWorkspace(input))?.id ?? null,
        removeWorkspace: deleteWorkspace,
        serverLimitReached: isServerLimitReached,
        spendQuota: async () => (await spendMockQuota(subject)).ok,
        importSpec: async (input) => {
            const result = await importIntoWorkspace({ ...input, enforceRequired: true });

            if (!result.ok) {
                return result;
            }

            const server = (await listMockServers(input.workspaceId)).find(
                (row) => row.id === result.serverId,
            );

            return server === undefined
                ? { ok: false, reason: "write_failed" }
                : { ok: true, server: toHostedMock(server) };
        },
        list: async (workspaceIds) => {
            const all = await Promise.all(workspaceIds.map((id) => listMockServers(id)));

            return all.flat().map(toHostedMock);
        },
        serverWorkspace: findServerWorkspace,
        remove: deleteMockServer,
        setAccess: updateMockServer,
        random: cryptoRandomBytes,
    };
}

function toHostedMock(row: {
    readonly id: string;
    readonly key: string;
    readonly name: string;
    readonly isPaused: boolean;
    readonly access: AccessMode;
    readonly hasAccessToken: boolean;
    readonly createdAt: string;
    readonly endpointCount: number;
}): HostedServer {
    return {
        id: row.id,
        key: row.key,
        name: row.name,
        isPaused: row.isPaused,
        access: row.access,
        hasAccessToken: row.hasAccessToken,
        shapeCount: row.endpointCount,
        recordCount: 0,
        createdAt: row.createdAt,
    };
}
