"use client";

import { IconAlertTriangle, IconClipboardCheck, IconDownload } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ByteSize } from "@/modules/tools/components/byte-size";
import { StatusStrip } from "@/modules/tools/components/status-strip";
import { RESULT_TRAY, StepLabel } from "@/modules/tools/components/workbench-step";
import type { HtmlMarkdownMode } from "../types";

type OutputPanelProps = {
    mode: HtmlMarkdownMode;
    outputId: string;
    output: string;
    outputBytes: number;
    /** Already-localised failure of the conversion itself, or `null`. */
    error: string | null;
    /**
     * Already-localised notice naming what was thrown away — a `<script>`, a
     * stylesheet. Not an error: the conversion succeeded, and it succeeded by
     * discarding something the reader may not have meant to lose.
     */
    removedNotice: string | null;
    /** True while the debounced input has yet to reach the converter. */
    pending: boolean;
    onCopy: () => void;
    onDownload: () => void;
};

export function OutputPanel({
    mode,
    outputId,
    output,
    outputBytes,
    error,
    removedNotice,
    pending,
    onCopy,
    onDownload,
}: OutputPanelProps) {
    const t = useTranslations("htmlMarkdown.workbench");
    const empty = output.length === 0;

    return (
        <div className={RESULT_TRAY}>
            <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                <StepLabel step={2} htmlFor={outputId}>
                    {t(`outputLabels.${mode}`)}
                </StepLabel>

                <div className="flex items-center gap-1.5 max-sm:flex-wrap">
                    {error === null && (
                        <ByteSize
                            bytes={outputBytes}
                            className="text-muted-foreground mr-1 font-mono text-[0.6875rem] tabular-nums"
                        />
                    )}
                    <Button size="sm" onClick={onCopy} disabled={empty}>
                        <IconClipboardCheck className="size-3.5" stroke={1.8} aria-hidden="true" />
                        {t("copy")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={onDownload} disabled={empty}>
                        <IconDownload className="size-3.5" stroke={1.8} aria-hidden="true" />
                        {t("download")}
                    </Button>
                </div>
            </div>

            {error === null ? (
                <Textarea
                    id={outputId}
                    readOnly
                    value={output}
                    placeholder={t("outputPlaceholder")}
                    spellCheck={false}
                    // Dimmed rather than emptied while the debounce settles, so
                    // the panel never flashes between two valid results.
                    className={cn(
                        "bg-card max-h-96 min-h-44 resize-y rounded-lg font-mono text-[0.8125rem] leading-6",
                        "transition-opacity duration-200",
                        pending && "opacity-55",
                    )}
                />
            ) : (
                <p
                    role="alert"
                    className={cn(
                        "text-destructive ring-destructive/30 bg-destructive/8 flex min-h-44 items-start gap-2.5 rounded-xl p-3 text-[0.8125rem] leading-6 ring-1 ring-inset",
                        "transition-opacity duration-200",
                        pending && "opacity-55",
                    )}
                >
                    <IconAlertTriangle
                        className="mt-0.5 size-4 shrink-0"
                        stroke={1.9}
                        aria-hidden="true"
                    />
                    {error}
                </p>
            )}

            {removedNotice !== null && <StatusStrip tone="warning" message={removedNotice} />}
        </div>
    );
}
