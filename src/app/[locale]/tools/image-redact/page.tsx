import { IconEyeOff, IconHistory, IconWorldOff } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import {
    getImageRedactFaqEntries,
    ImageRedactArticle,
} from "@/modules/image-redact/components/image-redact-article";
import { ImageRedactWorkbench } from "@/modules/image-redact/components/image-redact-workbench";
import { ImageRedactWorkbenchSkeleton } from "@/modules/image-redact/components/image-redact-workbench-skeleton";
import { DEFAULT_OPTIONS } from "@/modules/image-redact/domain/constants";
import { redactSearchParamsSchema } from "@/modules/image-redact/validation/redact-options";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";
import { isRemoteImageImportConfigured } from "@/modules/tools/repository/remote-image-quota";

const TOOL_PATH = "/tools/image-redact";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("imageRedact.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("image-redact")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type ImageRedactPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function ImageRedactToolPage({ params, searchParams }: ImageRedactPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("imageRedact.hero"),
        getTranslations("tools"),
        getImageRedactFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeKinds"), Icon: IconEyeOff },
        { label: t("badgeOffline"), Icon: IconWorldOff },
        { label: t("badgeUndo"), Icon: IconHistory },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("image-redact.name"),
                    description: tTools("image-redact.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("image-redact")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="image-redact"
                    eyebrow={t("eyebrow")}
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<ImageRedactWorkbenchSkeleton />}>
                        <ImageRedactWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <ImageRedactArticle />
                </Reveal>

                <RelatedTools toolId="image-redact" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the output format from the URL.
 * Everything around it is prerendered.
 */
async function ImageRedactWorkbenchSection({ searchParams }: { searchParams: SearchParams }) {
    const parsed = redactSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};

    return (
        <ImageRedactWorkbench
            initialOptions={{
                format: data.format ?? DEFAULT_OPTIONS.format,
                quality: data.quality ?? DEFAULT_OPTIONS.quality,
            }}
            urlImportEnabled={isRemoteImageImportConfigured()}
        />
    );
}
