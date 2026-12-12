import type { Metadata } from "next";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";

import { LegalDocument } from "@/components/layout/legal-document";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";

const PAGE_PATH = "/privacy";

/**
 * Fixed by hand when the policy changes — never the clock, which would make
 * every build claim a new revision. A UTC timestamp, so no server offset can
 * move it to the day before.
 */
const LAST_UPDATED = Date.UTC(2026, 11, 12);

/** Literal so every message key below is checked against the catalogue. */
const SECTIONS = [
    "browser",
    "server",
    "stored",
    "addresses",
    "thirdParties",
    "accounts",
    "cookies",
    "retention",
    "children",
    "choices",
    "changes",
] as const;

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("privacy.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: PAGE_PATH,
        locale,
        keywords: ["privacy policy", "toolforge privacy"],
    });
}

/**
 * The privacy policy. A page rather than a tool, like `/mcp`: absent from the
 * catalogue, listed in the sitemap by hand, and linked from the analytics
 * consent banner. The Microsoft Store listing points at this URL, so the path
 * must not move.
 *
 * Fully static. The revision date is a constant, so the whole page prerenders.
 */
export default async function PrivacyPage({ params }: { params: LocaleParams }) {
    await enterLocale(params);
    const [t, format] = await Promise.all([getTranslations("privacy"), getFormatter()]);

    const updated = format.dateTime(LAST_UPDATED, {
        dateStyle: "long",
        timeZone: "UTC",
    });

    return (
        <LegalDocument
            idPrefix="privacy"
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
