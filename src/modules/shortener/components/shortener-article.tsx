import { getTranslations } from "next-intl/server";

import {
    ARTICLE_TAGS,
    ArticleExample,
    ArticleSection,
    PROSE,
} from "@/modules/tools/components/article-section";
import { FaqAccordion, type FaqEntry } from "@/modules/tools/components/faq-accordion";
import { MAX_TARGET_URL_LENGTH, SLUG_LENGTH } from "@/modules/short-links/domain/constants";

/** Question/answer pairs, shared by the FAQ section and its structured data. */
export async function getShortenerFaqEntries(): Promise<FaqEntry[]> {
    const t = await getTranslations("shortener.article");

    return [
        { question: t("faq.q1"), answer: t("faq.a1") },
        { question: t("faq.q2"), answer: t("faq.a2") },
        { question: t("faq.q3"), answer: t("faq.a3") },
        { question: t("faq.q4"), answer: t("faq.a4") },
        { question: t("faq.q5"), answer: t("faq.a5") },
        { question: t("faq.q6"), answer: t("faq.a6") },
        { question: t("faq.q7"), answer: t("faq.a7") },
    ];
}

export async function ShortenerArticle() {
    const [t, faqs] = await Promise.all([
        getTranslations("shortener.article"),
        getShortenerFaqEntries(),
    ]);

    return (
        <article className="flex min-w-0 flex-col gap-7 sm:gap-12">
            <ArticleSection id="understanding" title={t("understanding.title")}>
                <div className={PROSE}>
                    <p>
                        {t.rich("understanding.p1", {
                            ...ARTICLE_TAGS,
                            length: SLUG_LENGTH,
                        })}
                    </p>
                    <ArticleExample>{t.rich("understanding.example", ARTICLE_TAGS)}</ArticleExample>
                    <p>
                        {t.rich("understanding.p2", {
                            ...ARTICLE_TAGS,
                            limit: MAX_TARGET_URL_LENGTH,
                        })}
                    </p>
                </div>
            </ArticleSection>

            <ArticleSection id="faq" title={t("faq.title")}>
                <FaqAccordion items={faqs} />
            </ArticleSection>
        </article>
    );
}
