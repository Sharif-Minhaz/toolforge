import { IconShieldCheck } from "@tabler/icons-react";
import { getTranslations } from "next-intl/server";

import { MCP_RATE_LIMIT_PER_ACCOUNT } from "@/modules/mcp/domain/rate-limit";

import { decideConsent } from "../actions/consent";
import { describeRedirect, describeScopes, displayClientName } from "../domain/consent";
import { CONSENT_PATH } from "../domain/constants";
import type { PendingAuthorization } from "../repository/consent";
import { SignOutForm } from "./sign-out-form";
import { SubmitButton } from "./submit-button";

/**
 * The question an app is asking, and the evidence to answer it.
 *
 * The name is whatever the app registered, so it is printed but not believed:
 * the line under the buttons names the address the result will be delivered to,
 * which an app cannot dress up, and tells the reader to continue only if they
 * started this from there. No logo is loaded, for the same reason — an image URL
 * is an app's own and fetching it would tell a stranger's server that somebody
 * opened this page.
 */
export async function ConsentCard({ authorization }: { authorization: PendingAuthorization }) {
    const t = await getTranslations("oauth.consent.request");

    const app = displayClientName(authorization.clientName, t("unknownApp"));
    const host = describeRedirect(authorization.redirectUri);
    const scopes = describeScopes(authorization.scope);

    return (
        <section
            aria-labelledby="consent-title"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-2xl p-4 ring-1 ring-inset sm:gap-5 sm:p-7"
        >
            <div className="flex flex-col gap-2">
                <span className="bg-primary/12 text-primary flex size-9 items-center justify-center rounded-xl">
                    <IconShieldCheck className="size-4.5" stroke={1.8} aria-hidden="true" />
                </span>
                <h1 id="consent-title" className="text-xl font-semibold tracking-tight">
                    {t("title", { app })}
                </h1>
                <p className="text-muted-foreground text-[0.875rem] leading-relaxed">
                    {t("intro", { app })}
                </p>
            </div>

            <ul className="flex flex-col gap-2 text-[0.875rem] leading-relaxed">
                <li className="flex gap-2">
                    <span aria-hidden="true">•</span>
                    <span>{t("canTools")}</span>
                </li>
                <li className="flex gap-2">
                    <span aria-hidden="true">•</span>
                    <span>{t("canLimit", { limit: MCP_RATE_LIMIT_PER_ACCOUNT })}</span>
                </li>
                <li className="text-muted-foreground flex gap-2">
                    <span aria-hidden="true">•</span>
                    <span>{t("cannot")}</span>
                </li>
            </ul>

            {scopes.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                    <h2 className="text-muted-foreground text-xs font-medium">
                        {t("scopesTitle")}
                    </h2>
                    <ul className="flex flex-wrap gap-1.5">
                        {scopes.map((line) => (
                            <li
                                key={"scope" in line ? line.scope : line.raw}
                                className="bg-muted text-muted-foreground rounded-md px-2 py-1 text-xs"
                            >
                                {"scope" in line ? t(`scopes.${line.scope}`) : line.raw}
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}

            <form action={decideConsent} className="flex flex-col gap-3">
                <input
                    type="hidden"
                    name="authorization_id"
                    value={authorization.authorizationId}
                />

                <div className="flex flex-wrap gap-2">
                    <SubmitButton
                        name="decision"
                        value="approve"
                        pendingLabel={t("working")}
                        className="flex-1 sm:flex-none"
                    >
                        {t("allow")}
                    </SubmitButton>
                    <SubmitButton
                        name="decision"
                        value="deny"
                        variant="outline"
                        pendingLabel={t("working")}
                        className="flex-1 sm:flex-none"
                    >
                        {t("deny")}
                    </SubmitButton>
                </div>

                {host.length > 0 ? (
                    <p className="text-muted-foreground text-xs leading-relaxed">
                        {t("redirect", { host })}
                    </p>
                ) : null}
            </form>

            <p className="text-muted-foreground border-border/60 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-4 text-xs">
                <span>{t("signedInAs", { email: authorization.email })}</span>
                <SignOutForm
                    next={`${CONSENT_PATH}?authorization_id=${authorization.authorizationId}`}
                    label={t("switch")}
                />
            </p>
        </section>
    );
}
