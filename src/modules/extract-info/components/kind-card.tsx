"use client";

import { useFormatter, useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { IconCopyButton } from "@/modules/tools/components/copy-button";
import type { InfoKind, KindResult } from "../types";

/** How many rows are drawn. The list is cut here; copy and download still carry every value. */
export const RENDER_LIMIT = 200;

type KindCardProps = {
    readonly kind: InfoKind;
    readonly result: KindResult;
    readonly copied: boolean;
    readonly onCopy: () => void;
    /** Dimmed while a typed value has yet to settle. */
    readonly pending: boolean;
};

/**
 * One kind's findings: its name and counts, a copy button, and the list. The
 * list scrolls inside the card, so three kinds never push each other off the
 * screen, and every row says how many times it appeared and — for a phone — which
 * region it is, and what it looked like in the text when that differs from the
 * canonical form.
 */
export function KindCard({ kind, result, copied, onCopy, pending }: KindCardProps) {
    const t = useTranslations("extractInfo.workbench");
    const tKinds = useTranslations("extractInfo.kinds");
    const format = useFormatter();

    const shown = result.items.slice(0, RENDER_LIMIT);

    return (
        <section
            aria-label={tKinds(kind)}
            className={cn(
                "bg-card ring-border/70 flex min-w-0 flex-col gap-2 rounded-xl p-3 ring-1 ring-inset",
                "transition-opacity duration-200",
                pending && "opacity-55",
            )}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h3 className="text-[0.875rem] leading-[1.3] font-medium">{tKinds(kind)}</h3>
                    <p className="text-muted-foreground text-[0.6875rem] leading-[1.4] tabular-nums">
                        {t("summary", {
                            distinct: result.distinct,
                            occurrences: format.number(result.occurrences),
                        })}
                    </p>
                </div>
                <IconCopyButton
                    copied={copied}
                    disabled={result.items.length === 0}
                    aria-label={`${t("copy")} — ${tKinds(kind)}`}
                    onClick={onCopy}
                />
            </div>

            <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                {t(`hints.${kind}`)}
            </p>

            {shown.length === 0 ? (
                <p className="text-muted-foreground text-[0.8125rem]">{t("none")}</p>
            ) : (
                <ul className="flex max-h-64 min-w-0 flex-col gap-1 overflow-y-auto">
                    {shown.map((item) => (
                        <li
                            key={item.normalized}
                            className="bg-muted/30 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md px-2 py-1.5"
                        >
                            <span className="min-w-0 font-mono text-[0.8125rem] break-all">
                                {item.normalized}
                            </span>
                            {item.region !== undefined && (
                                <span className="bg-muted text-muted-foreground rounded px-1.5 py-px text-[0.625rem] font-medium">
                                    {t(`region.${item.region}`)}
                                </span>
                            )}
                            {item.count > 1 && (
                                <span className="text-muted-foreground font-mono text-[0.6875rem] tabular-nums">
                                    {t("times", { count: format.number(item.count) })}
                                </span>
                            )}
                            {item.written !== item.normalized && (
                                <span className="text-muted-foreground w-full text-[0.6875rem] break-all">
                                    {t("writtenAs", { written: item.written })}
                                </span>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            {result.items.length > shown.length && (
                <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                    {t("showing", {
                        shown: format.number(shown.length),
                        total: format.number(result.distinct),
                    })}
                </p>
            )}
        </section>
    );
}
