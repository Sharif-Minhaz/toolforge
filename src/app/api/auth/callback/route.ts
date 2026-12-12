import { NextResponse } from "next/server";

import { ACCOUNT_PATH } from "@/modules/account/domain/constants";
import { safeNextPath, withNotice } from "@/modules/account/domain/consent";
import { exchangeSignInCode } from "@/modules/account/repository/session";
import { absoluteUrl } from "@/modules/seo/domain/site";

/**
 * Where Google's sign-in returns to, via the auth server.
 *
 * A Route Handler because the caller is somebody else's redirect: the browser
 * arrives here from the auth server carrying a one-time `code`, and what it needs
 * is a session cookie and a `302`, which a page cannot set. It is the only
 * Route Handler of the sign-in flow; everything the person clicks is a Server
 * Action.
 *
 * `next` is reduced to one of two known pages by `safeNextPath`, so this cannot
 * be used to bounce somebody to an address of an attacker's choosing, and the
 * redirect is built against the site's own origin rather than the request's.
 * A missing or refused code lands back on the same page with a notice, never on
 * an error screen of ours.
 */
export async function GET(request: Request): Promise<Response> {
    const { searchParams } = new URL(request.url);
    const next = safeNextPath(searchParams.get("next")) ?? ACCOUNT_PATH;
    const code = searchParams.get("code");

    const signedIn = code !== null && code.length > 0 && (await exchangeSignInCode(code));

    return NextResponse.redirect(
        absoluteUrl(signedIn ? next : withNotice(next, "sign_in_failed")),
        {
            status: 303,
            headers: { "cache-control": "no-store" },
        },
    );
}
