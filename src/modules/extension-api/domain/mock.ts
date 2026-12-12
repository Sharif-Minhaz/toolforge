import { createBrowserSecret, hashCredential } from "@/modules/tools/domain/browser-secret";
import { createAccessToken } from "@/modules/tools/domain/access-token";
import { createRecoveryKey, formatRecoveryKey } from "@/modules/tools/domain/recovery-key";
import { checkServerKey } from "@/modules/tools/domain/server-key";
import { checkServerName } from "@/modules/tools/domain/server-name";
import type { RandomBytes } from "@/modules/tools/types";

import type {
    AccessMode,
    HostedCreated,
    HostedFailure,
    HostedListed,
    HostedRequest,
    HostedServer,
} from "./hosted";

/**
 * Mock Server, from the editor: **a mock API from an OpenAPI or Postman document**.
 *
 * The site's studio is a graph editor over workspaces, servers and endpoints; none of that
 * fits a sidebar. What does is the studio's own import — paste a specification, get a server
 * whose every operation answers with the response its schema describes — so that is what
 * this is. Editing is the site's job; the address, the access and the deletion are here.
 *
 * Ownership is the studio's own: a **workspace** holds servers, and a secret proves a
 * workspace. An install holds one workspace, made on its first server and named for the
 * editor; later servers join it, up to the studio's ten. The gates run cheapest first and
 * each refusal keeps its name (rule 28).
 */

export const EDITOR_WORKSPACE_NAME = "VS Code";

export type MockWorkspace = { readonly id: string; readonly secret: string };

export type ImportedMock =
    | { readonly ok: true; readonly server: HostedServer }
    | { readonly ok: false; readonly reason: string };

export type MockPorts = {
    /** Storage *and* the creation limiter: without a salt the studio refuses, so this does. */
    readonly storageReady: () => boolean;
    /** The workspaces these secrets claim, each with the secret that claims it. */
    readonly workspaces: (secrets: readonly string[]) => Promise<readonly MockWorkspace[]>;
    readonly createWorkspace: (input: {
        readonly name: string;
        readonly secret: string;
        readonly recoveryKey: string;
    }) => Promise<string | null>;
    readonly removeWorkspace: (workspaceId: string) => Promise<boolean>;
    readonly serverLimitReached: (workspaceId: string) => Promise<boolean>;
    readonly spendQuota: () => Promise<boolean>;
    readonly importSpec: (input: {
        readonly workspaceId: string;
        readonly name: string;
        readonly key: string | null;
        readonly text: string;
    }) => Promise<ImportedMock>;
    readonly list: (workspaceIds: readonly string[]) => Promise<readonly HostedServer[]>;
    readonly serverWorkspace: (serverId: string) => Promise<string | null>;
    readonly remove: (serverId: string) => Promise<boolean>;
    readonly setAccess: (
        serverId: string,
        data: { readonly access?: AccessMode; readonly accessTokenHash?: string },
    ) => Promise<boolean>;
    readonly random: RandomBytes;
};

type Create = Extract<HostedRequest, { action: "create" }>;

