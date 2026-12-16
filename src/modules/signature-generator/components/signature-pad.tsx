"use client";

import { useEffect, useRef, type PointerEvent } from "react";

import { cn } from "@/lib/utils";
import { context2d } from "@/modules/tools/domain/canvas";
import { PAD } from "../domain/constants";
import { drawRibbon } from "../domain/render";
import { strokeToRibbon } from "../domain/ribbon";
import type { PenPoint, RibbonPoint } from "../types";

/** Drawn at twice its grid, so a line is sharp on a dense screen. */
const PAD_SCALE = 2;

type SignaturePadProps = {
    readonly strokes: readonly (readonly RibbonPoint[])[];
    readonly ink: string;
    readonly pen: number;
    readonly label: string;
    readonly describedById: string;
    readonly className?: string;
    readonly onStroke: (ribbon: readonly RibbonPoint[]) => void;
};

/** The surface a signature is drawn on. Finished strokes belong to the workbench. */
export function SignaturePad({
    strokes,
    ink,
    pen,
    label,
    describedById,
    className,
    onStroke,
}: SignaturePadProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const live = useRef<PenPoint[]>([]);
    const frame = useRef(0);

    function paint(current: readonly RibbonPoint[] = []) {
        const canvas = canvasRef.current;
        const ctx = canvas === null ? null : context2d(canvas);

        if (canvas === null || ctx === null) {
            return;
        }

        ctx.setTransform(PAD_SCALE, 0, 0, PAD_SCALE, 0, 0);
        ctx.clearRect(0, 0, PAD.width, PAD.height);

        for (const ribbon of [...strokes, current]) {
            drawRibbon(ctx, ribbon, ink);
        }
    }

    // A canvas has no declarative form: it is repainted when what it shows changes.
    useEffect(() => {
        paint();
    });

    useEffect(() => () => cancelAnimationFrame(frame.current), []);

    function toPoint(
        event: { clientX: number; clientY: number; timeStamp: number } & {
            pointerType: string;
            pressure: number;
        },
    ): PenPoint | null {
        const box = canvasRef.current?.getBoundingClientRect();

        return box === undefined
            ? null
            : {
                  x: ((event.clientX - box.left) / box.width) * PAD.width,
                  y: ((event.clientY - box.top) / box.height) * PAD.height,
                  time: event.timeStamp,
                  // A finger and a mouse report a constant, which is not pressure.
                  pressure: event.pointerType === "pen" ? event.pressure : null,
              };
    }

    function handleDown(event: PointerEvent<HTMLCanvasElement>) {
        const point = event.button === 0 ? toPoint(event) : null;

        if (point === null || live.current.length > 0) {
            return;
        }

        event.currentTarget.setPointerCapture(event.pointerId);
        live.current = [point];
        paint(strokeToRibbon(live.current, pen));
    }

    function handleMove(event: PointerEvent<HTMLCanvasElement>) {
        if (live.current.length === 0) {
            return;
        }

        // A browser folds several pointer positions into one event; a fast
        // signature drawn from only the last of them has visible corners.
        const folded = event.nativeEvent.getCoalescedEvents?.() ?? [];

        for (const each of folded.length > 0 ? folded : [event.nativeEvent]) {
            const point = toPoint(each);

            if (point !== null) {
                live.current.push(point);
            }
        }

        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => paint(strokeToRibbon(live.current, pen)));
    }

    function handleUp() {
        if (live.current.length === 0) {
            return;
        }

        cancelAnimationFrame(frame.current);

        const ribbon = strokeToRibbon(live.current, pen);

        live.current = [];
        onStroke(ribbon);
    }

    return (
        <canvas
            ref={canvasRef}
            width={PAD.width * PAD_SCALE}
            height={PAD.height * PAD_SCALE}
            role="img"
            aria-label={label}
            aria-describedby={describedById}
            onPointerDown={handleDown}
            onPointerMove={handleMove}
            onPointerUp={handleUp}
            onPointerCancel={handleUp}
            className={cn(
                "ring-border block h-auto w-full cursor-crosshair touch-none rounded-xl ring-1 select-none ring-inset",
                className,
            )}
        />
    );
}
