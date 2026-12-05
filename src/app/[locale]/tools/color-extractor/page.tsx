import { IconColorPicker, IconColorSwatch, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import {
    ColorExtractorArticle,
    getColorExtractorFaqEntries,
} from "@/modules/color-extractor/components/color-extractor-article";
import { ColorExtractorWorkbench } from "@/modules/color-extractor/components/color-extractor-workbench";
import { ColorExtractorWorkbenchSkeleton } from "@/modules/color-extractor/components/color-extractor-workbench-skeleton";
import { DEFAULT_OPTIONS } from "@/modules/color-extractor/domain/constants";
import { extractorSearchParamsSchema } from "@/modules/color-extractor/validation/extractor-options";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { isRemoteImageImportConfigured } from "@/modules/tools/repository/remote-image-quota";

const TOOL_PATH = "/tools/color-extractor";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("colorExtractor.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("color-extractor")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type ColorExtractorPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function ColorExtractorToolPage({
    params,
    searchParams,
}: ColorExtractorPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("colorExtractor.hero"),
        getTranslations("tools"),
        getColorExtractorFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeMethod"), Icon: IconColorSwatch },
        { label: t("badgeOffline"), Icon: IconWorldOff },
        { label: t("badgeSample"), Icon: IconColorPicker },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("color-extractor.name"),
                    description: tTools("color-extractor.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("color-extractor")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="color-extractor"
                    eyebrow={t("eyebrow")}
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<ColorExtractorWorkbenchSkeleton />}>
                        <ColorExtractorWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <ColorExtractorArticle />
                </Reveal>

                <RelatedTools toolId="color-extractor" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the colour count and format from the
 * URL. Everything around it is prerendered.
 */
async function ColorExtractorWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = extractorSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};

    return (
        <ColorExtractorWorkbench
            initialOptions={{
                count: data.count ?? DEFAULT_OPTIONS.count,
                format: data.format ?? DEFAULT_OPTIONS.format,
            }}
            urlImportEnabled={isRemoteImageImportConfigured()}
        />
    );
}
