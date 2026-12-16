import { IconGauge, IconKeyboard, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import {
    SpeedReaderArticle,
    getSpeedReaderFaqEntries,
} from "@/modules/speed-reader/components/speed-reader-article";
import { SpeedReaderWorkbench } from "@/modules/speed-reader/components/speed-reader-workbench";
import { SpeedReaderWorkbenchSkeleton } from "@/modules/speed-reader/components/speed-reader-workbench-skeleton";
import { readerSearchParamsSchema } from "@/modules/speed-reader/validation/reader-options";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";

const TOOL_PATH = "/tools/speed-reader";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("speedReader.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("speed-reader")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type SpeedReaderPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function SpeedReaderToolPage({ params, searchParams }: SpeedReaderPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("speedReader.hero"),
        getTranslations("tools"),
        getSpeedReaderFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeSpeed"), Icon: IconGauge },
        { label: t("badgeKeys"), Icon: IconKeyboard },
        { label: t("badgeOffline"), Icon: IconWorldOff },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("speed-reader.name"),
                    description: tTools("speed-reader.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("speed-reader")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="speed-reader"
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<SpeedReaderWorkbenchSkeleton />}>
                        <SpeedReaderWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <SpeedReaderArticle />
                </Reveal>

                <RelatedTools toolId="speed-reader" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the speed from the URL.
 * Everything around it is prerendered.
 */
async function SpeedReaderWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = readerSearchParamsSchema.safeParse(await searchParams);
    const { wpm, words } = parsed.success ? parsed.data : {};

    return (
        <SpeedReaderWorkbench
            // A field the link did not name stays absent, so the kept setting wins.
            fromLink={{
                ...(wpm === undefined ? {} : { wpm }),
                ...(words === undefined ? {} : { words }),
            }}
        />
    );
}
