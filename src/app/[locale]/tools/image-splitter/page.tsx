import { IconLayoutGrid, IconScissors, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import {
    getImageSplitterFaqEntries,
    ImageSplitterArticle,
} from "@/modules/image-splitter/components/image-splitter-article";
import { ImageSplitterWorkbench } from "@/modules/image-splitter/components/image-splitter-workbench";
import { ImageSplitterWorkbenchSkeleton } from "@/modules/image-splitter/components/image-splitter-workbench-skeleton";
import { DEFAULT_OPTIONS, MAX_AXIS } from "@/modules/image-splitter/domain/constants";
import { splitSearchParamsSchema } from "@/modules/image-splitter/validation/split-options";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { isRemoteImageImportConfigured } from "@/modules/tools/repository/remote-image-quota";

const TOOL_PATH = "/tools/image-splitter";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("imageSplitter.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("image-splitter")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type ImageSplitterPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function ImageSplitterToolPage({
    params,
    searchParams,
}: ImageSplitterPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("imageSplitter.hero"),
        getTranslations("tools"),
        getImageSplitterFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeLossless"), Icon: IconScissors },
        { label: t("badgeOffline"), Icon: IconWorldOff },
        { label: t("badgeGrid", { count: MAX_AXIS }), Icon: IconLayoutGrid },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("image-splitter.name"),
                    description: tTools("image-splitter.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("image-splitter")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="image-splitter"
                    eyebrow={t("eyebrow")}
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<ImageSplitterWorkbenchSkeleton />}>
                        <ImageSplitterWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <ImageSplitterArticle />
                </Reveal>

                <RelatedTools toolId="image-splitter" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the grid and the output from the
 * URL. Everything around it is prerendered.
 */
async function ImageSplitterWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = splitSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};

    return (
        <ImageSplitterWorkbench
            initialOptions={{
                columns: data.columns ?? DEFAULT_OPTIONS.columns,
                rows: data.rows ?? DEFAULT_OPTIONS.rows,
                format: data.format ?? DEFAULT_OPTIONS.format,
                quality: data.quality ?? DEFAULT_OPTIONS.quality,
            }}
            urlImportEnabled={isRemoteImageImportConfigured()}
        />
    );
}
