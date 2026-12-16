"use client";

import { IconArrowsLeftRight, IconArrowsUpDown } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { OptionsDisclosure } from "@/modules/tools/components/workbench-step";
import { getByteLength } from "@/modules/tools/domain/byte-size";
import { getCharsetLabel, isEncodable, type CharsetId } from "@/modules/tools/domain/charsets";
import { copyText, type CopyResult } from "@/modules/tools/domain/clipboard";
import { saveFile } from "@/modules/tools/domain/file-saver";
import { DEFAULT_URL_CHARSET, DEFAULT_URL_OPTIONS, MAX_URL_INPUT_BYTES } from "../domain/constants";
import { convert, type UrlConversionResult } from "../domain/convert";
import { createUrlExportFile } from "../domain/export";
import type { UrlConversionOptions, UrlEncodeProfile, UrlMode, UrlSource } from "../types";
import { ConversionOptions } from "./conversion-options";
import { InputPanel, type LoadedFile } from "./input-panel";
import { ModeSelector } from "./mode-selector";
import { OutputPanel } from "./output-panel";

type UrlWorkbenchProps = {
    initialMode: UrlMode;
    initialText: string;
    initialProfile: UrlEncodeProfile;
    initialCharset: CharsetId;
};

export function UrlWorkbench({
    initialMode,
    initialText,
    initialProfile,
    initialCharset,
}: UrlWorkbenchProps) {
    const t = useTranslations("url.workbench");
    const tToast = useTranslations("url.toast");
    const tErrors = useTranslations("url.errors");
    const byteLabel = useByteLabel();

    const modeLabelId = useId();
    const inputId = useId();
    const outputId = useId();

    const [mode, setMode] = useState<UrlMode>(initialMode);
    const [text, setText] = useState(initialText);
    const [file, setFile] = useState<LoadedFile | null>(null);
    const [options, setOptions] = useState<UrlConversionOptions>({
        ...DEFAULT_URL_OPTIONS,
        profile: initialProfile,
        charset: initialCharset,
    });

    function describeFailure(failure: Extract<UrlConversionResult, { ok: false }>): string {
        const charset = getCharsetLabel(options.charset);

        const message = (() => {
            switch (failure.reason) {
                case "invalid_escape":
                    return tErrors("invalidEscape", { position: failure.position ?? 1 });
                case "truncated_escape":
                    return tErrors("truncatedEscape", { position: failure.position ?? 1 });
                case "undecodable_text":
                    return tErrors("undecodableText", { charset });
                case "unencodable_character":
                    return failure.position === undefined
                        ? tErrors("unencodableCharset", { charset })
                        : tErrors("unencodableCharacter", {
                              position: failure.position,
                              charset,
                          });
                case "unsupported_charset":
                    return tErrors("unsupportedCharset", { charset });
                case "too_large":
                    return tErrors("tooLarge", { limit: byteLabel(MAX_URL_INPUT_BYTES) });
            }
        })();

        return failure.line === undefined
            ? message
            : tErrors("onLine", { line: failure.line, message });
    }

    function updateOptions(patch: Partial<UrlConversionOptions>) {
        setOptions((current) => ({ ...current, ...patch }));
    }

    function handleModeChange(next: UrlMode) {
        setMode(next);

        // Decode offers sets that cannot be written, so carrying one into the
        // encode direction would leave the picker on a value it no longer
        // lists. UTF-8 is the safe landing spot.
        if (next === "encode" && !isEncodable(options.charset)) {
            updateOptions({ charset: DEFAULT_URL_CHARSET });
        }
    }

    // Converting on every keystroke would re-encode the whole buffer for each
    // character, which a low-powered device feels immediately. The typed value
    // settles first; a file, being a single event, converts straight away.
    const settledText = useDebouncedValue(text);
    const pending = settledText !== text;

    const source: UrlSource = file
        ? { kind: "file", name: file.name, bytes: file.bytes }
        : { kind: "text", text: settledText };

    // Pure and deterministic, so the server-rendered pass already carries the
    // result and hydration has nothing to reconcile.
    const result = convert({ mode, source, options });
    // Falls back to a UTF-8 measure only when the conversion failed and the
    // real figure is unknown.
    const inputBytes = result.ok
        ? result.inputBytes
        : file
          ? file.bytes.length
          : getByteLength(settledText);
    const output = result.ok ? result.output : "";
    const error = result.ok ? null : describeFailure(result);
    const swappable = result.ok && result.output.length > 0;

    function handleClear() {
        setText("");
        setFile(null);
    }

    async function handleFileSelect(selected: File) {
        if (selected.size > MAX_URL_INPUT_BYTES) {
            toast.error(
                tErrors("fileTooLarge", {
                    name: selected.name,
                    limit: byteLabel(MAX_URL_INPUT_BYTES),
                }),
            );

            return;
        }

        try {
            const buffer = await selected.arrayBuffer();

            setFile({ name: selected.name, bytes: new Uint8Array(buffer) });
            toast.success(tToast("fileLoaded", { name: selected.name }));
        } catch (caught) {
            logEvent("error", "url.file_read_failed", { error: describeError(caught) });
            toast.error(tErrors("fileUnreadable"));
        }
    }

    /** Feeds the result back in as input, so encode → decode is one click. */
    function handleSwap() {
        if (!swappable) {
            return;
        }

        setText(output);
        setFile(null);

        // Form data writes a space as `+`, so reading that output back needs
        // the matching switch. Only ever turned on — never off, which would
        // undo a deliberate choice.
        if (mode === "encode" && options.profile === "form" && !options.plusAsSpace) {
            updateOptions({ plusAsSpace: true });
        }

        setMode(mode === "encode" ? "decode" : "encode");
    }

    function reportCopyFailure(failure: Extract<CopyResult, { ok: false }>) {
        const message =
            failure.reason === "empty"
                ? tToast("copyFailedEmpty")
                : failure.reason === "unsupported"
                  ? tToast("copyFailedUnsupported")
                  : tToast("copyFailedDenied");

        toast.error(message);
    }

    async function handleCopy() {
        const copied = await copyText(output);

        if (!copied.ok) {
            reportCopyFailure(copied);

            return;
        }

        toast.success(tToast("copied"));
    }

    function handleDownload() {
        const exported = createUrlExportFile({ mode, content: output, generatedAt: new Date() });

        try {
            saveFile(exported);
            toast.success(tToast("downloaded", { filename: exported.filename }));
        } catch (caught) {
            logEvent("error", "url.download_failed", { mode, error: describeError(caught) });
            toast.error(tToast("downloadFailed"));
        }
    }

    return (
        <Card className="[--card-spacing:--spacing(3)] sm:[--card-spacing:--spacing(6)]">
            <CardContent className="flex flex-col gap-4 sm:gap-6">
                {/* Which way, then how — the how folded away, so the input and
                    its result are the first things on screen. */}
                <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-2">
                        <Label id={modeLabelId} className="text-muted-foreground text-xs">
                            {t("modeLabel")}
                        </Label>
                        <ModeSelector
                            value={mode}
                            onChange={handleModeChange}
                            labelId={modeLabelId}
                        />
                    </div>

                    {mode === "decode" && (
                        <p className="text-muted-foreground text-xs leading-relaxed">
                            {t("decodeHint")}
                        </p>
                    )}

                    <OptionsDisclosure>
                        <ConversionOptions
                            mode={mode}
                            options={options}
                            fileSource={file !== null}
                            onChange={updateOptions}
                        />
                    </OptionsDisclosure>
                </div>

                {/* Step 1 beside step 2 on a wide screen, so the start and the
                    end of the tool are read together; stacked on a narrow one. */}
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                    <InputPanel
                        mode={mode}
                        text={text}
                        file={file}
                        inputId={inputId}
                        inputBytes={inputBytes}
                        onTextChange={setText}
                        onFileSelect={handleFileSelect}
                        onClear={handleClear}
                    />

                    <div className="flex items-center gap-3 lg:flex-col lg:pt-10">
                        <span
                            aria-hidden="true"
                            className="bg-border h-px flex-1 lg:h-auto lg:w-px"
                        />
                        <Tooltip>
                            <TooltipTrigger
                                render={
                                    <button
                                        type="button"
                                        onClick={handleSwap}
                                        disabled={!swappable}
                                        aria-label={t("swap")}
                                        className={cn(
                                            buttonVariants({ variant: "outline", size: "icon-sm" }),
                                            "rounded-full",
                                        )}
                                    />
                                }
                            >
                                <IconArrowsUpDown
                                    className="size-4 lg:hidden"
                                    stroke={1.75}
                                    aria-hidden="true"
                                />
                                <IconArrowsLeftRight
                                    className="hidden size-4 lg:block"
                                    stroke={1.75}
                                    aria-hidden="true"
                                />
                            </TooltipTrigger>
                            <TooltipContent side="top">{t("swap")}</TooltipContent>
                        </Tooltip>
                        <span
                            aria-hidden="true"
                            className="bg-border h-px flex-1 lg:h-auto lg:w-px"
                        />
                    </div>

                    <OutputPanel
                        outputId={outputId}
                        output={output}
                        outputBytes={result.ok ? result.outputBytes : 0}
                        passes={result.ok ? result.passes : 1}
                        error={error}
                        pending={pending}
                        onCopy={handleCopy}
                        onDownload={handleDownload}
                    />
                </div>
            </CardContent>
        </Card>
    );
}
