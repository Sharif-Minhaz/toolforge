import { IconLayoutGrid, IconStack2, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import {
    getImageCombinerFaqEntries,
    ImageCombinerArticle,
} from "@/modules/image-combiner/components/image-combiner-article";
import { ImageCombinerWorkbench } from "@/modules/image-combiner/components/image-combiner-workbench";
import { ImageCombinerWorkbenchSkeleton } from "@/modules/image-combiner/components/image-combiner-workbench-skeleton";
import {
    DEFAULT_OPTIONS,
    DEFAULT_SHEET_BACKGROUND,
    MAX_FILES,
} from "@/modules/image-combiner/domain/constants";
import { combineSearchParamsSchema } from "@/modules/image-combiner/validation/combine-options";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { isRemoteImageImportConfigured } from "@/modules/tools/repository/remote-image-quota";

const TOOL_PATH = "/tools/image-combiner";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("imageCombiner.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("image-combiner")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type ImageCombinerPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function ImageCombinerToolPage({
    params,
    searchParams,
}: ImageCombinerPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("imageCombiner.hero"),
        getTranslations("tools"),
        getImageCombinerFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeModes"), Icon: IconLayoutGrid },
        { label: t("badgeOffline"), Icon: IconWorldOff },
        { label: t("badgeFiles", { count: MAX_FILES }), Icon: IconStack2 },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("image-combiner.name"),
                    description: tTools("image-combiner.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("image-combiner")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="image-combiner"
                    eyebrow={t("eyebrow")}
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<ImageCombinerWorkbenchSkeleton />}>
                        <ImageCombinerWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <ImageCombinerArticle />
                </Reveal>

                <RelatedTools toolId="image-combiner" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the arrangement and its settings
 * from the URL. Everything around it is prerendered.
 */
async function ImageCombinerWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = combineSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};
    const mode = data.mode ?? DEFAULT_OPTIONS.mode;

    return (
        <ImageCombinerWorkbench
            initialOptions={{
                ...DEFAULT_OPTIONS,
                mode,
                // A link that opens on a contact sheet gets the sheet's own ground.
                background:
                    mode === "contact-sheet"
                        ? DEFAULT_SHEET_BACKGROUND
                        : DEFAULT_OPTIONS.background,
                align: data.align ?? DEFAULT_OPTIONS.align,
                gap: data.gap ?? DEFAULT_OPTIONS.gap,
                cellSize: data.cell ?? DEFAULT_OPTIONS.cellSize,
                spacing: data.spacing ?? DEFAULT_OPTIONS.spacing,
                columns: data.columns ?? DEFAULT_OPTIONS.columns,
                format: data.format ?? DEFAULT_OPTIONS.format,
                quality: data.quality ?? DEFAULT_OPTIONS.quality,
            }}
            urlImportEnabled={isRemoteImageImportConfigured()}
        />
    );
}
