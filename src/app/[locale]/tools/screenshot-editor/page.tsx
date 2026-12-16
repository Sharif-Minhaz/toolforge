import { IconArrowUpRight, IconBrowser, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import {
    ScreenshotEditorArticle,
    getScreenshotEditorFaqEntries,
} from "@/modules/screenshot-editor/components/screenshot-editor-article";
import { ScreenshotEditorWorkbench } from "@/modules/screenshot-editor/components/screenshot-editor-workbench";
import { ScreenshotEditorWorkbenchSkeleton } from "@/modules/screenshot-editor/components/screenshot-editor-workbench-skeleton";
import { DEFAULT_OUTPUT } from "@/modules/screenshot-editor/domain/constants";
import { screenshotSearchParamsSchema } from "@/modules/screenshot-editor/validation/screenshot-options";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { isRemoteImageImportConfigured } from "@/modules/tools/repository/remote-image-quota";

const TOOL_PATH = "/tools/screenshot-editor";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("screenshotEditor.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("screenshot-editor")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type ScreenshotEditorPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function ScreenshotEditorToolPage({
    params,
    searchParams,
}: ScreenshotEditorPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("screenshotEditor.hero"),
        getTranslations("tools"),
        getScreenshotEditorFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeMarks"), Icon: IconArrowUpRight },
        { label: t("badgeFrame"), Icon: IconBrowser },
        { label: t("badgeOffline"), Icon: IconWorldOff },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("screenshot-editor.name"),
                    description: tTools("screenshot-editor.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("screenshot-editor")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="screenshot-editor"
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<ScreenshotEditorWorkbenchSkeleton />}>
                        <ScreenshotEditorWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <ScreenshotEditorArticle />
                </Reveal>

                <RelatedTools toolId="screenshot-editor" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the output format from the URL.
 * Everything around it is prerendered.
 */
async function ScreenshotEditorWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = screenshotSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};

    return (
        <ScreenshotEditorWorkbench
            initialOutput={{ ...DEFAULT_OUTPUT, format: data.format ?? DEFAULT_OUTPUT.format }}
            urlImportEnabled={isRemoteImageImportConfigured()}
        />
    );
}
