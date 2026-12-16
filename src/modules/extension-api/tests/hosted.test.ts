import { describe, expect, test } from "bun:test";

import {
    createHosted,
    HOSTED_REFUSALS,
    HOSTED_STATUS,
    hostedRequestSchema,
    hostedUrl,
    listHosted,
    MAX_HOSTED_PER_SERVICE,
    removeHosted,
    type HostedPorts,
    type HostedServer,
} from "../domain/hosted";

const SECRET = "a".repeat(32);
const OTHER = "b".repeat(32);
const ID = "0b9f4c8e-5b0a-4c6e-9a43-3d5f5d3b7a10";

function server(key: string): HostedServer {
    return {
        id: ID,
        key,
        name: "Payments",
        isPaused: false,
        access: "PRIVATE" as const,
        hasAccessToken: true,
        shapeCount: 2,
        recordCount: 4,
        createdAt: "2026-01-01T00:00:00.000Z",
    };
}

/** A counter-based source of bytes, so keys and secrets are repeatable. */
function fakeRandom(): (length: number) => Uint8Array {
    let next = 1;

    return (length) => Uint8Array.from({ length }, () => (next += 7) % 256);
}

function ports(overrides: Partial<HostedPorts> = {}): HostedPorts & { calls: string[] } {
    const calls: string[] = [];

    return {
        calls,
        storageReady: () => true,
        insert: async (input) => {
            calls.push(`insert:${input.key}`);

            return server(input.key);
        },
        list: async (secrets) => {
            calls.push(`list:${secrets.length}`);

            return secrets.length === 0 ? [] : [server("mine")];
        },
        owning: async (secrets) => (secrets.includes(SECRET) ? SECRET : null),
        remove: async () => {
            calls.push("remove");

            return true;
        },
        setAccess: async () => {
            calls.push("access");

            return true;
        },
        spendQuota: async () => {
            calls.push("quota");

            return true;
        },
        sampleDocument: '{"posts":[{"id":"1","title":"Hi"}]}',
        random: fakeRandom(),
        ...overrides,
    };
}

const create = (extra: Record<string, unknown> = {}) =>
    hostedRequestSchema.parse({
        action: "create",
        service: "json-server",
        name: "Payments API",
        key: "",
        document: "",
        secrets: [],
        ...extra,
    }) as Extract<ReturnType<typeof hostedRequestSchema.parse>, { action: "create" }>;

describe("creating a hosted server", () => {
    test("a blank document seeds the sample and a blank key is drawn from the name", async () => {
        const port = ports();
        const result = await createHosted(port, create());

        expect(result.ok).toBe(true);

        if (result.ok) {
            expect(result.server.key).toMatch(/^[a-z0-9-]+$/);
            expect(result.secret).toMatch(/^[a-z0-9]{32}$/);
            // Shown once, in the grouped form a person can write down.
            expect(result.recoveryKey).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
        }
    });

    test("the gates run cheapest first and the quota is spent last", async () => {
        const port = ports();

        await createHosted(port, create({ document: '{"a":[{"id":"1"}]}' }));

        expect(port.calls[0]).toBe("quota");
        expect(port.calls[1]?.startsWith("insert:")).toBe(true);
    });

    test("a bad name, key or document is refused before anything is spent", async () => {
        const port = ports();
        const name = await createHosted(port, create({ name: "   " }));
        const key = await createHosted(port, create({ key: "Not A Key!" }));
        const document = await createHosted(port, create({ document: '{"posts": [,]}' }));

        expect(name).toMatchObject({ ok: false, reason: "invalid_name" });
        expect(key).toMatchObject({ ok: false, reason: "invalid_key" });
        expect(document).toMatchObject({ ok: false, reason: "invalid_document" });
        expect(port.calls).toEqual([]);
    });

    test("an unparseable document says where it stopped", async () => {
        const result = await createHosted(ports(), create({ document: '{\n  "a": [1,\n  }' }));

        expect(result).toMatchObject({ ok: false, reason: "invalid_document" });
        expect(result.ok === false && result.line).toBeGreaterThan(0);
    });

    test("no storage, a full install and a spent allowance are three different refusals", async () => {
        const none = await createHosted(ports({ storageReady: () => false }), create());
        const full = await createHosted(
            ports(),
            create({
                secrets: Array.from({ length: MAX_HOSTED_PER_SERVICE }, () => SECRET),
            }),
        );
        const spentPort = ports({ spendQuota: async () => false });
        const spent = await createHosted(spentPort, create());

        expect(none).toMatchObject({ ok: false, reason: "storage_unavailable" });
        expect(full).toMatchObject({ ok: false, reason: "too_many_servers" });
        expect(spent).toMatchObject({ ok: false, reason: "quota_exhausted" });
        // A refused allowance writes nothing.
        expect(spentPort.calls).not.toContain("insert");
    });

    test("a key that was chosen and is taken is the person's to change", async () => {
        const result = await createHosted(
            ports({ insert: async () => null }),
            create({ key: "payments" }),
        );

        expect(result).toMatchObject({ ok: false, reason: "key_taken" });
    });

    test("a key that was drawn and collided is redrawn once, then fails as a write", async () => {
        let attempts = 0;
        const collides = ports({
            insert: async (input) => {
                attempts += 1;

                return attempts === 1 ? null : server(input.key);
            },
        });
        const redrawn = await createHosted(collides, create());
        const never = await createHosted(ports({ insert: async () => null }), create());

        expect(redrawn.ok).toBe(true);
        expect(attempts).toBe(2);
        expect(never).toMatchObject({ ok: false, reason: "write_failed" });
    });

    test("the allowance is kept when the write fails", async () => {
        const port = ports({ insert: async () => null });

        await createHosted(port, create());

        expect(port.calls).toEqual(["quota"]);
    });
});

