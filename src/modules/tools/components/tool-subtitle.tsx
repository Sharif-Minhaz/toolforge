"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * A tool's subtitle. Below `sm` it is held to two lines, and one that does not
 * fit gets "See more" at the end of the second: a press anywhere on the
 * paragraph opens it, and another closes it. From `sm` up it is plain text.
 *
 * The server sends the two-line version, so the page does not move when the
 * button arrives.
 */
export function ToolSubtitle({ children }: { children: string }) {
    const t = useTranslations("toolSource");
    const [expanded, setExpanded] = useState(false);
    const [cutOff, setCutOff] = useState(false);
    const textRef = useRef<HTMLParagraphElement>(null);

    useEffect(() => {
        const text = textRef.current;

        // Open, nothing is cut off, and measuring would take "See less" away.
        if (text === null || expanded) {
            return;
        }

        const measure = () => setCutOff(text.scrollHeight > text.clientHeight + 1);
        const observer = new ResizeObserver(measure);

        observer.observe(text);
        // The web font can push the text onto a third line without resizing the box.
        document.fonts.addEventListener("loadingdone", measure);

        return () => {
            observer.disconnect();
            document.fonts.removeEventListener("loadingdone", measure);
        };
    }, [expanded]);

    return (
        <div className="text-muted-foreground relative text-[0.8125rem] leading-5 sm:text-base sm:leading-7">
            <p
                ref={textRef}
                className={cn(expanded ? "max-sm:inline" : "line-clamp-2 sm:line-clamp-none")}
            >
                {children}
            </p>
            {cutOff && (
                <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpanded((open) => !open)}
                    // Either way the press covers the whole paragraph, not just the label.
                    className={cn(
                        "text-foreground cursor-pointer font-medium sm:hidden",
                        expanded ? "ml-1.5 after:absolute after:inset-0" : "absolute inset-0",
                    )}
                >
                    {expanded ? (
                        t("seeLess")
                    ) : (
                        <span className="bg-background before:to-background absolute right-0 bottom-0 pl-1 before:absolute before:inset-y-0 before:right-full before:w-8 before:bg-linear-to-r before:from-transparent">
                            {t("seeMore")}
                        </span>
                    )}
                </button>
            )}
        </div>
    );
}
