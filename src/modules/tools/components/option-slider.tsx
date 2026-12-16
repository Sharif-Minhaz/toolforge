"use client";

import { useId, type ReactNode } from "react";

import { Slider } from "@/components/ui/slider";

type OptionSliderProps = {
    label: ReactNode;
    hint?: ReactNode;
    value: number;
    min: number;
    max: number;
    step?: number;
    /** The value as the reader sees it: `84%`, `−12°`. Defaults to the bare number. */
    display?: string;
    disabled?: boolean;
    onChange: (value: number) => void;
    /** The pull ended. For a caller that records one undo step per pull. */
    onCommit?: () => void;
};

/** A labelled slider with its value on the right, beside `OptionSelect` and `OptionSwitch`. */
export function OptionSlider({
    label,
    hint,
    value,
    min,
    max,
    step = 1,
    display,
    disabled,
    onChange,
    onCommit,
}: OptionSliderProps) {
    const labelId = useId();

    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
                <span id={labelId} className="text-muted-foreground text-xs leading-[1.3]">
                    {label}
                </span>
                <span className="shrink-0 font-mono text-sm tabular-nums">{display ?? value}</span>
            </div>
            <Slider
                aria-labelledby={labelId}
                // An array, so the vendor component draws one thumb rather than two.
                value={[value]}
                min={min}
                max={max}
                step={step}
                disabled={disabled}
                onValueChange={(next) => onChange(Array.isArray(next) ? (next[0] ?? value) : next)}
                onValueCommitted={onCommit}
            />
            {hint !== undefined && (
                <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">{hint}</p>
            )}
        </div>
    );
}
