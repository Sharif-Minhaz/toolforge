import { IconAlphabetBangla, IconListSearch, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import {
    ExtractInfoArticle,
    getExtractInfoFaqEntries,
} from "@/modules/extract-info/components/extract-info-article";
import { ExtractInfoWorkbench } from "@/modules/extract-info/components/extract-info-workbench";
import { ExtractInfoWorkbenchSkeleton } from "@/modules/extract-info/components/extract-info-workbench-skeleton";
import { DEFAULT_OPTIONS } from "@/modules/extract-info/domain/constants";
import { extractSearchParamsSchema } from "@/modules/extract-info/validation/extract-options";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";

const TOOL_PATH = "/tools/extract-info";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("extractInfo.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("extract-info")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type ExtractInfoPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function ExtractInfoToolPage({ params, searchParams }: ExtractInfoPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("extractInfo.hero"),
        getTranslations("tools"),
        getExtractInfoFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeKinds"), Icon: IconListSearch },
        { label: t("badgeBangla"), Icon: IconAlphabetBangla },
        { label: t("badgeOffline"), Icon: IconWorldOff },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("extract-info.name"),
                    description: tTools("extract-info.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("extract-info")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="extract-info"
                    eyebrow={t("eyebrow")}
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<ExtractInfoWorkbenchSkeleton />}>
                        <ExtractInfoWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <ExtractInfoArticle />
                </Reveal>

                <RelatedTools toolId="extract-info" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the text and the international
 * switch from the URL. Everything around it is prerendered.
 */
async function ExtractInfoWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = extractSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};

    return (
        <ExtractInfoWorkbench
            initialText={data.text ?? ""}
            initialOptions={{
                internationalPhones: data.international ?? DEFAULT_OPTIONS.internationalPhones,
            }}
        />
    );
}
