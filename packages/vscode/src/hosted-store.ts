import type * as vscode from "vscode";
import { z } from "zod";

import type { SecretStore } from "./core/hosted";
import type { HostedService } from "./core/hosted-services";

/**
 * The secrets that prove which hosted servers this install owns, in the editor's own
 * `SecretStorage` — encrypted by the OS keychain, never written to settings or to the
 * tree. One entry per service, a JSON array of at most a handful of strings.
 *
 * A read is total: a missing, hand-edited or garbled entry is an empty list, never an
 * exception, so a bad value costs the list and not the editor.
 */

const secretsSchema = z.array(z.string().max(64)).max(20);

export function keyFor(service: HostedService): string {
    return `toolforge.hosted.${service}`;
}

export function hostedSecretStore(storage: vscode.SecretStorage): SecretStore {
    return {
        read: async (service) => {
            const raw = await storage.get(keyFor(service));

            if (raw === undefined) {
                return [];
            }

            try {
                const parsed = secretsSchema.safeParse(JSON.parse(raw));

                return parsed.success ? parsed.data : [];
            } catch {
                return [];
            }
        },
        write: async (service, secrets) => {
            if (secrets.length === 0) {
                await storage.delete(keyFor(service));

                return;
            }

            await storage.store(keyFor(service), JSON.stringify(secrets));
        },
    };
}
