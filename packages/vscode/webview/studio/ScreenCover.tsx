import { useEffect, useRef, useState } from "preact/hooks";

import { keyStep, patternBackground, stepPattern } from "@/modules/screen-tester/domain/patterns";
import { SCREEN_PATTERNS, type ScreenPattern } from "@/modules/screen-tester/types";

import { humanise } from "../../src/core/controls";
import { text, type Language } from "../strings";

/**
 * Covers the page in one colour at a time, to find dead and stuck pixels. The
 * colours are the test's output, not theme chrome, so they are raw on purpose.
 */
function Cover({
    pattern,
    custom,
    onStep,
    onClose,
    legend,
}: {
    pattern: ScreenPattern;
    custom: string;
    onStep: (direction: "next" | "previous") => void;
    onClose: () => void;
    legend: string;
}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const background = patternBackground(pattern, custom);

    useEffect(() => {
        const onKey = (event: KeyboardEvent): void => {
            if (event.key === "Escape") {
                onClose();

                return;
            }

            const step = keyStep(event.key);

            if (step !== null) {
                event.preventDefault();
                onStep(step);
            }
        };

        window.addEventListener("keydown", onKey);

        return () => window.removeEventListener("keydown", onKey);
    }, [onStep, onClose]);

    // The checkerboard is drawn in device pixels: a CSS one blurs to grey on a scaled display.
    useEffect(() => {
        const canvas = canvasRef.current;

        if (pattern !== "checker" || canvas === null) {
            return;
        }

        const ratio = window.devicePixelRatio || 1;

        canvas.width = Math.round(canvas.clientWidth * ratio);
        canvas.height = Math.round(canvas.clientHeight * ratio);

        const context = canvas.getContext("2d");

        if (context === null) {
            return;
        }

        const image = context.createImageData(canvas.width, canvas.height);

        for (let y = 0; y < canvas.height; y += 1) {
            for (let x = 0; x < canvas.width; x += 1) {
                const value = (x + y) % 2 === 0 ? 0 : 255;
                const at = (y * canvas.width + x) * 4;

                image.data[at] = value;
                image.data[at + 1] = value;
                image.data[at + 2] = value;
                image.data[at + 3] = 255;
            }
        }

        context.putImageData(image, 0, 0);
    }, [pattern]);

    return (
        <div
            class="screen-cover"
            role="presentation"
            ref={(element) => {
                if (element !== null) {
                    element.style.background = background ?? "#000000";
                }
            }}
            onClick={() => onStep("next")}
        >
            {pattern === "checker" ? <canvas class="screen-canvas" ref={canvasRef} /> : null}
            <span class="screen-legend">{legend}</span>
        </div>
    );
}

/** The whole of a cover page: it steps through the colours until Esc, then asks the host to close it. */
export function ScreenCover({
    language,
    custom,
    onClose,
}: {
    language: Language;
    custom: string;
    onClose: () => void;
}) {
    const [index, setIndex] = useState(0);
    const pattern = SCREEN_PATTERNS[index] ?? "black";

    return (
        <Cover
            pattern={pattern}
            custom={custom}
            onStep={(direction) => setIndex((current) => stepPattern(current, direction))}
            onClose={onClose}
            legend={`${humanise(pattern)} · ${index + 1} / ${SCREEN_PATTERNS.length} · ${text(language, "scLegend")}`}
        />
    );
}
