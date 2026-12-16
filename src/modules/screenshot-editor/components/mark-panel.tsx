"use client";

import { IconTrash } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { ColorField } from "@/modules/tools/components/color-field";
import { InputLimitMeter, useInputLimit } from "@/modules/tools/components/input-limit-meter";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { isHexColor } from "@/modules/tools/domain/readable-ink";
import { DEFAULT_MARK_COLOR, MARK_COLORS, MAX_LABEL_LENGTH } from "../domain/constants";
import { MARK_SIZES, type Mark, type MarkKind, type MarkSize } from "../types";

/** In the order of `MARK_COLORS`. */
const COLOR_NAMES = ["red", "orange", "green", "blue", "black", "white"] as const;

/** Marks that change what is under them and so have no colour of their own. */
const COLORLESS: readonly MarkKind[] = ["blur", "pixelate", "spotlight"];

type MarkPanelProps = {
    /** What is being set: the selected mark's kind, or the one the next drag draws. */
    kind: MarkKind;
    selected: Mark | null;
    color: string;
    size: MarkSize;
    /** The label just placed, whose text is ready to be typed over. */
    focusLabelOf: string | null;
    disabled: boolean;
    onColor: (color: string) => void;
    /** A colour still being typed or dragged; `onSettle` records it. */
    onColorDraft: (color: string) => void;
    onSize: (size: MarkSize) => void;
    onText: (text: string) => void;
    onSettle: () => void;
    onRemove: () => void;
};

/** Colour, size and text, for the selected mark or for the next one drawn. */
export function MarkPanel({
    kind,
    selected,
    color,
    size,
    focusLabelOf,
    disabled,
    onColor,
    onColorDraft,
    onSize,
    onText,
    onSettle,
    onRemove,
}: MarkPanelProps) {
    const t = useTranslations("screenshotEditor.marks");
    const textId = useId();
    const colorLabelId = useId();
    const sizeLabelId = useId();

    const label = selected?.kind === "text" ? selected : null;
    const limit = useInputLimit(label?.text.length ?? 0, MAX_LABEL_LENGTH);

    return (
        <div className="bg-muted/30 ring-border/70 flex min-w-0 flex-col gap-3 rounded-xl p-3 ring-1 ring-inset">
            <div className="flex min-h-8 items-center justify-between gap-3">
                <p className="min-w-0 text-sm font-medium">
                    {selected === null
                        ? t("next", { kind: t(`kinds.${kind}`) })
                        : t(`kinds.${kind}`)}
                </p>
                {selected !== null && (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={disabled}
                        onClick={onRemove}
                        className="text-destructive"
                    >
                        <IconTrash className="size-3.5" stroke={1.8} aria-hidden="true" />
                        {t("remove")}
                    </Button>
                )}
            </div>

            {label !== null && (
                <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={textId} className="text-muted-foreground text-xs">
                            {t("textLabel")}
                        </Label>
                        <InputLimitMeter reading={limit} />
                    </div>
                    <Input
                        // Remounted per label, so `autoFocus` acts on each new one.
                        key={label.id}
                        id={textId}
                        value={label.text}
                        maxLength={MAX_LABEL_LENGTH}
                        disabled={disabled}
                        autoComplete="off"
                        autoFocus={focusLabelOf === label.id}
                        onFocus={(event) => event.currentTarget.select()}
                        onChange={(event) => onText(event.target.value)}
                        onBlur={onSettle}
                    />
                </div>
            )}

            {!COLORLESS.includes(kind) && (
                <div className="flex min-w-0 flex-col gap-2">
                    <span id={colorLabelId} className="text-muted-foreground text-xs leading-[1.3]">
                        {t("colorLabel")}
                    </span>
                    <div
                        role="group"
                        aria-labelledby={colorLabelId}
                        className="flex flex-wrap items-center gap-2"
                    >
                        {MARK_COLORS.map((swatch, index) => (
                            <button
                                key={swatch}
                                type="button"
                                aria-pressed={color === swatch}
                                aria-label={t(`colors.${COLOR_NAMES[index]}`)}
                                title={t(`colors.${COLOR_NAMES[index]}`)}
                                disabled={disabled}
                                style={{ backgroundColor: swatch }}
                                onClick={() => onColor(swatch)}
                                className={cn(
                                    "ring-border size-7 rounded-full ring-1",
                                    color === swatch &&
                                        "outline-primary outline-2 outline-offset-2",
                                )}
                            />
                        ))}
                    </div>
                    <div onBlur={onSettle} className="max-w-44">
                        <ColorField
                            label={t("colorCustom")}
                            value={color}
                            swatch={isHexColor(color) ? color : DEFAULT_MARK_COLOR}
                            disabled={disabled}
                            onChange={onColorDraft}
                        />
                    </div>
                </div>
            )}

            <div className="flex min-w-0 flex-col gap-1.5">
                <Label id={sizeLabelId} className="text-muted-foreground text-xs">
                    {kind === "blur" || kind === "pixelate" ? t("strengthLabel") : t("sizeLabel")}
                </Label>
                <SegmentedControl<MarkSize>
                    size="sm"
                    labelId={sizeLabelId}
                    layoutId="screenshot-mark-size"
                    value={size}
                    onChange={onSize}
                    options={MARK_SIZES.map((value) => ({ value, label: t(`sizes.${value}`) }))}
                />
            </div>

            {(kind === "blur" || kind === "pixelate") && (
                <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                    {t("coverHint")}
                </p>
            )}
        </div>
    );
}
