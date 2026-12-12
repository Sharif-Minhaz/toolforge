import { describe, expect, test } from "bun:test";

import { hostedRequestSchema, type HostedServer } from "../domain/hosted";
import { createMock, listMock, removeMock, rotateMock, type MockPorts } from "../domain/mock";

const SECRET = "a".repeat(32);
const WORKSPACE = "w-1";
const SERVER_ID = "0b9f4c8e-5b0a-4c6e-9a43-3d5f5d3b7a10";

function server(key = "petstore"): HostedServer {
    return {
        id: SERVER_ID,
        key,
        name: "Petstore",
        isPaused: false,
        access: "PRIVATE",
        hasAccessToken: false,
        shapeCount: 3,
        recordCount: 0,
        createdAt: "2026-01-01T00:00:00.000Z",
    };
}

function fakeRandom(): (length: number) => Uint8Array {
    let next = 1;

    return (length) => Uint8Array.from({ length }, () => (next += 7) % 256);
}

function ports(overrides: Partial<MockPorts> = {}, owned = true): MockPorts & { calls: string[] } {
    const calls: string[] = [];

    return {
        calls,
        storageReady: () => true,
        workspaces: async () => (owned ? [{ id: WORKSPACE, secret: SECRET }] : []),
        createWorkspace: async () => {
            calls.push("workspace");

            return WORKSPACE;
        },
        removeWorkspace: async () => {
            calls.push("unworkspace");

            return true;
        },
        serverLimitReached: async () => false,
        spendQuota: async () => {
            calls.push("quota");

            return true;
        },
        importSpec: async (input) => {
            calls.push("import");

            return { ok: true, server: server(input.key ?? "petstore") };
        },
        list: async () => [server()],
        serverWorkspace: async () => WORKSPACE,
        remove: async () => {
            calls.push("remove");

            return true;
        },
        setAccess: async () => {
            calls.push("access");

            return true;
        },
        random: fakeRandom(),
        ...overrides,
    };
}

const create = (extra: Record<string, unknown> = {}) =>
    hostedRequestSchema.parse({
        action: "create",
        service: "mock-server",
        name: "Petstore",
        key: "",
        document: '{"openapi":"3.0.0"}',
        secrets: [],
        ...extra,
    }) as Extract<ReturnType<typeof hostedRequestSchema.parse>, { action: "create" }>;

describe("a mock server from a specification", () => {
    test("the first one makes the workspace, and its secret and recovery key come back once", async () => {
        const port = ports({}, false);
        const result = await createMock(port, create());

        expect(result.ok).toBe(true);
        expect(port.calls).toEqual(["quota", "workspace", "import", "access"]);

        if (result.ok) {
            expect(result.secret).toMatch(/^[a-z0-9]{32}$/);
            expect(result.recoveryKey).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
            expect(result.accessToken).toMatch(/^tf_/);
        }
    });

    test("a later one joins the workspace it already owns and makes no new secret", async () => {
        const port = ports();
        const result = await createMock(port, create({ secrets: [SECRET], access: "OPEN" }));

        expect(port.calls).not.toContain("workspace");
        expect(result).toMatchObject({
            ok: true,
            secret: null,
            recoveryKey: null,
            accessToken: null,
        });
    });

    test("cheap refusals come before anything is spent", async () => {
        const port = ports();

        expect(await createMock(port, create({ name: " " }))).toMatchObject({
            reason: "invalid_name",
        });
        expect(await createMock(port, create({ key: "Bad Key!" }))).toMatchObject({
            reason: "invalid_key",
        });
        expect(await createMock(port, create({ document: "  " }))).toMatchObject({
            reason: "invalid_spec",
        });
        expect(await createMock(ports({ storageReady: () => false }), create())).toMatchObject({
            reason: "storage_unavailable",
        });
        expect(
            await createMock(ports({ serverLimitReached: async () => true }), create()),
        ).toMatchObject({ reason: "server_limit_reached" });
        expect(port.calls).toEqual([]);
    });

    test("a spent allowance writes nothing", async () => {
        const port = ports({ spendQuota: async () => false });

        expect(await createMock(port, create())).toMatchObject({ reason: "quota_exhausted" });
        expect(port.calls).toEqual([]);
    });

    test("an import that fails takes down the workspace it made, and only that", async () => {
        const made = ports(
            { importSpec: async () => ({ ok: false, reason: "no_operations" }) },
            false,
        );
        const joined = ports({ importSpec: async () => ({ ok: false, reason: "no_operations" }) });

        expect(await createMock(made, create())).toMatchObject({
            ok: false,
            reason: "invalid_spec",
            problem: "no_operations",
        });
        expect(made.calls).toContain("unworkspace");

        await createMock(joined, create());
        expect(joined.calls).not.toContain("unworkspace");
    });

    test("a chosen address that is taken is the person's to change", async () => {
        const result = await createMock(
            ports({ importSpec: async () => ({ ok: false, reason: "key_taken" }) }),
            create({ key: "petstore" }),
        );

        expect(result).toMatchObject({ ok: false, reason: "key_taken" });
    });

    test("an access write that fails takes the server down rather than leaving it private with no key", async () => {
        const port = ports({ setAccess: async () => false }, false);
        const result = await createMock(port, create());

        expect(result).toMatchObject({ ok: false, reason: "write_failed" });
        expect(port.calls).toContain("remove");
        expect(port.calls).toContain("unworkspace");
    });
});

describe("listing, removing and rotating", () => {
    const request = (action: string) =>
        hostedRequestSchema.parse({
            action,
            service: "mock-server",
            serverId: SERVER_ID,
            secrets: [SECRET],
        }) as never;

    test("a list keeps the secrets of the workspaces that still exist", async () => {
        const result = await listMock(ports(), request("list"));

        expect(result).toMatchObject({ ok: true, keep: [SECRET] });
        expect(await listMock(ports({}, false), request("list"))).toMatchObject({ keep: [] });
    });

    test("only the owner of the workspace a server is in can remove or rotate it", async () => {
        const stranger = ports({ serverWorkspace: async () => "someone-else" });
        const owner = ports();

        expect(await removeMock(stranger, request("remove"))).toMatchObject({
            reason: "not_owner",
        });
        expect(await rotateMock(stranger, request("rotate"))).toMatchObject({
            reason: "not_owner",
        });
        expect(stranger.calls).toEqual([]);
        expect(await removeMock(owner, request("remove"))).toEqual({ ok: true });
        expect(await rotateMock(owner, request("rotate"))).toMatchObject({ ok: true });
    });

    test("a server that does not exist is not owned", async () => {
        const gone = ports({ serverWorkspace: async () => null });

        expect(await removeMock(gone, request("remove"))).toMatchObject({ reason: "not_owner" });
    });
});
