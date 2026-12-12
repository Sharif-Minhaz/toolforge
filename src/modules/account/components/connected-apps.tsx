import { getFormatter, getTranslations } from "next-intl/server";

import { revokeApp } from "../actions/account";
import { displayClientName } from "../domain/consent";
import type { ConnectedApp } from "../repository/grants";
import { SubmitButton } from "./submit-button";

/**
 * The apps the signed-in person has allowed, each with its own way out.
 *
 * `apps` is `null` when the list could not be loaded, which is its own state
 * (rule 28) and not an empty list: telling somebody they have no connected apps
 * when the truth is that we could not look would send them away thinking they
 * were safe.
 */
export async function ConnectedApps({ apps }: { apps: readonly ConnectedApp[] | null }) {
    const [t, format] = await Promise.all([getTranslations("account.apps"), getFormatter()]);

    return (
        <section aria-labelledby="account-apps" className="flex flex-col gap-3">
            <h2 id="account-apps" className="text-lg font-semibold tracking-tight">
                {t("title")}
            </h2>

            {apps === null ? (
                <p role="alert" className="text-destructive text-[0.875rem] leading-relaxed">
                    {t("unavailable")}
                </p>
            ) : apps.length === 0 ? (
                <p className="text-muted-foreground text-[0.875rem]">{t("empty")}</p>
            ) : (
                <ul className="flex flex-col gap-2">
                    {apps.map((app) => (
                        <li
                            key={app.clientId}
                            className="bg-card ring-border/70 flex flex-wrap items-center justify-between gap-3 rounded-xl p-4 ring-1 ring-inset"
                        >
                            <div className="flex min-w-0 flex-col gap-0.5">
                                <span className="text-[0.9375rem] font-medium break-words">
                                    {displayClientName(app.name, t("unknownApp"))}
                                </span>
                                <span className="text-muted-foreground text-xs">
                                    {t("granted", {
                                        date: format.dateTime(app.grantedAt, { dateStyle: "long" }),
                                    })}
                                </span>
                            </div>

                            <form action={revokeApp}>
                                <input type="hidden" name="client_id" value={app.clientId} />
                                <SubmitButton variant="outline" pendingLabel={t("revoking")}>
                                    {t("revoke")}
                                </SubmitButton>
                            </form>
                        </li>
                    ))}
                </ul>
            )}

            <p className="text-muted-foreground text-xs leading-relaxed">{t("note")}</p>
        </section>
    );
}
