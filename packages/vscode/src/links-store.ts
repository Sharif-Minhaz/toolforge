import type * as vscode from "vscode";
import { z } from "zod";

import type { TokenStore } from "./core/links";

/**
 * The edit tokens of the short links this install made, in the editor's `SecretStorage` — the same
 * place, and the same total read, as the hosted-server secrets (`hosted-store.ts`).
 */

const KEY = "toolforge.links";
const schema = z.array(z.string().max(80)).max(60);

export function linkTokenStore(storage: vscode.SecretStorage): TokenStore {
    return {
        read: async () => {
            const raw = await storage.get(KEY);

            if (raw === undefined) {
                return [];
            }

            try {
                const parsed = schema.safeParse(JSON.parse(raw));

                return parsed.success ? parsed.data : [];
            } catch {
                return [];
            }
        },
        write: async (tokens) => {
            if (tokens.length === 0) {
                await storage.delete(KEY);

                return;
            }

            await storage.store(KEY, JSON.stringify(tokens));
        },
    };
}
