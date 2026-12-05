import { IconCheck, IconLock, IconShieldLock } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import {
    getProtectPdfFaqEntries,
    ProtectPdfArticle,
} from "@/modules/protect-pdf/components/protect-pdf-article";
import { ProtectPdfWorkbench } from "@/modules/protect-pdf/components/protect-pdf-workbench";
import { ProtectPdfWorkbenchSkeleton } from "@/modules/protect-pdf/components/protect-pdf-workbench-skeleton";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";

const TOOL_PATH = "/tools/protect-pdf";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([getTranslations("protectPdf.meta"), getLocale()]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("protect-pdf")?.keywords,
    });
}

type ProtectPdfPageProps = {
    params: LocaleParams;
};

export default async function ProtectPdfToolPage({ params }: ProtectPdfPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("protectPdf.hero"),
        getTranslations("tools"),
        getProtectPdfFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeCipher"), Icon: IconLock },
        { label: t("badgeLocal"), Icon: IconShieldLock },
        { label: t("badgeChecked"), Icon: IconCheck },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("protect-pdf.name"),
                    description: tTools("protect-pdf.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("protect-pdf")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="protect-pdf"
                    eyebrow={t("eyebrow")}
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                {/* No search params to read — the workbench is wholly client state — so
                    it needs no request-time section and prerenders with the page. */}
                <FadeIn delay={0.06}>
                    <Suspense fallback={<ProtectPdfWorkbenchSkeleton />}>
                        <ProtectPdfWorkbench />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <ProtectPdfArticle />
                </Reveal>

                <RelatedTools toolId="protect-pdf" />
            </div>
        </>
    );
}
