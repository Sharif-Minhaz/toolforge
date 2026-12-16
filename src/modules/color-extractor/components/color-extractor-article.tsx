import { getTranslations } from "next-intl/server";

import {
    ARTICLE_TAGS,
    ArticleExample,
    ArticleSection,
    PLAIN_TAGS,
    PROSE,
} from "@/modules/tools/components/article-section";
import { FaqAccordion, type FaqEntry } from "@/modules/tools/components/faq-accordion";

/**
 * Question/answer pairs, shared by the FAQ section and its structured data. A
 * marked-up answer is read twice from one message: `t.rich` for the panel,
 * `t.markup` for the JSON-LD.
 */
export async function getColorExtractorFaqEntries(): Promise<FaqEntry[]> {
    const t = await getTranslations("colorExtractor.article");

    return [
        { question: t("faq.q1"), answer: t("faq.a1") },
        { question: t("faq.q2"), answer: t("faq.a2") },
        { question: t("faq.q3"), answer: t("faq.a3") },
        { question: t("faq.q4"), answer: t("faq.a4") },
        { question: t("faq.q5"), answer: t("faq.a5") },
        {
            question: t("faq.q6"),
            answer: t.markup("faq.a6", PLAIN_TAGS),
            answerNode: t.rich("faq.a6", ARTICLE_TAGS),
        },
    ];
}

export async function ColorExtractorArticle() {
    const [t, faqs] = await Promise.all([
        getTranslations("colorExtractor.article"),
        getColorExtractorFaqEntries(),
    ]);

    return (
        <article className="flex min-w-0 flex-col gap-7 sm:gap-12">
            <ArticleSection id="howItWorks" title={t("howItWorks.title")}>
                <div className={PROSE}>
                    <p>{t.rich("howItWorks.p1", ARTICLE_TAGS)}</p>
                    <ArticleExample>{t.rich("howItWorks.example", ARTICLE_TAGS)}</ArticleExample>
                    <p>{t("howItWorks.p2")}</p>
                </div>
            </ArticleSection>

            <ArticleSection id="faq" title={t("faq.title")}>
                <FaqAccordion items={faqs} />
            </ArticleSection>
        </article>
    );
}
