"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { parseAuthorizationId, withNotice } from "../domain/consent";
import { decideAuthorization } from "../repository/consent";

const DecisionForm = z.object({
    authorization_id: z.string().transform((value) => parseAuthorizationId(value)),
    decision: z.enum(["approve", "deny"]),
});

/**
 * Records the person's answer to an app's request for access, then sends the
 * browser back to the app with the result.
 *
 * The auth server authorises this call itself from the session's own token — an
 * id that belongs to somebody else's session is refused there — so what this
 * function adds is validation: the id is checked before it is placed in a path,
 * and a form that is not exactly an approve or a deny does nothing.
 */
export async function decideConsent(formData: FormData): Promise<void> {
    const parsed = DecisionForm.safeParse({
        authorization_id: formData.get("authorization_id"),
        decision: formData.get("decision"),
    });

    if (!parsed.success || parsed.data.authorization_id === null) {
        redirect("/");
    }

    const { authorization_id: id, decision } = parsed.data;

    const destination = await decideAuthorization(id, decision);

    redirect(destination ?? withNotice(`/oauth/consent?authorization_id=${id}`, "decision_failed"));
}
