import "server-only";

import { describeError, logEvent } from "@/modules/observability/domain/logger";

import {
    createLink,
    LINK_STATUS,
    linkRequestSchema,
    listLinks,
    updateLink,
    type LinkFailure,
    type LinkPorts,
} from "../domain/links";
import { authenticate, readBody, reply } from "./gate";
import { linkPortsFor } from "./links";

/**
 * `POST /api/ext/links` — the extension's door to the URL shortener. Authenticated by `gate.ts`,
 * metered by `links.ts`; see `domain/links.ts` for why.
 */

function refuse(failure: LinkFailure): Response {
    return reply(failure, LINK_STATUS[failure.reason]);
}

export async function handleLinkRequest(
    request: Request,
    makePorts: (githubId: number, address: string, host: string | null) => LinkPorts = linkPortsFor,
): Promise<Response> {
    const caller = await authenticate(request);

    if (!caller.ok) {
        return caller.response;
    }

    const parsed = linkRequestSchema.safeParse(await readBody(request));

    if (!parsed.success) {
        return refuse({ ok: false, reason: "invalid_request" });
    }

    const input = parsed.data;
    const ports = makePorts(caller.githubId, caller.address, request.headers.get("host"));

    try {
        switch (input.action) {
            case "create": {
                const result = await createLink(ports, input);

                return result.ok ? reply(result, 200) : refuse(result);
            }
            case "list": {
                const result = await listLinks(ports, input);

                return result.ok ? reply(result, 200) : refuse(result);
            }
            case "update": {
                const result = await updateLink(ports, input);

                return result.ok ? reply(result, 200) : refuse(result);
            }
        }
    } catch (caught) {
        logEvent("error", "extension_api.links_failed", { error: describeError(caught) });

        return refuse({ ok: false, reason: "write_failed" });
    }
}
