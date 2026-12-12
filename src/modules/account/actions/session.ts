"use server";

import { redirect } from "next/navigation";

import { ACCOUNT_PATH } from "../domain/constants";
import { safeNextPath, withNotice } from "../domain/consent";
import { createGoogleSignInUrl, signOutCurrentSession } from "../repository/session";

/**
 * Starts the Google sign-in, and returns to the page that asked for it.
 *
 * The destination arrives in a hidden field, so it is as untrusted as anything
 * in a request: `safeNextPath` reduces it to one of two known pages, and a form
 * that names anything else goes to the account page instead of somewhere an
 * attacker chose.
 */
export async function startSignIn(formData: FormData): Promise<void> {
    const next = safeNextPath(formData.get("next")) ?? ACCOUNT_PATH;
    const url = await createGoogleSignInUrl(next);

    redirect(url ?? withNotice(next, "sign_in_failed"));
}

/** Ends this browser's session and returns to where the person was. */
export async function signOut(formData: FormData): Promise<void> {
    const next = safeNextPath(formData.get("next")) ?? ACCOUNT_PATH;

    await signOutCurrentSession();

    redirect(next);
}
