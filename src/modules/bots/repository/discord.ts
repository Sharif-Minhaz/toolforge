import "server-only";

import { logEvent } from "@/modules/observability/domain/logger";

import { interactionSchema, verifyDiscordRequest } from "../domain/discord";
import { handleDiscordInteraction, type DiscordPorts } from "../domain/discord-handler";
import { runOperation } from "../domain/run";
import { discordConfig } from "./config";
import { createDiscordApi } from "./discord-api";
import { spendBotCounters } from "./quota";

/**
 * Discord's interactions endpoint, in the order that matters.
 *
 * 1. **Verify before parsing.** The Ed25519 signature is checked over the raw
 *    bytes, so an unauthenticated caller reaches no parser. A bad signature is
 *    401 — which Discord itself tests for when the URL is saved, by sending one
 *    deliberately wrong request along with a signed `PING`.
 * 2. **Bound the body.**
 * 3. **Answer within three seconds**, with the slow part returned as `work` and
 *    run by the route after the response (`after()`), still inside the
 *    function's `maxDuration`.
 *
 * Only a missing configuration and a failed signature are not 200: a thrown
 * handler answers with a short ephemeral message rather than a timeout, because
 * Discord shows "The application did not respond" for anything slower.
 */

const MAX_BODY_BYTES = 256 * 1024;

export async function handleDiscordWebhook(
    request: Request,
    after: (task: () => Promise<void>) => void,
): Promise<Response> {
    const config = discordConfig();

    if (config === null) {
        return new Response(null, { status: 503 });
    }

    const declared = Number(request.headers.get("content-length") ?? "0");

    if (declared > MAX_BODY_BYTES) {
        return new Response(null, { status: 413 });
    }

    const body = await request.text();

    if (body.length > MAX_BODY_BYTES) {
        return new Response(null, { status: 413 });
    }

    const valid = await verifyDiscordRequest({
        publicKey: config.publicKey,
        signature: request.headers.get("x-signature-ed25519"),
        timestamp: request.headers.get("x-signature-timestamp"),
        body,
        now: new Date(),
    });

    if (!valid) {
        return new Response("invalid request signature", { status: 401 });
    }

    let json: unknown;

    try {
        json = JSON.parse(body);
    } catch {
        return new Response(null, { status: 400 });
    }

    const parsed = interactionSchema.safeParse(json);

    if (!parsed.success) {
        return new Response(null, { status: 400 });
    }

    const ports: DiscordPorts = {
        api: createDiscordApi(),
        run: (operation, personId, args) =>
            runOperation(
                { spend: spendBotCounters, now: () => new Date() },
                { platform: "discord", personId, operation, args },
            ),
    };

    try {
        const handled = await handleDiscordInteraction(parsed.data, ports);

        if (handled.work !== undefined) {
            const work = handled.work;

            after(async () => {
                await work().catch(() => {
                    // The reason is not logged: an exception here may carry the person's text.
                    logEvent("error", "bots.discord_work_failed", {});
                });
            });
        }

        return Response.json(handled.response, { headers: { "cache-control": "no-store" } });
    } catch {
        logEvent("error", "bots.discord_failed", {});

        return Response.json(
            { type: 4, data: { content: "Something went wrong.", flags: 64 } },
            { headers: { "cache-control": "no-store" } },
        );
    }
}
