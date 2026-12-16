import { IconChevronRight } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";

import { AccountNoticeBanner } from "@/modules/account/components/account-notice";
import { AccountBodySkeleton } from "@/modules/account/components/account-skeleton";
import { ConnectedApps } from "@/modules/account/components/connected-apps";
import { DeleteAccountForm } from "@/modules/account/components/delete-account-form";
import { GoogleSignInForm } from "@/modules/account/components/google-sign-in-form";
import { SignOutForm } from "@/modules/account/components/sign-out-form";
import { ACCOUNT_PATH } from "@/modules/account/domain/constants";
import { parseNotice } from "@/modules/account/domain/consent";
import { canDeleteAccounts, listConnectedApps } from "@/modules/account/repository/grants";
import { readSignedInUser } from "@/modules/account/repository/session";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";

/**
 * The account page: the apps a person connected through Google sign-in, and the
 * two ways to take that back — disconnect one, or delete everything.
 *
 * Per-request, so it renders inside its `loading.tsx` boundary. In the normal
 * shell, unlike the consent page, because a person who came here on purpose may
 * well want the rest of the site.
 */

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const t = await getTranslations("account.meta");

    return {
        title: t("title"),
        description: t("description"),
        robots: { index: false, follow: false, nocache: true },
    };
}

const Query = z.object({
    notice: z
        .string()
        .transform((value) => parseNotice(value))
        .catch(null),
    deleted: z
        .literal("1")
        .transform(() => true)
        .catch(false),
});

export default async function AccountPage({
    params,
    searchParams,
}: {
    params: LocaleParams;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    await enterLocale(params);
    const [t, tNav] = await Promise.all([getTranslations("account"), getTranslations("nav")]);

    return (
        <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12">
            <header className="flex flex-col gap-4">
                <nav aria-label={tNav("breadcrumb")}>
                    <ol className="text-muted-foreground flex items-center gap-1 text-xs">
                        <li>
                            <Link
                                href="/"
                                className="hover:text-foreground focus-visible:ring-ring rounded transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none"
                            >
                                {tNav("overview")}
                            </Link>
                        </li>
                        <li aria-hidden="true">
                            <IconChevronRight className="size-3.5" stroke={2} />
                        </li>
                        <li className="text-foreground">{t("eyebrow")}</li>
                    </ol>
                </nav>

                <div className="flex flex-col gap-3">
                    <h1 className="text-2xl font-semibold tracking-tight sm:text-4xl">
                        {t("title")}
                    </h1>
                    <p className="text-muted-foreground text-[0.9375rem] leading-7 sm:text-base">
                        {t("subtitle")}
                    </p>
                </div>
            </header>

            <Suspense fallback={<AccountBodySkeleton />}>
                <AccountSection searchParams={searchParams} />
            </Suspense>
        </div>
    );
}

async function AccountSection({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const [t, query] = await Promise.all([getTranslations("account"), searchParams]);
    const { notice, deleted } = Query.parse(query);

    const user = await readSignedInUser();

    return (
        <>
            {notice === null ? null : <AccountNoticeBanner notice={notice} />}

            {deleted && user === null ? (
                <p role="status" className="text-[0.9375rem] leading-7">
                    {t("deleted")}
                </p>
            ) : null}

            {user === null ? (
                <section aria-labelledby="account-signin" className="flex flex-col gap-3">
                    <h2 id="account-signin" className="text-lg font-semibold tracking-tight">
                        {t("signIn.title")}
                    </h2>
                    <p className="text-muted-foreground text-[0.9375rem] leading-7">
                        {t("signIn.body")}
                    </p>
                    <GoogleSignInForm
                        next={ACCOUNT_PATH}
                        label={t("signIn.button")}
                        pendingLabel={t("signIn.working")}
                    />
                </section>
            ) : (
                <SignedIn email={user.email} />
            )}
        </>
    );
}

async function SignedIn({ email }: { email: string | null }) {
    const [t, apps] = await Promise.all([getTranslations("account"), listConnectedApps()]);

    return (
        <>
            <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.875rem]">
                {email === null ? null : <span>{t("signedInAs", { email })}</span>}
                <SignOutForm next={ACCOUNT_PATH} label={t("signOut")} />
            </p>

            <ConnectedApps apps={apps} />

            <section aria-labelledby="account-delete" className="flex flex-col gap-3">
                <h2 id="account-delete" className="text-lg font-semibold tracking-tight">
                    {t("delete.title")}
                </h2>
                <p className="text-muted-foreground text-[0.9375rem] leading-7">
                    {t("delete.body")}
                </p>

                {canDeleteAccounts() ? (
                    <DeleteAccountForm
                        confirmLabel={t("delete.confirm")}
                        buttonLabel={t("delete.button")}
                        pendingLabel={t("delete.deleting")}
                    />
                ) : (
                    <p className="text-muted-foreground text-[0.875rem] leading-relaxed">
                        {t("delete.unavailable")}
                    </p>
                )}
            </section>
        </>
    );
}
