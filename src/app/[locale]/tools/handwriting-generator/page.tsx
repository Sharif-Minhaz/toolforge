import { IconLanguage, IconWriting, IconChartPie } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import {
    HandwritingArticle,
    getHandwritingFaqEntries,
} from "@/modules/handwriting-generator/components/handwriting-article";
import { HandwritingWorkbench } from "@/modules/handwriting-generator/components/handwriting-workbench";
import { HandwritingWorkbenchSkeleton } from "@/modules/handwriting-generator/components/handwriting-workbench-skeleton";
import { DEFAULT_OPTIONS } from "@/modules/handwriting-generator/domain/constants";
import { isAiReadQuotaConfigured } from "@/modules/handwriting-generator/repository/ai-quota";
import { handwritingSearchParamsSchema } from "@/modules/handwriting-generator/validation/handwriting-options";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { isVisionWorkerConfigured } from "@/modules/tools/repository/vision-worker";

const TOOL_PATH = "/tools/handwriting-generator";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([
        getTranslations("handwritingGenerator.meta"),
        getLocale(),
    ]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("handwriting-generator")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type HandwritingPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function HandwritingToolPage({ params, searchParams }: HandwritingPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("handwritingGenerator.hero"),
        getTranslations("tools"),
        getHandwritingFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeHand"), Icon: IconWriting },
        { label: t("badgeBangla"), Icon: IconLanguage },
        { label: t("badgeCharts"), Icon: IconChartPie },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("handwriting-generator.name"),
                    description: tTools("handwriting-generator.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("handwriting-generator")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="handwriting-generator"
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<HandwritingWorkbenchSkeleton />}>
                        <HandwritingWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <HandwritingArticle />
                </Reveal>

                <RelatedTools toolId="handwriting-generator" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the paper from the URL.
 * Everything around it is prerendered.
 */
async function HandwritingWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const [parsed, locale] = await Promise.all([
        searchParams.then((query) => handwritingSearchParamsSchema.safeParse(query)),
        getLocale(),
    ]);
    const data = parsed.success ? parsed.data : {};
    // Only the server knows whether the model, its counter and its check are all
    // there. Without them the rest of the tool works and the button is left out.
    const aiReady =
        isVisionWorkerConfigured() &&
        isAiReadQuotaConfigured() &&
        Boolean(process.env.TURNSTILE_SECRET);

    return (
        <HandwritingWorkbench
            initialPaper={data.paper ?? DEFAULT_OPTIONS.paper}
            initialFormat={data.format ?? DEFAULT_OPTIONS.format}
            initialLanguage={locale === "bn" ? "ben" : "eng"}
            aiSiteKey={aiReady ? (process.env.NEXT_PUBLIC_TURNSTILE_KEY ?? null) : null}
        />
    );
}
