import { IconLinkOff } from "@tabler/icons-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

/**
 * An authorization request that cannot be answered: no id, an id that is not
 * one, or one the auth server no longer knows. One card for all three, on
 * purpose — see `repository/consent.ts`.
 */
export async function ConsentInvalid() {
    const t = await getTranslations("oauth.consent.invalid");

    return (
        <section
            aria-labelledby="consent-invalid-title"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-2xl p-6 ring-1 ring-inset sm:p-7"
        >
            <div className="flex flex-col gap-2">
                <span className="bg-muted text-muted-foreground flex size-9 items-center justify-center rounded-xl">
                    <IconLinkOff className="size-4.5" stroke={1.8} aria-hidden="true" />
                </span>
                <h1 id="consent-invalid-title" className="text-xl font-semibold tracking-tight">
                    {t("title")}
                </h1>
                <p className="text-muted-foreground text-[0.875rem] leading-relaxed">{t("body")}</p>
            </div>

            <Link
                href="/"
                className="text-primary hover:text-primary/80 focus-visible:ring-ring w-fit rounded text-[0.8125rem] font-medium focus-visible:ring-2 focus-visible:outline-none"
            >
                {t("home")}
            </Link>
        </section>
    );
}
