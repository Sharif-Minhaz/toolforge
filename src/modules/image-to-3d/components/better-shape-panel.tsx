"use client";

import { IconAlertTriangle, IconCube3dSphere, IconX } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useOnline } from "@/hooks/use-online";
import { OnlineRequiredNote } from "@/modules/tools/components/online-required-note";

import type { SculptRun } from "./use-sculptor";

type BetterShapePanelProps = {
    /** The object was told from its background, which sculpting cannot do without. */
    readonly isCutOut: boolean;
    readonly run: SculptRun;
    /** Which of the two is on show, once there are two. */
    readonly shown: "quick" | "better";
    readonly hasBetter: boolean;
    readonly onStart: () => void;
    readonly onCancel: () => void;
    readonly onShow: (shown: "quick" | "better") => void;
};

/**
 * The offer under a model built from parts: the same photo again, sculpted whole.
 *
 * Where the photo goes is said before it is pressed. Pressing Generate sent a copy to one
 * place, and this sends one to another.
 */
export function BetterShapePanel({
    isCutOut,
    run,
    shown,
    hasBetter,
    onStart,
    onCancel,
    onShow,
}: BetterShapePanelProps) {
    const t = useTranslations("imageTo3d.better");
    const online = useOnline();

    if (run.status === "running") {
        return (
            <div className={PANEL}>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <p className="text-sm font-medium" role="status">
                        {t(`phase_${run.phase}`)}
                    </p>
                    <div
                        role="progressbar"
                        aria-label={t(`phase_${run.phase}`)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
                    >
                        <div className="bg-primary/60 h-full w-full animate-pulse rounded-full motion-reduce:animate-none" />
                    </div>
                    <p className={NOTE}>
                        {t("elapsed", { seconds: run.seconds })}
                        {run.phase === "wake" ? ` ${t("wakes")}` : null}
                    </p>
                </div>
                <Button variant="outline" size="sm" onClick={onCancel} className="shrink-0">
                    <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
                    {t("cancel")}
                </Button>
            </div>
        );
    }

    if (hasBetter) {
        const other = shown === "better" ? "quick" : "better";

        return (
            <div className={PANEL}>
                <p className={`${NOTE} flex-1`}>{t(`${shown}Shown`)}</p>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onShow(other)}
                    className="shrink-0"
                >
                    {t(`${other}Show`)}
                </Button>
            </div>
        );
    }

    return (
        <div className={PANEL}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-sm font-medium">{t("title")}</p>
                <p className={NOTE}>
                    {isCutOut
                        ? t("offer")
                        : t.rich("needsCutOut", {
                              link: (chunks) => (
                                  <Link
                                      href="/tools/background-remover"
                                      className="text-foreground underline underline-offset-4"
                                  >
                                      {chunks}
                                  </Link>
                              ),
                          })}
                </p>
                {run.status === "failed" && (
                    <p
                        role="alert"
                        className="text-destructive flex items-start gap-1.5 text-xs leading-[1.5]"
                    >
                        <IconAlertTriangle
                            className="mt-0.5 size-3.5 shrink-0"
                            stroke={1.8}
                            aria-hidden="true"
                        />
                        {t(run.reason)}
                    </p>
                )}
                {isCutOut && !online && <OnlineRequiredNote kind="feature" />}
            </div>
            {isCutOut && (
                <Button variant="outline" onClick={onStart} disabled={!online} className="shrink-0">
                    <IconCube3dSphere className="size-4" stroke={1.8} aria-hidden="true" />
                    {t("start")}
                </Button>
            )}
        </div>
    );
}

const PANEL =
    "bg-muted/30 ring-border/70 flex min-w-0 flex-col items-start gap-3 rounded-xl px-4 py-3 ring-1 ring-inset sm:flex-row sm:items-center";
const NOTE = "text-muted-foreground text-xs leading-[1.5] tabular-nums";
