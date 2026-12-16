import { IconFishBone, IconPhotoEdit, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import {
    FisheyeArticle,
    getFisheyeFaqEntries,
} from "@/modules/fisheye-filter/components/fisheye-article";
import { FisheyeWorkbench } from "@/modules/fisheye-filter/components/fisheye-workbench";
import { FisheyeWorkbenchSkeleton } from "@/modules/fisheye-filter/components/fisheye-workbench-skeleton";
import { DEFAULT_LENS, DEFAULT_OUTPUT } from "@/modules/fisheye-filter/domain/constants";
import { fisheyeSearchParamsSchema } from "@/modules/fisheye-filter/validation/fisheye-options";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { isRemoteImageImportConfigured } from "@/modules/tools/repository/remote-image-quota";

const TOOL_PATH = "/tools/fisheye-filter";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("fisheye.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("fisheye-filter")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type FisheyePageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function FisheyeToolPage({ params, searchParams }: FisheyePageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("fisheye.hero"),
        getTranslations("tools"),
        getFisheyeFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeModes"), Icon: IconFishBone },
        { label: t("badgeLooks"), Icon: IconPhotoEdit },
        { label: t("badgeOffline"), Icon: IconWorldOff },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("fisheye-filter.name"),
                    description: tTools("fisheye-filter.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("fisheye-filter")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="fisheye-filter"
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<FisheyeWorkbenchSkeleton />}>
                        <FisheyeWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <FisheyeArticle />
                </Reveal>

                <RelatedTools toolId="fisheye-filter" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the mode and the output format from the URL.
 * Everything around it is prerendered.
 */
async function FisheyeWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = fisheyeSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};

    return (
        <FisheyeWorkbench
            initialLens={{
                ...DEFAULT_LENS,
                mode: data.mode ?? DEFAULT_LENS.mode,
                strength: data.strength ?? DEFAULT_LENS.strength,
            }}
            initialOutput={{
                format: data.format ?? DEFAULT_OUTPUT.format,
                quality: data.quality ?? DEFAULT_OUTPUT.quality,
            }}
            urlImportEnabled={isRemoteImageImportConfigured()}
        />
    );
}
