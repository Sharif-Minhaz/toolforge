"use client";

import { IconDownload } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { promptInstall, useInstallStatus } from "@/modules/pwa/components/install-store";

/**
 * The install card's button. Unlike the hero's, it never disappears: a card with
 * no action would read as broken. Where the browser offers no dialog — already
 * installed, unsupported, iOS — a press says how to install instead.
 */
export function InstallChannelAction() {
    const tInstall = useTranslations("pwa.install");
    const t = useTranslations("overview.channels");
    const status = useInstallStatus();
    const [hintShown, setHintShown] = useState(false);
    const hint =
        status === "ios"
            ? tInstall("hintIos")
            : status === "menu"
              ? tInstall("hintMenu")
              : t("pwa.hint");

    return (
        <div className="flex flex-col items-start gap-2">
            <Button
                type="button"
                className="h-9 px-3.5"
                aria-expanded={status === "ready" ? undefined : hintShown}
                onClick={() => {
                    if (status === "ready") {
                        void promptInstall();
                    } else {
                        setHintShown((shown) => !shown);
                    }
                }}
            >
                <IconDownload className="size-4" stroke={1.9} aria-hidden="true" />
                {tInstall("button")}
            </Button>
            {hintShown && status !== "ready" && (
                <p role="status" className="text-muted-foreground text-[0.8125rem] leading-relaxed">
                    {hint}
                </p>
            )}
        </div>
    );
}
