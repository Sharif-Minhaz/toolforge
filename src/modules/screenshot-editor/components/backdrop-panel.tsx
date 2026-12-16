"use client";

import { IconBan } from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { ColorField } from "@/modules/tools/components/color-field";
import { OptionSelect, OptionSwitch } from "@/modules/tools/components/option-controls";
import { OptionSlider } from "@/modules/tools/components/option-slider";
import { isHexColor } from "@/modules/tools/domain/readable-ink";
import { GRADIENTS, gradientCss, isGradient } from "../domain/backdrops";
import { DEFAULT_SCENE, MAX_ADDRESS_LENGTH } from "../domain/constants";
import {
    ASPECTS,
    BACKDROPS,
    WINDOW_FRAMES,
    type Aspect,
    type SceneStyle,
    type WindowFrame,
} from "../types";

type BackdropPanelProps = {
    style: SceneStyle;
    disabled: boolean;
    onChange: (patch: Partial<SceneStyle>) => void;
};

/** What goes behind and around the picture. */
export function BackdropPanel({ style, disabled, onChange }: BackdropPanelProps) {
    const t = useTranslations("screenshotEditor.scene");
    const format = useFormatter();
    const backdropLabelId = useId();
    const addressId = useId();

    const open = style.backdrop !== "none";
    const percent = (value: number) => format.number(value / 100, { style: "percent" });
    const solid = isHexColor(style.backdropColor)
        ? style.backdropColor
        : DEFAULT_SCENE.backdropColor;

    return (
        <div className="flex min-w-0 flex-col gap-4">
            <div
                role="group"
                aria-labelledby={backdropLabelId}
                className="flex min-w-0 flex-col gap-2"
            >
                <span id={backdropLabelId} className="text-muted-foreground text-xs leading-[1.3]">
                    {t("backdropLabel")}
                </span>
                <div className="grid grid-cols-5 gap-2">
                    {BACKDROPS.map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={style.backdrop === value}
                            aria-label={t(`backdrops.${value}`)}
                            title={t(`backdrops.${value}`)}
                            disabled={disabled}
                            onClick={() => onChange({ backdrop: value })}
                            style={
                                isGradient(value)
                                    ? { backgroundImage: gradientCss(GRADIENTS[value]) }
                                    : value === "custom"
                                      ? { backgroundColor: solid }
                                      : undefined
                            }
                            className={cn(
                                "ring-border/70 text-muted-foreground grid h-9 place-items-center rounded-lg ring-1 ring-inset disabled:opacity-60",
                                value === "clear" && "bg-checkerboard",
                                style.backdrop === value &&
                                    "outline-primary outline-2 outline-offset-2",
                            )}
                        >
                            {value === "none" && (
                                <IconBan className="size-4" stroke={1.8} aria-hidden="true" />
                            )}
                        </button>
                    ))}
                </div>
            </div>

            {style.backdrop === "custom" && (
                <ColorField
                    label={t("backdropColor")}
                    value={style.backdropColor}
                    swatch={solid}
                    disabled={disabled}
                    onChange={(backdropColor) => onChange({ backdropColor })}
                />
            )}

            <OptionSelect<WindowFrame>
                label={t("frameLabel")}
                value={style.frame}
                values={WINDOW_FRAMES}
                disabled={disabled}
                items={Object.fromEntries(
                    WINDOW_FRAMES.map((value) => [value, t(`frames.${value}`)]),
                )}
                onChange={(frame) => onChange({ frame })}
            />

            {(style.frame === "browser" || style.frame === "window") && (
                <OptionSwitch
                    label={t("darkFrame")}
                    hint={t("darkFrameHint")}
                    checked={style.darkFrame}
                    disabled={disabled}
                    onCheckedChange={(darkFrame) => onChange({ darkFrame })}
                />
            )}

            {style.frame === "browser" && (
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor={addressId} className="text-muted-foreground text-xs">
                        {t("addressLabel")}
                    </Label>
                    <Input
                        id={addressId}
                        value={style.address}
                        maxLength={MAX_ADDRESS_LENGTH}
                        placeholder="example.com"
                        disabled={disabled}
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(event) => onChange({ address: event.target.value })}
                    />
                </div>
            )}

            {open && (
                <>
                    <OptionSelect<Aspect>
                        label={t("aspectLabel")}
                        hint={t("aspectHint")}
                        value={style.aspect}
                        values={ASPECTS}
                        disabled={disabled}
                        items={Object.fromEntries(
                            ASPECTS.map((value) => [value, value === "auto" ? t("auto") : value]),
                        )}
                        onChange={(aspect) => onChange({ aspect })}
                    />
                    {(["padding", "radius", "shadow"] as const).map((key) => (
                        <OptionSlider
                            key={key}
                            label={t(key)}
                            value={style[key]}
                            min={0}
                            max={100}
                            display={percent(style[key])}
                            disabled={disabled || (key === "radius" && style.frame === "phone")}
                            onChange={(value) => onChange({ [key]: value })}
                        />
                    ))}
                </>
            )}
        </div>
    );
}
