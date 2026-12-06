import { IconChevronRight } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";

import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";

const PAGE_PATH = "/privacy";

/**
 * Fixed by hand when the policy changes — never the clock, which would make
 * every build claim a new revision. A UTC timestamp, so no server offset can
 * move it to the day before.
 */
const LAST_UPDATED = Date.UTC(2026, 11, 6);

/** Literal so every message key below is checked against the catalogue. */
const SECTIONS = [
    "browser",
    "server",
    "stored",
    "addresses",
    "thirdParties",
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
    const [t, tNav, format] = await Promise.all([
        getTranslations("privacy"),
        getTranslations("nav"),
        getFormatter(),
    ]);

    const updated = format.dateTime(LAST_UPDATED, {
        dateStyle: "long",
        timeZone: "UTC",
    });

    return (
        <div className="flex flex-col gap-10 lg:gap-12">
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
                        <li className="text-foreground">{t("hero.eyebrow")}</li>
                    </ol>
                </nav>

                <div className="flex flex-col gap-3">
                    <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                        {t("hero.title")}
                    </h1>
                    <p className="text-muted-foreground text-[0.9375rem] leading-7 sm:text-base">
                        {t("hero.subtitle")}
                    </p>
                    <p className="text-muted-foreground text-xs">
                        {t("hero.updated", { date: updated })}
                    </p>
                </div>
            </header>

            <article className="flex flex-col gap-8">
                {SECTIONS.map((section) => (
                    <section
                        key={section}
                        aria-labelledby={`privacy-${section}`}
                        className="flex flex-col gap-2"
                    >
                        <h2
                            id={`privacy-${section}`}
                            className="text-lg font-semibold tracking-tight"
                        >
                            {t(`sections.${section}.title`)}
                        </h2>
                        <p className="text-muted-foreground text-[0.9375rem] leading-7">
                            {t(`sections.${section}.body`)}
                        </p>
                    </section>
                ))}

                <section aria-labelledby="privacy-contact" className="flex flex-col gap-2">
                    <h2 id="privacy-contact" className="text-lg font-semibold tracking-tight">
                        {t("contact.title")}
                    </h2>
                    <p className="text-muted-foreground text-[0.9375rem] leading-7">
                        {t.rich("contact.body", {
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
                        })}
                    </p>
                </section>
            </article>
        </div>
    );
}
