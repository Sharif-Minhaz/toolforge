"use client";

import { IconLock, IconLockOpen, type IconProps } from "@tabler/icons-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import type { ComponentType } from "react";

import { cn } from "@/lib/utils";
import { RSA_CRYPT_DIRECTIONS, type RsaCryptDirection } from "../types";

const DIRECTION_ICONS: Record<RsaCryptDirection, ComponentType<IconProps>> = {
    encrypt: IconLock,
    decrypt: IconLockOpen,
};

type DirectionSelectorProps = {
    value: RsaCryptDirection;
    onChange: (direction: RsaCryptDirection) => void;
    labelId: string;
};

export function DirectionSelector({ value, onChange, labelId }: DirectionSelectorProps) {
    const t = useTranslations("rsaEncrypt.workbench");

    return (
        <div
            role="radiogroup"
            aria-labelledby={labelId}
            className="bg-muted/70 ring-border/60 grid grid-cols-2 gap-1 rounded-xl p-1 ring-1 ring-inset"
        >
            {RSA_CRYPT_DIRECTIONS.map((direction) => {
                const selected = direction === value;
                const Icon = DIRECTION_ICONS[direction];

                return (
                    <button
                        key={direction}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => onChange(direction)}
                        className={cn(
                            "relative flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 py-1 text-[0.8125rem] font-medium sm:gap-2 sm:px-2 sm:text-sm",
                            "transition-colors duration-200 outline-none",
                            "focus-visible:ring-ring focus-visible:ring-2",
                            selected
                                ? "text-foreground"
                                : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {/* Its own `layoutId`. Two shared-layout indicators
                            answering to the same name make both vanish, and the
                            AES workbench already owns `aes-direction-indicator`. */}
                        {selected && (
                            <motion.span
                                layoutId="rsa-crypt-direction-indicator"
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
                            {t(`directions.${direction}`)}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
