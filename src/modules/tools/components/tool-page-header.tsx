import { IconChevronRight, type TablerIcon } from "@tabler/icons-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { FadeIn } from "@/components/motion/reveal";
import { getToolById } from "../domain/tool-catalog";
import { toolSourceLinks } from "../domain/tool-source";
import type { ToolId } from "../types";
import { ToolSourceMenu } from "./tool-source-menu";

export type ToolHeaderBadge = {
    readonly label: string;
    readonly Icon: TablerIcon;
};

type ToolPageHeaderProps = {
    toolId: ToolId;
    title: string;
    subtitle: string;
    badges: readonly ToolHeaderBadge[];
};

/**
 * The top of every page under `/tools`: breadcrumb with the "Improve" menu
 * beside it, the title, the subtitle, and the badges. Static — it renders in
 * the prerendered shell, so nothing per-request may be passed in.
 *
 * Below `sm` it folds to a title row and two lines of subtitle: on a 320px
 * phone the full version took the whole first screen and the workbench started
 * under the fold. The breadcrumb's job is done there by the sticky bar, and the
 * badges repeat what the workbench and the FAQ say.
 */
export async function ToolPageHeader({ toolId, title, subtitle, badges }: ToolPageHeaderProps) {
    const [tNav, tCategories] = await Promise.all([
        getTranslations("nav"),
        getTranslations("categories"),
    ]);
    // The breadcrumb's last step is read from the catalog rather than passed
    // in, so moving a tool to another category moves its breadcrumb with it.
    const category = getToolById(toolId)?.category;

    return (
        <FadeIn className="relative flex flex-col gap-1.5 sm:gap-4">
            <div className="flex items-center justify-between gap-3 max-sm:absolute max-sm:top-0 max-sm:right-0">
                <nav aria-label={tNav("breadcrumb")} className="min-w-0 max-sm:hidden">
                    <ol className="text-muted-foreground flex flex-wrap items-center gap-1 text-xs">
                        <li>
                            <Link
                                href="/"
                                className="hover:text-foreground focus-visible:ring-ring rounded transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none"
                            >
                                {tNav("overview")}
                            </Link>
                        </li>
                        {category !== undefined && (
                            <>
                                <li aria-hidden="true">
                                    <IconChevronRight className="size-3.5" stroke={2} />
                                </li>
                                <li className="text-foreground">
                                    {tCategories(`${category}.name`)}
                                </li>
                            </>
                        )}
                    </ol>
                </nav>
                <ToolSourceMenu links={toolSourceLinks(toolId)} />
            </div>

            <div className="flex flex-col gap-1 sm:gap-3">
                {/* Clear of the "Improve" button, which sits in this row on a phone. */}
                <h1 className="text-xl leading-8 font-semibold tracking-tight max-sm:pr-11 sm:text-4xl sm:leading-10">
                    {title}
                </h1>
                <p className="text-muted-foreground line-clamp-2 text-[0.8125rem] leading-5 sm:line-clamp-none sm:text-base sm:leading-7">
                    {subtitle}
                </p>
            </div>

            <ul className="hidden flex-wrap items-center gap-x-4 gap-y-1.5 sm:flex">
                {badges.map(({ label, Icon }) => (
                    <li
                        key={label}
                        className="text-muted-foreground inline-flex items-center gap-1.5 text-xs"
                    >
                        <Icon className="size-3.5" stroke={1.9} aria-hidden="true" />
                        {label}
                    </li>
                ))}
            </ul>
        </FadeIn>
    );
}
