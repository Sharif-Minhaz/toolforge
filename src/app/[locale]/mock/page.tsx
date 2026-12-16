import { IconKey, IconServer2, IconShieldLock } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { getWorkspaceOverview } from "@/modules/mock-server/actions/workspaces";
import {
    getMockServerFaqEntries,
    MockServerArticle,
} from "@/modules/mock-server/components/mock-server-article";
import { WorkspaceLauncher } from "@/modules/mock-server/components/workspace-launcher";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { ToolSourceMenu } from "@/modules/tools/components/tool-source-menu";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { toolSourceLinks } from "@/modules/tools/domain/tool-source";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";

const SECTION_PATH = "/mock";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("mockServer.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: SECTION_PATH,
        locale,
        keywords: ["mock api", "mock server", "api mocking", "fake api", "rest mock", "stub api"],
    });
}

/**
 * The way in to the studio. Everything interactive is one island; the header
 * and the article around it stay on the server.
 */
export default async function MockStudioPage({ params }: { params: LocaleParams }) {
    await enterLocale(params);
    const [t, tTools, overview, faqs, locale] = await Promise.all([
        getTranslations("mockServer.hero"),
        getTranslations("tools"),
        getWorkspaceOverview(),
        getMockServerFaqEntries(),
        getLocale(),
    ]);

    const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_KEY ?? null;

    const badges = [
        { label: t("badgeNoAccount"), Icon: IconServer2 },
        { label: t("badgeRecovery"), Icon: IconKey },
        { label: t("badgeThree"), Icon: IconShieldLock },
    ];

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 sm:gap-8 sm:px-6 sm:py-8 lg:py-12">
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("mock-server.name"),
                    description: tTools("mock-server.description"),
                    path: SECTION_PATH,
                    locale,
                    keywords: getToolById("mock-server")?.keywords,
                    faqs,
                })}
            />

            <FadeIn>
                <header className="flex flex-col gap-1.5 sm:gap-3">
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-muted-foreground text-xs font-medium">{t("eyebrow")}</p>
                        <ToolSourceMenu links={toolSourceLinks("mock-server")} />
                    </div>
                    <h1 className="text-foreground text-xl leading-[1.2] font-semibold text-balance sm:text-3xl">
                        {t("title")}
                    </h1>
                    <p className="text-muted-foreground text-sm leading-relaxed">{t("subtitle")}</p>

                    <ul className="mt-1 hidden flex-wrap gap-2 sm:flex">
                        {badges.map(({ label, Icon }) => (
                            <li
                                key={label}
                                className="border-border/70 bg-card text-muted-foreground flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[0.6875rem] leading-[1.3]"
                            >
                                <Icon
                                    className="size-3.5 shrink-0"
                                    stroke={1.9}
                                    aria-hidden="true"
                                />
                                {label}
                            </li>
                        ))}
                    </ul>
                </header>
            </FadeIn>
            <Reveal>
                <WorkspaceLauncher overview={overview} turnstileSiteKey={turnstileSiteKey} />
            </Reveal>

            <Reveal className="mt-4">
                <MockServerArticle />
            </Reveal>
        </div>
    );
}
