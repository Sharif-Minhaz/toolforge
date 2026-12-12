"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { parseAuthorizationId, withNotice } from "../domain/consent";
import { deleteAccount, revokeConnectedApp } from "../repository/grants";
import { readSignedInUser, signOutCurrentSession } from "../repository/session";

const RevokeForm = z.object({
    client_id: z.string().transform((value) => parseAuthorizationId(value)),
});

/** Takes an app's access away. It stops being able to refresh its token at once. */
export async function revokeApp(formData: FormData): Promise<void> {
    const parsed = RevokeForm.safeParse({ client_id: formData.get("client_id") });

    if (!parsed.success || parsed.data.client_id === null) {
        redirect("/account");
    }

    // Only a signed-in person can revoke, and only their own grant: the auth
    // server scopes the call to the session's user.
    const user = await readSignedInUser();

    if (user === null) {
        redirect("/account");
    }

    const revoked = await revokeConnectedApp(parsed.data.client_id);

    redirect(revoked ? "/account" : withNotice("/account", "revoke_failed"));
}

const DeleteForm = z.object({ confirm: z.literal("yes") });

/**
 * Deletes the signed-in person's account.
 *
 * The identifier is taken from the verified session and never from the form, so
 * the only account this can delete is the caller's own. The confirmation box is
 * required server-side too: a form posted without it does nothing.
 */
export async function deleteOwnAccount(formData: FormData): Promise<void> {
    if (!DeleteForm.safeParse({ confirm: formData.get("confirm") }).success) {
        redirect("/account");
    }

    const user = await readSignedInUser();

    if (user === null) {
        redirect("/account");
    }

    const deleted = await deleteAccount(user.id);

    if (!deleted) {
        redirect(withNotice("/account", "revoke_failed"));
    }

    await signOutCurrentSession();

    redirect("/account?deleted=1");
}