describe("listing and removing", () => {
    test("a list is what the held secrets match, and nothing without any", async () => {
        const empty = await listHosted(
            ports(),
            hostedRequestSchema.parse({
                action: "list",
                service: "graphql-server",
                secrets: [],
            }) as never,
        );
        const mine = await listHosted(
            ports(),
            hostedRequestSchema.parse({
                action: "list",
                service: "graphql-server",
                secrets: [SECRET],
            }) as never,
        );

        expect(empty).toEqual({ ok: true, servers: [], keep: [] });
        expect(mine.ok && mine.servers).toHaveLength(1);
        // The secrets still worth keeping, so the extension drops the ones whose server is gone.
        expect(mine.ok && mine.keep).toEqual([SECRET]);
    });

    test("only the holder of a matching secret can remove a server", async () => {
        const request = (secrets: string[]) =>
            hostedRequestSchema.parse({
                action: "remove",
                service: "json-server",
                serverId: ID,
                secrets,
            }) as never;
        const port = ports();

        expect(await removeHosted(port, request([OTHER]))).toMatchObject({
            ok: false,
            reason: "not_owner",
        });
        expect(await removeHosted(port, request([]))).toMatchObject({
            ok: false,
            reason: "not_owner",
        });
        expect(port.calls).not.toContain("remove");
        expect(await removeHosted(port, request([SECRET]))).toEqual({ ok: true });
        expect(port.calls).toContain("remove");
    });

    test("a removal that did not write is a write failure, not success", async () => {
        const result = await removeHosted(
            ports({ remove: async () => false }),
            hostedRequestSchema.parse({
                action: "remove",
                service: "json-server",
                serverId: ID,
                secrets: [SECRET],
            }) as never,
        );

        expect(result).toMatchObject({ ok: false, reason: "write_failed" });
    });
});

describe("the request's shape", () => {
    test("an unknown service, action or id is refused at the edge", () => {
        const bad = [
            {
                action: "create",
                service: "redis-server",
                name: "x",
                key: "",
                document: "",
                secrets: [],
            },
            { action: "wipe", service: "json-server" },
            { action: "remove", service: "json-server", serverId: "not-a-uuid", secrets: [] },
            { action: "list", service: "json-server", secrets: Array(6).fill(SECRET) },
            { action: "list", service: "json-server" },
        ];

        for (const body of bad) {
            expect(hostedRequestSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
        }
    });

    test("a secret that is not shaped like one is dropped, never trusted", () => {
        const parsed = hostedRequestSchema.parse({
            action: "list",
            service: "json-server",
            secrets: ["short", SECRET, "x".repeat(40)],
        });

        expect(parsed.action === "list" && parsed.secrets).toEqual([SECRET]);
    });

    test("every refusal has an HTTP status that says what class it is", () => {
        for (const reason of HOSTED_REFUSALS) {
            expect(HOSTED_STATUS[reason], reason).toBeGreaterThanOrEqual(400);
        }

        expect(HOSTED_STATUS.quota_exhausted).toBe(429);
        expect(HOSTED_STATUS.not_owner).toBe(403);
        expect(HOSTED_STATUS.storage_unavailable).toBe(503);
    });
});

describe("hostedUrl", () => {
    const SITE = "https://tools.example.com";

    test.each([
        ["json-server", "https://json.example.com/abc"],
        ["graphql-server", "https://gql.example.com/abc"],
        ["mock-server", "https://mock.example.com/abc"],
    ] as const)("%s answers on its own subdomain, as the site shows it", (service, expected) => {
        expect(hostedUrl(service, "abc", SITE, "tools.example.com", "example.com")).toBe(expected);
    });

    test("falls back to the path where no subdomain can answer", () => {
        expect(
            hostedUrl(
                "json-server",
                "abc",
                "http://localhost:3000",
                "localhost:3000",
                "example.com",
            ),
        ).toBe("http://localhost:3000/j/abc");
        expect(hostedUrl("json-server", "abc", SITE, "tools.example.com", null)).toBe(
            `${SITE}/j/abc`,
        );
    });
});
