import { IconCurrencyDollarOff, IconEyeOff, IconShieldLock, IconTool } from "@tabler/icons-react";
import { getTranslations } from "next-intl/server";

import { staggerDelay } from "@/components/motion/motion-tokens";
import { Reveal } from "@/components/motion/reveal";
import { getToolCatalogStats } from "@/modules/tools/domain/tool-catalog";

export async function StatGrid() {
    const t = await getTranslations("overview.stats");
    const stats = getToolCatalogStats();

    const tiles = [
        {
            key: "clientSide",
            // Counted from the catalog rather than written down: the moment a
            // server-backed tool ships, a hand-typed "100%" becomes a false
            // claim nobody is reminded to correct.
            value: t("clientSide.value", {
                browserOnly: stats.browserOnly,
                available: stats.available,
            }),
            label: t("clientSide.label"),
            hint: t("clientSide.hint"),
            Icon: IconShieldLock,
        },
        {
            key: "tracking",
            value: t("tracking.value"),
            label: t("tracking.label"),
            hint: t("tracking.hint"),
            Icon: IconEyeOff,
        },
        {
            key: "tools",
            value: t("tools.value", { count: stats.available }),
            label: t("tools.label"),
            hint: t("tools.hint", { planned: stats.planned }),
            Icon: IconTool,
        },
        {
            key: "cost",
            value: t("cost.value"),
            label: t("cost.label"),
            hint: t("cost.hint"),
            Icon: IconCurrencyDollarOff,
        },
    ];

    return (
        <section aria-label={t("title")}>
            <ul className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
                {tiles.map((tile, index) => (
                    <Reveal
                        key={tile.key}
                        as="li"
                        delay={staggerDelay(index)}
                        className="bg-card ring-border/70 flex h-full flex-col gap-0.5 rounded-2xl p-3 ring-1 ring-inset sm:gap-1 sm:p-4"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="font-heading text-lg font-semibold tracking-tight tabular-nums sm:text-2xl">
                                {tile.value}
                            </span>
                            <tile.Icon
                                className="text-muted-foreground/70 size-4"
                                stroke={1.7}
                                aria-hidden="true"
                            />
                        </div>
                        <span className="text-[0.8125rem] font-medium">{tile.label}</span>
                        <span className="text-muted-foreground hidden text-xs leading-relaxed sm:block">
                            {tile.hint}
                        </span>
                    </Reveal>
                ))}
            </ul>
        </section>
    );
}
