import "server-only";

import { createClient as createAdminClient } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { describeError, logEvent } from "@/modules/observability/domain/logger";

/**
 * The apps a signed-in person has allowed, and the two ways to take that back.
 *
 * Revoking ends the app's ability to refresh its token, so access stops within
 * one access-token lifetime — an hour — rather than at the instant of the
 * click. A bearer JWT is verified from its signature without asking anybody,
 * which is what makes the MCP endpoint fast, and the price is that a token
 * already issued is good until it expires. The `/account` page says so.
 */

export type ConnectedApp = {
    readonly clientId: string;
    readonly name: string;
    readonly scopes: readonly string[];
    readonly grantedAt: Date;
};

export async function listConnectedApps(): Promise<readonly ConnectedApp[] | null> {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.oauth.listGrants();

    if (error !== null || data === null) {
        logEvent("warn", "account.list_grants_failed", {
            detail: error === null ? "empty" : describeError(error),
        });

        return null;
    }

    return data.map((grant) => ({
        clientId: grant.client.id,
        name: grant.client.name,
        scopes: grant.scopes,
        grantedAt: new Date(grant.granted_at),
    }));
}

export async function revokeConnectedApp(clientId: string): Promise<boolean> {
    const supabase = await createClient();
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId });

    if (error !== null) {
        logEvent("warn", "account.revoke_failed", { detail: describeError(error) });

        return false;
    }

    return true;
}

/** Environment variable holding a Supabase *secret* key, for deleting an account. */
export const SUPABASE_SECRET_KEY_ENV = "SUPABASE_SECRET_KEY";

/**
 * Whether this deployment can delete an account.
 *
 * Deleting a user is an administrative call and needs the project's secret key,
 * which nothing else on the site holds. Without it the page says how to ask for
 * deletion rather than offering a button that cannot work.
 */
export function canDeleteAccounts(): boolean {
    return (
        (process.env[SUPABASE_SECRET_KEY_ENV] ?? "").trim().length > 0 &&
        (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().length > 0
    );
}

/**
 * Deletes the signed-in person's own account, and nobody else's.
 *
 * The identifier comes from the session, never from the request: the action
 * that calls this reads the verified user itself and passes it here, so a
 * crafted form cannot name another account. The secret key never leaves this
 * file.
 */
export async function deleteAccount(userId: string): Promise<boolean> {
    if (!canDeleteAccounts()) {
        return false;
    }

    const admin = createAdminClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
        process.env[SUPABASE_SECRET_KEY_ENV] ?? "",
        { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const { error } = await admin.auth.admin.deleteUser(userId);

    if (error !== null) {
        logEvent("error", "account.delete_failed", { detail: describeError(error) });

        return false;
    }

    logEvent("warn", "account.deleted", {});

    return true;
}
