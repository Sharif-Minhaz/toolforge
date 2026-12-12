import type { Metadata } from "next";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";

import { LegalDocument } from "@/components/layout/legal-document";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";

const PAGE_PATH = "/terms";

/** Fixed by hand when the terms change, never the clock. See the privacy page. */
const LAST_UPDATED = Date.UTC(2026, 11, 12);

/** Literal so every message key below is checked against the catalogue. */
const SECTIONS = [
    "use",
    "networkTools",
    "accounts",
    "fairUse",
    "availability",
    "liability",
    "changes",
] as const;

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("terms.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: PAGE_PATH,
        locale,
        keywords: ["terms of use", "toolforge terms"],
    });
}

/**
 * The terms of use. Short on purpose, and static like the privacy policy: the
 * Google consent screen and the Discord bot verification both ask for a terms
 * URL, so the path must not move.
 */
export default async function TermsPage({ params }: { params: LocaleParams }) {
    await enterLocale(params);
    const [t, format] = await Promise.all([getTranslations("terms"), getFormatter()]);

    const updated = format.dateTime(LAST_UPDATED, { dateStyle: "long", timeZone: "UTC" });

    return (
        <LegalDocument
            idPrefix="terms"
            eyebrow={t("hero.eyebrow")}
            title={t("hero.title")}
            subtitle={t("hero.subtitle")}
            updated={t("hero.updated", { date: updated })}
            sections={SECTIONS.map((section) => ({
                id: section,
                title: t(`sections.${section}.title`),
                body: t(`sections.${section}.body`),
            }))}
            contact={{
                title: t("contact.title"),
                body: t.rich("contact.body", {
                    link: (chunks) => (
                        <a
                            href="https://github.com/Sharif-Minhaz/toolforge/issues"
                            className="text-primary focus-visible:ring-ring rounded underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                            rel="noopener noreferrer"
                            target="_blank"
                        >
                            {chunks}
                        </a>
                    ),
                }),
            }}
        />
    );
}
