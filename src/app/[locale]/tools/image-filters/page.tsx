import { IconColorFilter, IconPhotoScan, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import {
    getImageFiltersFaqEntries,
    ImageFiltersArticle,
} from "@/modules/image-filters/components/image-filters-article";
import { ImageFiltersWorkbench } from "@/modules/image-filters/components/image-filters-workbench";
import { ImageFiltersWorkbenchSkeleton } from "@/modules/image-filters/components/image-filters-workbench-skeleton";
import { DEFAULT_OPTIONS } from "@/modules/image-filters/domain/constants";
import { clampStrength, defaultStrength } from "@/modules/image-filters/domain/looks";
import { FILTER_IDS } from "@/modules/image-filters/types";
import { filterSearchParamsSchema } from "@/modules/image-filters/validation/filter-options";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { isRemoteImageImportConfigured } from "@/modules/tools/repository/remote-image-quota";

const TOOL_PATH = "/tools/image-filters";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("imageFilters.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("image-filters")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type ImageFiltersPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function ImageFiltersToolPage({
    params,
    searchParams,
}: ImageFiltersPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("imageFilters.hero"),
        getTranslations("tools"),
        getImageFiltersFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        // The original is a tile, not a look, so it is not counted.
        { label: t("badgeLooks", { count: FILTER_IDS.length - 1 }), Icon: IconColorFilter },
        { label: t("badgeOffline"), Icon: IconWorldOff },
        { label: t("badgeFullSize"), Icon: IconPhotoScan },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("image-filters.name"),
                    description: tTools("image-filters.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("image-filters")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="image-filters"
                    eyebrow={t("eyebrow")}
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<ImageFiltersWorkbenchSkeleton />}>
                        <ImageFiltersWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <ImageFiltersArticle />
                </Reveal>

                <RelatedTools toolId="image-filters" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the look from the URL. Everything
 * around it is prerendered.
 */
async function ImageFiltersWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    // Parsed on the server and handed down, so a shared link opens on the look
    // it names rather than on the original plus a flicker.
    const parsed = filterSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};
    const filter = data.filter ?? DEFAULT_OPTIONS.filter;

    return (
        <ImageFiltersWorkbench
            initialOptions={{
                filter,
                // A link naming a strength the look cannot take (a negative blur)
                // opens on the nearest one it can, rather than on an error.
                strength: clampStrength(data.strength ?? defaultStrength(filter), filter),
                shadowColor: data.shadow ?? DEFAULT_OPTIONS.shadowColor,
                highlightColor: data.highlight ?? DEFAULT_OPTIONS.highlightColor,
                tintColor: data.tint ?? DEFAULT_OPTIONS.tintColor,
                format: data.format ?? DEFAULT_OPTIONS.format,
                quality: data.quality ?? DEFAULT_OPTIONS.quality,
            }}
            // Read on the server: whether this deployment has a database and a
            // salt is not something the browser can know.
            urlImportEnabled={isRemoteImageImportConfigured()}
        />
    );
}
