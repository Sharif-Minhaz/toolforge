"use client";

import { useEffect, useRef } from "react";

import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { releaseCanvas } from "@/modules/tools/domain/canvas";
import { renderTyped } from "../domain/render";
import type { SignatureStyle } from "../types";

/** Sharp on a dense screen without drawing the download's largest size on every change. */
const PREVIEW_SCALE = 2;

type TypedPreviewProps = {
    readonly name: string;
    readonly style: SignatureStyle;
    readonly family: string;
    readonly ink: string;
    readonly label: string;
    /** Whether the last drawing failed, usually a typeface that could not be fetched. */
    readonly onFailed: (failed: boolean) => void;
};

/** The typed signature, drawn by the same code as the download. */
export function TypedPreview({ name, style, family, ink, label, onFailed }: TypedPreviewProps) {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        let current = true;

        renderTyped(name, style, family, ink, PREVIEW_SCALE)
            .then((drawn) => {
                const canvas = ref.current;

                // A slower face can land after a later choice; only the last one counts.
                if (current && canvas !== null && drawn !== null) {
                    canvas.width = drawn.width;
                    canvas.height = drawn.height;
                    canvas.getContext("2d")?.drawImage(drawn, 0, 0);
                }

                releaseCanvas(drawn);

                if (current) {
                    onFailed(false);
                }
            })
            .catch((caught: unknown) => {
                logEvent("error", "signature.preview_failed", { error: describeError(caught) });

                if (current) {
                    onFailed(true);
                }
            });

        return () => {
            current = false;
        };
    }, [name, style, family, ink, onFailed]);

    return (
        <canvas
            ref={ref}
            width={1}
            height={1}
            role="img"
            aria-label={label}
            className="block max-h-36 max-w-full object-contain"
        />
    );
}
