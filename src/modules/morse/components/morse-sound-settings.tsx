"use client";

import { IconAdjustmentsHorizontal, IconRestore } from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import {
    DEFAULT_MORSE_PLAYBACK,
    MORSE_FREQUENCY_RANGE,
    MORSE_VOLUME_RANGE,
    MORSE_WPM_RANGE,
} from "../domain/constants";
import type { MorsePlaybackSettings } from "../types";

type MorseSoundSettingsProps = {
    settings: MorsePlaybackSettings;
    onChange: (patch: Partial<MorsePlaybackSettings>) => void;
    onReset: () => void;
};

function sliderValue(value: number | readonly number[]): number {
    return typeof value === "number" ? value : (value[0] ?? 0);
}

type SettingRowProps = {
    label: string;
    reading: string;
    hint?: string;
    min: number;
    max: number;
    step?: number;
    value: number;
    onValueChange: (value: number) => void;
};

function SettingRow({
    label,
    reading,
    hint,
    min,
    max,
    step = 1,
    value,
    onValueChange,
}: SettingRowProps) {
    const labelId = useId();
    const hintId = useId();

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
                <span id={labelId} className="text-[0.8125rem] font-medium">
                    {label}
                </span>
                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                    {reading}
                </span>
            </div>
            <Slider
                aria-labelledby={labelId}
                aria-describedby={hint === undefined ? undefined : hintId}
                min={min}
                max={max}
                step={step}
                value={value}
                onValueChange={(next) => onValueChange(sliderValue(next))}
            />
            {hint !== undefined && (
                <p id={hintId} className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                    {hint}
                </p>
            )}
        </div>
    );
}

/**
 * Speed, Farnsworth spacing, pitch and volume, behind one button so the
 * toolbar stays one row on a wide screen. Speed settles on the next Play;
 * pitch and volume reach a message that is already sounding.
 */
export function MorseSoundSettings({ settings, onChange, onReset }: MorseSoundSettingsProps) {
    const t = useTranslations("morse.player.settings");
    const formatter = useFormatter();

    const isDefault =
        settings.wpm === DEFAULT_MORSE_PLAYBACK.wpm &&
        settings.effectiveWpm === DEFAULT_MORSE_PLAYBACK.effectiveWpm &&
        settings.frequency === DEFAULT_MORSE_PLAYBACK.frequency &&
        settings.volume === DEFAULT_MORSE_PLAYBACK.volume;

    return (
        <Popover>
            <PopoverTrigger className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
                <IconAdjustmentsHorizontal className="size-4" stroke={1.8} aria-hidden="true" />
                {t("open")}
            </PopoverTrigger>
            <PopoverContent
                align="start"
                className="w-80 max-w-[calc(100vw-1.5rem)] gap-4 p-3 sm:p-4"
            >
                <p className="text-sm font-medium">{t("title")}</p>

                <SettingRow
                    label={t("wpm")}
                    reading={t("wpmReading", { value: formatter.number(settings.wpm) })}
                    hint={t("wpmHint")}
                    min={MORSE_WPM_RANGE.min}
                    max={MORSE_WPM_RANGE.max}
                    value={settings.wpm}
                    onValueChange={(wpm) =>
                        // The Farnsworth speed follows the character speed down,
                        // and stays put when it goes up.
                        onChange({ wpm, effectiveWpm: Math.min(settings.effectiveWpm, wpm) })
                    }
                />

                <SettingRow
                    label={t("effectiveWpm")}
                    reading={t("wpmReading", { value: formatter.number(settings.effectiveWpm) })}
                    hint={t("effectiveWpmHint")}
                    min={MORSE_WPM_RANGE.min}
                    max={settings.wpm}
                    value={settings.effectiveWpm}
                    onValueChange={(effectiveWpm) => onChange({ effectiveWpm })}
                />

                <SettingRow
                    label={t("frequency")}
                    reading={t("frequencyReading", { value: formatter.number(settings.frequency) })}
                    min={MORSE_FREQUENCY_RANGE.min}
                    max={MORSE_FREQUENCY_RANGE.max}
                    step={MORSE_FREQUENCY_RANGE.step}
                    value={settings.frequency}
                    onValueChange={(frequency) => onChange({ frequency })}
                />

                <SettingRow
                    label={t("volume")}
                    reading={t("volumeReading", { value: formatter.number(settings.volume) })}
                    min={MORSE_VOLUME_RANGE.min}
                    max={MORSE_VOLUME_RANGE.max}
                    value={settings.volume}
                    onValueChange={(volume) => onChange({ volume })}
                />

                <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                    {t("appliesHint")}
                </p>

                <div>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onReset}
                        disabled={isDefault}
                        className="text-muted-foreground hover:text-foreground"
                    >
                        <IconRestore className="size-3.5" stroke={1.8} aria-hidden="true" />
                        {t("reset")}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
