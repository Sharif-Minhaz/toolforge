import "server-only";

import { GRAPHQL_SERVICE } from "@/modules/graphql-server/domain/constants";
import { JSON_SERVICE } from "@/modules/json-server/domain/constants";
import { MOCK_SERVICE } from "@/modules/mock-server/domain/constants";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { serviceBase, type PublicService } from "@/modules/tools/domain/service-hosts";

import {
    createHosted,
    DOCUMENT_SERVICES,
    HOSTED_STATUS,
    hostedRequestSchema,
    listHosted,
    removeHosted,
    rotateHosted,
    type DocumentService,
    type HostedFailure,
    type HostedPorts,
    type HostedRequest,
    type HostedServer,
    type HostedService,
} from "../domain/hosted";
import { createMock, listMock, removeMock, rotateMock, type MockPorts } from "../domain/mock";
import { authenticate, readBody, reply } from "./gate";
import { mockPortsFor, portsFor } from "./hosted";

/**
 * `POST /api/ext/hosted` — the extension's door to the hosted fixtures.
 *
 * A Route Handler because the caller is not our UI (rule 22). One endpoint with an `action`
 * rather than one per verb, so there is one place a request is authenticated (`gate.ts`).
 */

const SERVICES: Readonly<Record<HostedService, PublicService>> = {
    "json-server": JSON_SERVICE,
    "graphql-server": GRAPHQL_SERVICE,
    "mock-server": MOCK_SERVICE,
};

function refuse(failure: HostedFailure): Response {
    return reply(failure, HOSTED_STATUS[failure.reason]);
}

function withUrl<T extends HostedServer>(service: HostedService, origin: string, server: T) {
    return { ...server, url: `${serviceBase(SERVICES[service], origin, null)}/${server.key}` };
}

function isDocumentService(service: HostedService): service is DocumentService {
    return (DOCUMENT_SERVICES as readonly string[]).includes(service);
}

export type HostedDeps = {
    readonly documentPorts: (service: DocumentService, githubId: number) => HostedPorts;
    readonly mockPorts: (githubId: number) => MockPorts;
};

export async function handleHostedRequest(
    request: Request,
    deps: HostedDeps = { documentPorts: portsFor, mockPorts: mockPortsFor },
): Promise<Response> {
    const caller = await authenticate(request);

    if (!caller.ok) {
        return caller.response;
    }

    const parsed = hostedRequestSchema.safeParse(await readBody(request));

    if (!parsed.success) {
        return refuse({ ok: false, reason: "invalid_request" });
    }

    const input: HostedRequest = parsed.data;
    const origin = new URL(request.url).origin;
    const url = <T extends HostedServer>(server: T) => withUrl(input.service, origin, server);

    try {
        // Mock Server is a workspace of imported endpoints; the others are one document each.
        if (!isDocumentService(input.service)) {
            const ports = deps.mockPorts(caller.githubId);

            switch (input.action) {
                case "create": {
                    const result = await createMock(ports, input);

                    return result.ok
                        ? reply({ ...result, server: url(result.server) }, 200)
                        : refuse(result);
                }
                case "list": {
                    const result = await listMock(ports, input);

                    return result.ok
                        ? reply({ ...result, servers: result.servers.map(url) }, 200)
                        : refuse(result);
                }
                case "remove": {
                    const result = await removeMock(ports, input);

                    return result.ok ? reply({ ok: true }, 200) : refuse(result);
                }
                case "rotate": {
                    const result = await rotateMock(ports, input);

                    return result.ok ? reply(result, 200) : refuse(result);
                }
            }
        }

        const ports = deps.documentPorts(input.service, caller.githubId);

        switch (input.action) {
            case "create": {
                const result = await createHosted(ports, input);

                return result.ok
                    ? reply({ ...result, server: url(result.server) }, 200)
                    : refuse(result);
            }
            case "list": {
                const result = await listHosted(ports, input);

                return result.ok
                    ? reply({ ...result, servers: result.servers.map(url) }, 200)
                    : refuse(result);
            }
            case "remove": {
                const result = await removeHosted(ports, input);

                return result.ok ? reply({ ok: true }, 200) : refuse(result);
            }
            case "rotate": {
                const result = await rotateHosted(ports, input);

                return result.ok ? reply(result, 200) : refuse(result);
            }
        }
    } catch (caught) {
        logEvent("error", "extension_api.failed", { error: describeError(caught) });

        return refuse({ ok: false, reason: "write_failed" });
    }
}
