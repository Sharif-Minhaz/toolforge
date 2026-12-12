import { IconChevronRight } from "@tabler/icons-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";

export type LegalSection = {
    readonly id: string;
    readonly title: string;
    readonly body: string;
};

/**
 * The page shape shared by the privacy policy and the terms: a breadcrumb, a
 * heading with its subtitle and revision date, then titled paragraphs.
 *
 * Lifted when the second document needed it (rule 39), and kept to what the two
 * share. Each page still owns its copy, its sections and its contact line.
 * Server-rendered and static: the revision date is a constant passed in, never
 * the clock.
 */
export async function LegalDocument({
    eyebrow,
    title,
    subtitle,
    updated,
    sections,
    contact,
    idPrefix,
}: {
    eyebrow: string;
    title: string;
    subtitle: string;
    updated: string;
    sections: readonly LegalSection[];
    contact: { title: string; body: ReactNode };
    idPrefix: string;
}) {
    const tNav = await getTranslations("nav");

    return (
        <div className="flex flex-col gap-10 lg:gap-12">
            <header className="flex flex-col gap-4">
                <nav aria-label={tNav("breadcrumb")}>
                    <ol className="text-muted-foreground flex items-center gap-1 text-xs">
                        <li>
                            <Link
                                href="/"
                                className="hover:text-foreground focus-visible:ring-ring rounded transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none"
                            >
                                {tNav("overview")}
                            </Link>
                        </li>
                        <li aria-hidden="true">
                            <IconChevronRight className="size-3.5" stroke={2} />
                        </li>
                        <li className="text-foreground">{eyebrow}</li>
                    </ol>
                </nav>

                <div className="flex flex-col gap-3">
                    <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
                    <p className="text-muted-foreground text-[0.9375rem] leading-7 sm:text-base">
                        {subtitle}
                    </p>
                    <p className="text-muted-foreground text-xs">{updated}</p>
                </div>
            </header>

            <article className="flex flex-col gap-8">
                {sections.map((section) => (
                    <section
                        key={section.id}
                        aria-labelledby={`${idPrefix}-${section.id}`}
                        className="flex flex-col gap-2"
                    >
                        <h2
                            id={`${idPrefix}-${section.id}`}
                            className="text-lg font-semibold tracking-tight"
                        >
                            {section.title}
                        </h2>
                        <p className="text-muted-foreground text-[0.9375rem] leading-7">
                            {section.body}
                        </p>
                    </section>
                ))}

                <section aria-labelledby={`${idPrefix}-contact`} className="flex flex-col gap-2">
                    <h2 id={`${idPrefix}-contact`} className="text-lg font-semibold tracking-tight">
                        {contact.title}
                    </h2>
                    <p className="text-muted-foreground text-[0.9375rem] leading-7">
                        {contact.body}
                    </p>
                </section>
            </article>
        </div>
    );
}
