import { IconLock } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";

import { FadeIn } from "@/components/motion/reveal";
import { AccountNoticeBanner } from "@/modules/account/components/account-notice";
import { ConsentCard } from "@/modules/account/components/consent-card";
import { ConsentInvalid } from "@/modules/account/components/consent-invalid";
import { ConsentSkeleton } from "@/modules/account/components/consent-skeleton";
import { GoogleSignInForm } from "@/modules/account/components/google-sign-in-form";
import { CONSENT_PATH } from "@/modules/account/domain/constants";
import { parseAuthorizationId, parseNotice } from "@/modules/account/domain/consent";
import { lookupAuthorization } from "@/modules/account/repository/consent";
import { readSignedInUser } from "@/modules/account/repository/session";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";

/**
 * Where an app asks whether it may use ToolForge as the signed-in person.
 *
 * The authorization server sends the browser here with an `authorization_id`,
 * and everything this page does is in service of one decision: who is asking, and
 * what they would get. Per-request through and through — it reads the session and
 * the query — so it renders inside its `loading.tsx` boundary and nothing about
 * it is in the prerendered shell. Standalone, like the password gate: the
 * visitor arrived to answer a single question, and a rail of tools is only noise.
 */

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const t = await getTranslations("oauth.consent");

    return {
        title: t("metaTitle"),
        description: t("metaDescription"),
        // An authorization request is one person's, and its id is in the URL.
        robots: { index: false, follow: false, nocache: true },
    };
}

/** Each field is validated on its own, so one bad parameter cannot void the other. */
const Query = z.object({
    authorization_id: z
        .string()
        .transform((value) => parseAuthorizationId(value))
        .catch(null),
    notice: z
        .string()
        .transform((value) => parseNotice(value))
        .catch(null),
});

export default async function ConsentPage({
    params,
    searchParams,
}: {
    params: LocaleParams;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    await enterLocale(params);

    // Nothing is read here. The query and the session are per-request, so they
    // sit behind the boundary and the shell stays static.
    return (
        <div className="flex w-full max-w-md flex-col gap-4">
            <Suspense fallback={<ConsentSkeleton />}>
                <ConsentSection searchParams={searchParams} />
            </Suspense>
        </div>
    );
}

async function ConsentSection({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const query = await searchParams;
    const { authorization_id: id, notice } = Query.parse(query);

    return (
        <>
            {notice === null ? null : <AccountNoticeBanner notice={notice} />}

            <FadeIn>
                <ConsentBody authorizationId={id} />
            </FadeIn>
        </>
    );
}

async function ConsentBody({ authorizationId }: { authorizationId: string | null }) {
    if (authorizationId === null) {
        return <ConsentInvalid />;
    }

    const user = await readSignedInUser();

    if (user === null) {
        const t = await getTranslations("oauth.consent.signIn");

        return (
            <section
                aria-labelledby="consent-signin-title"
                className="bg-card ring-border/70 flex flex-col gap-5 rounded-2xl p-6 ring-1 ring-inset sm:p-7"
            >
                <div className="flex flex-col gap-2">
                    <span className="bg-primary/12 text-primary flex size-9 items-center justify-center rounded-xl">
                        <IconLock className="size-4.5" stroke={1.8} aria-hidden="true" />
                    </span>
                    <h1 id="consent-signin-title" className="text-xl font-semibold tracking-tight">
                        {t("title")}
                    </h1>
                    <p className="text-muted-foreground text-[0.875rem] leading-relaxed">
                        {t("body")}
                    </p>
                </div>

                <GoogleSignInForm
                    next={`${CONSENT_PATH}?authorization_id=${authorizationId}`}
                    label={t("button")}
                    pendingLabel={t("working")}
                />

                <p className="text-muted-foreground text-xs leading-relaxed">{t("hint")}</p>
            </section>
        );
    }

    const lookup = await lookupAuthorization(authorizationId);

    // Already approved: the person is sent straight back to the app.
    if (lookup.kind === "redirect") {
        redirect(lookup.url);
    }

    if (lookup.kind === "unavailable") {
        return <ConsentInvalid />;
    }

    return <ConsentCard authorization={lookup.details} />;
}
