"use client";

import { IconArrowMerge, IconArrowsSplit2, IconEye, IconEyeOff } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { canJoin, joinNext, relabel, splitLetter, toggleUse } from "../domain/letters";
import type { CleanPage, Letter } from "../types";
import { LetterThumb } from "./letter-thumb";

type Filter = "all" | "check";

type LetterGridProps = {
    readonly page: CleanPage;
    readonly letters: readonly Letter[];
    readonly onChange: (letters: readonly Letter[]) => void;
};

/**
 * Every letter found in a photo with the name it was given. The name is an
 * input, so a wrong one is typed over in place; cutting, joining and leaving out
 * act on whichever letter was touched last.
 */
export function LetterGrid({ page, letters, onChange }: LetterGridProps) {
    const t = useTranslations("handwritingGenerator.letters");
    const filterLabelId = useId();

    const [filter, setFilter] = useState<Filter>("all");
    const [picked, setPicked] = useState<number | null>(null);

    const toCheck = letters.filter((letter) => !letter.use).length;
    const letter = picked === null ? undefined : letters[picked];

    const tools = [
        {
            key: "use",
            label: letter?.use === false ? t("use") : t("leaveOut"),
            Icon: letter?.use === false ? IconEye : IconEyeOff,
            enabled: letter !== undefined && letter.label !== "",
            run: (index: number) => onChange(toggleUse(letters, index)),
        },
        {
            key: "join",
            label: t("join"),
            Icon: IconArrowMerge,
            enabled: picked !== null && canJoin(letters, picked),
            run: (index: number) => onChange(joinNext(letters, index)),
        },
        {
            key: "split",
            label: t("split"),
            Icon: IconArrowsSplit2,
            enabled: letter !== undefined,
            run: (index: number) => onChange(splitLetter(page, letters, index)),
        },
    ] as const;

    return (
        <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="w-full sm:w-64">
                    <span id={filterLabelId} className="sr-only">
                        {t("filterLabel")}
                    </span>
                    <SegmentedControl<Filter>
                        size="sm"
                        labelId={filterLabelId}
                        layoutId="handwriting-letter-filter"
                        value={filter}
                        onChange={setFilter}
                        options={[
                            { value: "all", label: t("all", { count: letters.length }) },
                            { value: "check", label: t("check", { count: toCheck }) },
                        ]}
                    />
                </div>
                <div className="flex flex-wrap gap-1.5">
                    {tools.map(({ key, label, Icon, enabled, run }) => (
                        <Button
                            key={key}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!enabled}
                            onClick={() => picked !== null && run(picked)}
                        >
                            <Icon className="size-3.5" stroke={1.8} aria-hidden="true" />
                            {label}
                        </Button>
                    ))}
                </div>
            </div>

            <ul className="grid max-h-80 grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1.5 overflow-y-auto p-0.5">
                {letters.map((item, index) =>
                    filter === "check" && item.use && index !== picked ? null : (
                        <li
                            // A cut letter takes its place in the photo with it, and its
                            // name changes while it is being typed, so neither can be a key.
                            key={`${item.patches[0]}:${item.rect.x}:${item.rect.y}:${item.rect.width}`}
                            className={cn(
                                "ring-border/70 flex min-w-0 flex-col items-stretch gap-1 rounded-lg p-1 ring-1 ring-inset",
                                !item.use && "ring-brand-amber",
                                index === picked && "ring-primary bg-primary/5 ring-2",
                            )}
                        >
                            <button
                                type="button"
                                tabIndex={-1}
                                aria-hidden="true"
                                onClick={() => setPicked(index)}
                                className={cn(
                                    "grid h-11 min-w-0 place-items-center rounded bg-white p-1",
                                    !item.use && "opacity-45",
                                )}
                            >
                                <LetterThumb page={page} letter={item} />
                            </button>
                            <Input
                                value={item.label}
                                aria-label={t(item.use ? "name" : "nameUnused", {
                                    position: index + 1,
                                })}
                                autoCapitalize="none"
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck={false}
                                onFocus={(event) => {
                                    setPicked(index);
                                    event.target.select();
                                }}
                                onChange={(event) =>
                                    onChange(relabel(letters, index, event.target.value))
                                }
                                className="h-7 px-1 text-center text-sm leading-[1.3]"
                            />
                        </li>
                    ),
                )}
            </ul>

            <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">{t("hint")}</p>
        </div>
    );
}
