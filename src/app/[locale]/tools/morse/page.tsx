import { IconArrowsExchange, IconBroadcast, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import { MorseArticle, getMorseFaqEntries } from "@/modules/morse/components/morse-article";
import { MorseWorkbench } from "@/modules/morse/components/morse-workbench";
import { MorseWorkbenchSkeleton } from "@/modules/morse/components/morse-workbench-skeleton";
import { DEFAULT_MORSE_DIRECTION } from "@/modules/morse/domain/constants";
import { resolvePlaybackSettings } from "@/modules/morse/domain/timing";
import { morseSearchParamsSchema } from "@/modules/morse/validation/morse-options";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";

const TOOL_PATH = "/tools/morse";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("morse.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("morse")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type MorsePageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function MorseToolPage({ params, searchParams }: MorsePageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("morse.hero"),
        getTranslations("tools"),
        getMorseFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeBothWays"), Icon: IconArrowsExchange },
        { label: t("badgeItu"), Icon: IconBroadcast },
        { label: t("badgeOffline"), Icon: IconWorldOff },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("morse.name"),
                    description: tTools("morse.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("morse")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="morse"
                    eyebrow={t("eyebrow")}
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<MorseWorkbenchSkeleton />}>
                        <MorseWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <MorseArticle />
                </Reveal>

                <RelatedTools toolId="morse" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the text, the direction, and the
 * speed and pitch a shared link carries from the URL. Everything around it is prerendered.
 */
async function MorseWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = morseSearchParamsSchema.safeParse(await searchParams);
    const text = (parsed.success ? parsed.data.text : undefined) ?? "";
    const direction = (parsed.success ? parsed.data.to : undefined) ?? DEFAULT_MORSE_DIRECTION;
    const playback = resolvePlaybackSettings(
        parsed.success
            ? {
                  wpm: parsed.data.wpm,
                  effectiveWpm: parsed.data.fwpm,
                  frequency: parsed.data.hz,
              }
            : {},
    );

    return (
        <MorseWorkbench
            initialText={text}
            initialDirection={direction}
            initialPlayback={playback}
        />
    );
}