export async function createMock(
    ports: MockPorts,
    input: Create,
): Promise<HostedCreated | HostedFailure> {
    const name = checkServerName(input.name);

    if (!name.ok) {
        return { ok: false, reason: "invalid_name" };
    }

    const wantsKey = input.key.trim().length > 0;
    const key = wantsKey ? checkServerKey(input.key) : null;

    if (key !== null && !key.ok) {
        return { ok: false, reason: "invalid_key" };
    }

    if (input.document.trim().length === 0) {
        return { ok: false, reason: "invalid_spec", problem: "empty" };
    }

    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    const owned: MockWorkspace | null = (await ports.workspaces(input.secrets))[0] ?? null;

    if (owned !== null && (await ports.serverLimitReached(owned.id))) {
        return { ok: false, reason: "server_limit_reached" };
    }

    // Spent before the writes and kept when they fail: a refusal that costs nothing is a free retry loop.
    if (!(await ports.spendQuota())) {
        return { ok: false, reason: "quota_exhausted" };
    }

    let workspaceId: string | null = owned?.id ?? null;
    let secret: string | null = null;
    let recoveryKey: string | null = null;
    let madeWorkspace: string | null = null;

    if (workspaceId === null) {
        const fresh = createBrowserSecret(ports.random);

        secret = fresh;

        const canonical = createRecoveryKey(ports.random);

        workspaceId = await ports.createWorkspace({
            name: EDITOR_WORKSPACE_NAME,
            secret: fresh,
            recoveryKey: canonical,
        });

        if (workspaceId === null) {
            return { ok: false, reason: "write_failed" };
        }

        madeWorkspace = workspaceId;
        recoveryKey = formatRecoveryKey(canonical);
    }

    // What this call made, taken down again if the rest fails, so a failed import leaves nothing the
    // person was never told about.
    const undo = async (): Promise<void> => {
        if (madeWorkspace !== null) {
            await ports.removeWorkspace(madeWorkspace);
        }
    };

    const imported = await ports.importSpec({
        workspaceId,
        name: name.name,
        key: key?.ok === true ? key.key : null,
        text: input.document,
    });

    if (!imported.ok) {
        await undo();

        switch (imported.reason) {
            case "key_taken":
            case "server_limit_reached":
                return { ok: false, reason: imported.reason };
            default:
                return { ok: false, reason: "invalid_spec", problem: imported.reason };
        }
    }

    const accessToken = input.access === "PRIVATE" ? createAccessToken(ports.random) : null;
    const configured = await ports.setAccess(
        imported.server.id,
        accessToken === null
            ? { access: "OPEN" }
            : { accessTokenHash: await hashCredential(accessToken) },
    );

    if (!configured) {
        await ports.remove(imported.server.id);
        await undo();

        return { ok: false, reason: "write_failed" };
    }

    return {
        ok: true,
        server: { ...imported.server, access: input.access, hasAccessToken: accessToken !== null },
        secret,
        recoveryKey,
        accessToken,
    };
}

export async function listMock(
    ports: MockPorts,
    input: Extract<HostedRequest, { action: "list" }>,
): Promise<HostedListed | HostedFailure> {
    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    const workspaces = await ports.workspaces(input.secrets);

    return {
        ok: true,
        servers: await ports.list(workspaces.map((workspace) => workspace.id)),
        keep: workspaces.map((workspace) => workspace.secret),
    };
}

/** The workspace a server is in, if and only if one of these secrets claims it. */
async function ownerOf(
    ports: MockPorts,
    secrets: readonly string[],
    serverId: string,
): Promise<boolean> {
    const workspaceId = await ports.serverWorkspace(serverId);

    if (workspaceId === null) {
        return false;
    }

    return (await ports.workspaces(secrets)).some((workspace) => workspace.id === workspaceId);
}

export async function removeMock(
    ports: MockPorts,
    input: Extract<HostedRequest, { action: "remove" }>,
): Promise<{ readonly ok: true } | HostedFailure> {
    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    if (!(await ownerOf(ports, input.secrets, input.serverId))) {
        return { ok: false, reason: "not_owner" };
    }

    return (await ports.remove(input.serverId))
        ? { ok: true }
        : { ok: false, reason: "write_failed" };
}

export async function rotateMock(
    ports: MockPorts,
    input: Extract<HostedRequest, { action: "rotate" }>,
): Promise<{ readonly ok: true; readonly accessToken: string } | HostedFailure> {
    if (!ports.storageReady()) {
        return { ok: false, reason: "storage_unavailable" };
    }

    if (!(await ownerOf(ports, input.secrets, input.serverId))) {
        return { ok: false, reason: "not_owner" };
    }

    const accessToken = createAccessToken(ports.random);

    return (await ports.setAccess(input.serverId, {
        accessTokenHash: await hashCredential(accessToken),
    }))
        ? { ok: true, accessToken }
        : { ok: false, reason: "write_failed" };
}
