import { IconLanguage, IconSignature, IconVector } from "@tabler/icons-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FadeIn, Reveal } from "@/components/motion/reveal";
import { enterLocale, type LocaleParams } from "@/i18n/route-locale";
import { JsonLd } from "@/modules/seo/components/json-ld";
import { buildPageMetadata } from "@/modules/seo/domain/metadata";
import { buildToolJsonLd } from "@/modules/seo/domain/structured-data";
import {
    SignatureGeneratorArticle,
    getSignatureGeneratorFaqEntries,
} from "@/modules/signature-generator/components/signature-generator-article";
import { SignatureGeneratorWorkbench } from "@/modules/signature-generator/components/signature-generator-workbench";
import { SignatureGeneratorWorkbenchSkeleton } from "@/modules/signature-generator/components/signature-generator-workbench-skeleton";
import { DEFAULT_STYLE } from "@/modules/signature-generator/domain/constants";
import { signatureSearchParamsSchema } from "@/modules/signature-generator/validation/signature-options";
import { RelatedTools } from "@/modules/tools/components/related-tools";
import { ToolPageHeader } from "@/modules/tools/components/tool-page-header";
import { getToolById } from "@/modules/tools/domain/tool-catalog";

const TOOL_PATH = "/tools/signature-generator";

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
    await enterLocale(params);
    const [t, locale] = await Promise.all([
        getTranslations("signatureGenerator.meta"),
        getLocale(),
    ]);

    return buildPageMetadata({
        title: t("title"),
        description: t("description"),
        path: TOOL_PATH,
        locale,
        keywords: getToolById("signature-generator")?.keywords,
    });
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type SignatureGeneratorPageProps = {
    params: LocaleParams;
    searchParams: SearchParams;
};

export default async function SignatureGeneratorToolPage({
    params,
    searchParams,
}: SignatureGeneratorPageProps) {
    await enterLocale(params);
    const [t, tTools, faqs, locale] = await Promise.all([
        getTranslations("signatureGenerator.hero"),
        getTranslations("tools"),
        getSignatureGeneratorFaqEntries(),
        getLocale(),
    ]);

    const badges = [
        { label: t("badgeModes"), Icon: IconSignature },
        { label: t("badgeBangla"), Icon: IconLanguage },
        { label: t("badgeFormats"), Icon: IconVector },
    ];

    return (
        <>
            <JsonLd
                data={buildToolJsonLd({
                    name: tTools("signature-generator.name"),
                    description: tTools("signature-generator.description"),
                    path: TOOL_PATH,
                    locale,
                    keywords: getToolById("signature-generator")?.keywords,
                    faqs,
                })}
            />

            <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12">
                <ToolPageHeader
                    toolId="signature-generator"
                    title={t("title")}
                    subtitle={t("subtitle")}
                    badges={badges}
                />

                <FadeIn delay={0.06}>
                    <Suspense fallback={<SignatureGeneratorWorkbenchSkeleton />}>
                        <SignatureGeneratorWorkbenchSection searchParams={searchParams} />
                    </Suspense>
                </FadeIn>

                <Reveal>
                    <SignatureGeneratorArticle />
                </Reveal>

                <RelatedTools toolId="signature-generator" />
            </div>
        </>
    );
}

/**
 * The request-time half of the page: reads the name and the handwriting from the URL.
 * Everything around it is prerendered.
 */
async function SignatureGeneratorWorkbenchSection({
    searchParams,
}: {
    searchParams: SearchParams;
}) {
    const parsed = signatureSearchParamsSchema.safeParse(await searchParams);
    const data = parsed.success ? parsed.data : {};

    return (
        <SignatureGeneratorWorkbench
            initialMode={data.mode ?? "type"}
            initialName={data.name ?? ""}
            initialFont={data.font ?? DEFAULT_STYLE.font}
        />
    );
}
