"use client";

import {
    IconDownload,
    IconFileUpload,
    IconLoader2,
    IconSparkles,
    IconX,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { InputLimitMeter, useInputLimit } from "@/modules/tools/components/input-limit-meter";
import { OptionSwitch } from "@/modules/tools/components/option-controls";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { useCopyFeedback } from "@/modules/tools/components/use-copy-feedback";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { RESULT_TRAY, StepLabel } from "@/modules/tools/components/workbench-step";
import { copyText, type CopyResult } from "@/modules/tools/domain/clipboard";
import { extractDocumentText } from "@/modules/tools/domain/document-text";
import { saveFile } from "@/modules/tools/domain/file-saver";
import { describeText } from "@/modules/tools/domain/text-stats";
import { SOURCE_FORMATS, type ExtractionFailureReason } from "@/modules/tools/types";
import { DOCUMENT_LIMITS, EXTRACT_SAMPLE, MAX_EXTRACT_INPUT_LENGTH } from "../domain/constants";
import { createExportFile, valuesOf } from "../domain/export";
import { extractInfo } from "../domain/extract";
import { INFO_KINDS, type ExportFormat, type ExtractOptions, type InfoKind } from "../types";
import { KindCard } from "./kind-card";

/** A hint to the picker, never the check: the bytes decide in `tools/domain/document-text.ts`. */
const ACCEPT = [
    ".txt",
    ".text",
    ...SOURCE_FORMATS.filter((format) => format !== "txt").map((format) => `.${format}`),
].join(",");

/** What the hint lists. Extensions are data, not copy, so they stay out of the catalogue. */
const FORMAT_LIST = SOURCE_FORMATS.map((format) => `.${format}`).join(" ");

type Document =
    | { readonly phase: "idle" }
    | { readonly phase: "reading"; readonly name: string }
    | {
          readonly phase: "read";
          readonly name: string;
          readonly characters: number;
          readonly truncated: boolean;
      }
    | { readonly phase: "failed"; readonly reason: ExtractionFailureReason };

type ExtractInfoWorkbenchProps = {
    initialText: string;
    initialOptions: ExtractOptions;
};

export function ExtractInfoWorkbench({ initialText, initialOptions }: ExtractInfoWorkbenchProps) {
    const t = useTranslations("extractInfo.workbench");
    const tKinds = useTranslations("extractInfo.kinds");
    const tToast = useTranslations("extractInfo.toast");
    const tErrors = useTranslations("extractInfo.errors");
    const formatter = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const statusId = useId();
    const fileId = useId();

    const [text, setText] = useState(initialText);
    const [options, setOptions] = useState<ExtractOptions>(initialOptions);
    const [document, setDocument] = useState<Document>({ phase: "idle" });
    const [copied, markCopied] = useCopyFeedback<InfoKind>();

    const { ref: resultRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    // Not capped: a document is pasted whole, and a trimmed one silently loses its
    // last page. `extractInfo` refuses past the ceiling instead.
    const inputLimit = useInputLimit(text.length, MAX_EXTRACT_INPUT_LENGTH);

    // Only the typed value settles; the switch and a file apply at once.
    const settledText = useDebouncedValue(text);
    const pending = settledText !== text;

    // Pure and deterministic, so the server-rendered pass already carries the
    // result and hydration has nothing to reconcile.
    const result = extractInfo(settledText, options);
    const inputStats = describeText(settledText);
    const reading = document.phase === "reading";

    function describeFailure(reason: ExtractionFailureReason): string {
        return reason === "too_large"
            ? tErrors("too_large", { limit: byteLabel(DOCUMENT_LIMITS.maxBytes) })
            : tErrors(reason);
    }

    async function handleFile(files: readonly File[]) {
        const [file] = files;

        if (file === undefined || reading) {
            return;
        }

        if (file.size > DOCUMENT_LIMITS.maxBytes) {
            setDocument({ phase: "failed", reason: "too_large" });

            return;
        }

        setDocument({ phase: "reading", name: file.name });

        try {
            const read = await extractDocumentText(
                file.name,
                new Uint8Array(await file.arrayBuffer()),
                DOCUMENT_LIMITS,
            );

            if (!read.ok) {
                setDocument({ phase: "failed", reason: read.reason });

                return;
            }

            setText(read.text);
            setDocument({
                phase: "read",
                name: file.name,
                characters: read.text.length,
                truncated: read.truncated,
            });
            scrollToResult();
        } catch (caught) {
            // A reader throwing past its own guards — a PDF.js chunk that failed to
            // load, say — is still an unreadable file to the person holding it.
            logEvent("error", "extract_info.read_failed", { error: describeError(caught) });
            setDocument({ phase: "failed", reason: "unreadable" });
        }
    }

    function reportCopyFailure(failure: Extract<CopyResult, { ok: false }>) {
        toast.error(
            failure.reason === "empty"
                ? tToast("copyFailedEmpty")
                : failure.reason === "unsupported"
                  ? tToast("copyFailedUnsupported")
                  : tToast("copyFailedDenied"),
        );
    }

    async function handleCopy(kind: InfoKind) {
        if (!result.ok) {
            return;
        }

        const copiedText = await copyText(valuesOf(result, kind));

        if (!copiedText.ok) {
            reportCopyFailure(copiedText);

            return;
        }

        markCopied(kind);
        toast.success(tToast("copied", { kind: tKinds(kind) }));
    }

    function handleDownload(format: ExportFormat) {
        if (!result.ok) {
            return;
        }

        const exported = createExportFile({ result, format, generatedAt: new Date() });

        try {
            saveFile(exported);
            toast.success(tToast("downloaded", { filename: exported.filename }));
        } catch (caught) {
            logEvent("error", "extract_info.download_failed", { error: describeError(caught) });
            toast.error(tToast("downloadFailed"));
        }
    }

    const totalFound = result.ok
        ? INFO_KINDS.reduce((total, kind) => total + result[kind].distinct, 0)
        : 0;

    const status: { tone: StatusTone; message: string } = (() => {
        if (document.phase === "failed") {
            return { tone: "error", message: describeFailure(document.reason) };
        }

        if (!result.ok) {
            return {
                tone: "error",
                message: tErrors("tooLong", { max: formatter.number(MAX_EXTRACT_INPUT_LENGTH) }),
            };
        }

        if (document.phase === "reading") {
            return { tone: "pending", message: t("reading", { name: document.name }) };
        }

        if (settledText.trim().length === 0) {
            return { tone: "idle", message: t("statusEmpty") };
        }

        if (document.phase === "read" && document.truncated) {
            return {
                tone: "warning",
                message: t("truncated", {
                    name: document.name,
                    limit: formatter.number(DOCUMENT_LIMITS.maxCharacters),
                }),
            };
        }

        return {
            tone: totalFound > 0 ? "success" : "idle",
            message: t("statusFound", {
                total: totalFound,
                characters: formatter.number(inputStats.characters),
            }),
        };
    })();

    return (
        <Card className="[--card-spacing:--spacing(3)] sm:[--card-spacing:--spacing(6)]">
            <CardContent className="flex flex-col gap-4 sm:gap-6">
                {/* Step 1 beside step 2 on a wide screen; stacked on a narrow one. */}
                <div className="grid gap-4 lg:grid-cols-2">
                    <div className="flex min-w-0 flex-col gap-3">
                        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                            <StepLabel step={1} htmlFor={inputId}>
                                {t("inputLabel")}
                            </StepLabel>
                            <div className="flex items-center gap-1.5 max-sm:flex-wrap">
                                <InputLimitMeter reading={inputLimit} className="max-sm:w-full" />
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setText(EXTRACT_SAMPLE);
                                        setDocument({ phase: "idle" });
                                    }}
                                    title={t("sampleLabel")}
                                    className="text-muted-foreground hover:text-foreground"
                                >
                                    <IconSparkles
                                        className="size-3.5"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                    {t("sample")}
                                </Button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setText("");
                                        setDocument({ phase: "idle" });
                                    }}
                                    disabled={text.length === 0}
                                    aria-label={t("clear")}
                                    className={cn(
                                        buttonVariants({ variant: "ghost", size: "icon-sm" }),
                                        "text-muted-foreground hover:text-foreground",
                                    )}
                                >
                                    <IconX className="size-4" stroke={1.9} aria-hidden="true" />
                                </button>
                            </div>
                        </div>

                        <Textarea
                            id={inputId}
                            value={text}
                            onChange={(event) => {
                                setText(event.target.value);
                                setDocument({ phase: "idle" });
                            }}
                            placeholder={t("placeholder")}
                            spellCheck={false}
                            autoComplete="off"
                            className="bg-card/70 max-h-96 min-h-48 resize-y rounded-xl font-mono text-[0.8125rem] leading-6"
                        />
                        <p
                            className={cn(
                                "text-muted-foreground font-mono text-[0.6875rem] tabular-nums",
                                "transition-opacity duration-200",
                                pending && "opacity-55",
                            )}
                        >
                            {t("stats", {
                                characters: formatter.number(inputStats.characters),
                                words: formatter.number(inputStats.words),
                                lines: formatter.number(inputStats.lines),
                            })}
                        </p>

                        <ImageDropzone
                            inputId={fileId}
                            title={
                                reading
                                    ? t("reading", {
                                          name: document.phase === "reading" ? document.name : "",
                                      })
                                    : t("dropTitle", { limit: byteLabel(DOCUMENT_LIMITS.maxBytes) })
                            }
                            hint={t("dropHint", { formats: FORMAT_LIST })}
                            accept={ACCEPT}
                            disabled={reading}
                            compact
                            describedById={statusId}
                            icon={reading ? IconLoader2 : IconFileUpload}
                            onFiles={(files) => void handleFile(files)}
                        />

                        <OptionSwitch
                            label={t("internationalLabel")}
                            hint={t("internationalHint")}
                            checked={options.internationalPhones}
                            onCheckedChange={(internationalPhones) =>
                                setOptions({ internationalPhones })
                            }
                        />
                    </div>

                    <div ref={resultRef} className={cn(RESULT_TRAY, "scroll-mt-24")}>
                        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                            <StepLabel step={2}>{t("resultLabel")}</StepLabel>

                            <div className="flex items-center gap-1.5">
                                <span className="text-muted-foreground text-xs">
                                    {t("download")}
                                </span>
                                {(["csv", "txt"] as const).map((format) => (
                                    <Button
                                        key={format}
                                        variant="outline"
                                        size="sm"
                                        onClick={() => handleDownload(format)}
                                        disabled={totalFound === 0}
                                    >
                                        <IconDownload
                                            className="size-3.5"
                                            stroke={1.8}
                                            aria-hidden="true"
                                        />
                                        {format === "csv" ? t("downloadCsv") : t("downloadTxt")}
                                    </Button>
                                ))}
                            </div>
                        </div>

                        {result.ok &&
                            INFO_KINDS.map((kind) => (
                                <KindCard
                                    key={kind}
                                    kind={kind}
                                    result={result[kind]}
                                    copied={copied === kind}
                                    pending={pending}
                                    onCopy={() => void handleCopy(kind)}
                                />
                            ))}

                        <StatusStrip
                            id={statusId}
                            tone={status.tone}
                            message={status.message}
                            className={cn(
                                "transition-opacity duration-200",
                                pending && "opacity-55",
                            )}
                        />
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
