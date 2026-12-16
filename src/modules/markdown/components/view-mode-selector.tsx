"use client";

import { IconColumns2, IconEye, IconPencil, type IconProps } from "@tabler/icons-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import type { ComponentType } from "react";

import { cn } from "@/lib/utils";
import { MARKDOWN_VIEW_MODES, type MarkdownViewMode } from "../types";

const MODE_ICONS: Record<MarkdownViewMode, ComponentType<IconProps>> = {
    editor: IconPencil,
    split: IconColumns2,
    preview: IconEye,
};

type ViewModeSelectorProps = {
    value: MarkdownViewMode;
    onChange: (mode: MarkdownViewMode) => void;
    labelId: string;
};

export function ViewModeSelector({ value, onChange, labelId }: ViewModeSelectorProps) {
    const t = useTranslations("markdown.workbench");

    return (
        <div
            role="radiogroup"
            aria-labelledby={labelId}
            className="bg-muted/70 ring-border/60 grid grid-cols-3 gap-1 rounded-xl p-1 ring-1 ring-inset"
        >
            {MARKDOWN_VIEW_MODES.map((mode) => {
                const selected = mode === value;
                const Icon = MODE_ICONS[mode];

                return (
                    <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => onChange(mode)}
                        className={cn(
                            "relative flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 py-1 text-[0.8125rem] font-medium sm:px-2",
                            "transition-colors duration-200 outline-none",
                            "focus-visible:ring-ring focus-visible:ring-2",
                            selected
                                ? "text-foreground"
                                : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {selected && (
                            <motion.span
                                layoutId="markdown-view-indicator"
                                transition={{ type: "spring", stiffness: 480, damping: 38 }}
                                className="bg-card ring-border absolute inset-0 rounded-lg shadow-[0_1px_2px_oklch(0_0_0/0.08)] ring-1"
                            />
                        )}
                        <Icon
                            className="relative size-4 shrink-0"
                            stroke={1.8}
                            aria-hidden="true"
                        />
                        <span className="relative min-w-0 text-center leading-[1.3] wrap-break-word">
                            {t(`views.${mode}`)}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
