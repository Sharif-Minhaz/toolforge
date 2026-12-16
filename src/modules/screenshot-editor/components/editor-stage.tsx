"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "@/lib/utils";
import type { LoadedPicture } from "@/modules/tools/components/use-picture-intake";
import { previewFrameMaxWidth } from "@/modules/tools/domain/preview-frame";
import { growRect, rectFromDrag, resizeRect } from "@/modules/tools/domain/rect";
import { HANDLES, type Handle, type Rect } from "@/modules/tools/types/regions";
import {
    boundsOf,
    isArea,
    markAt,
    markFromDrag,
    moveMark,
    pullMark,
    replaceMark,
    type Grip,
    type MeasureText,
} from "../domain/marks";
import { paintScene, visibleRect } from "../domain/paint";
import { BARE, planScene, toPicture, toScene } from "../domain/scene";
import type {
    EditorDocument,
    EditorTool,
    Mark,
    MarkKind,
    MarkSize,
    Point,
    SceneStyle,
} from "../types";

/** How near the pointer has to come to a thin line, in pixels on the screen. */
const REACH = 10;

type Gesture =
    | { readonly type: "draw"; readonly kind: MarkKind; readonly path: Point[] }
    | { readonly type: "move"; readonly origin: Point; readonly base: Mark }
    | { readonly type: "pull"; readonly grip: Grip; readonly base: Mark }
    | { readonly type: "crop"; readonly origin: Point }
    | { readonly type: "pull-crop"; readonly handle: Handle; readonly base: Rect };

type EditorStageProps = {
    picture: LoadedPicture;
    /** The preview with its blurs applied. */
    base: ImageData;
    document: EditorDocument;
    style: SceneStyle;
    tool: EditorTool;
    family: string;
    measure: MeasureText;
    selectedId: string | null;
    look: { readonly color: string; readonly size: MarkSize };
    defaultLabel: string;
    label: string;
    previewLabel: string;
    describedById: string;
    disabled: boolean;
    onSelect: (id: string | null) => void;
    /** A finished drawing, without its id. */
    onDraw: (mark: Mark) => void;
    onPreview: (document: EditorDocument) => void;
    onSettle: () => void;
    onCancel: () => void;
    onCrop: (crop: Rect) => void;
    onRemove: (id: string) => void;
    onUndo: (() => void) | null;
    onRedo: (() => void) | null;
};

/** The picture being edited: painted on a canvas, with handles laid over it. */
export function EditorStage({
    picture,
    base,
    document,
    style,
    tool,
    family,
    measure,
    selectedId,
    look,
    defaultLabel,
    label,
    previewLabel,
    describedById,
    disabled,
    onSelect,
    onDraw,
    onPreview,
    onSettle,
    onCancel,
    onCrop,
    onRemove,
    onUndo,
    onRedo,
}: EditorStageProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const gesture = useRef<Gesture | null>(null);
    const [draft, setDraft] = useState<Mark | null>(null);
    const [cropDraft, setCropDraft] = useState<Rect | null>(null);

    const cropping = tool === "crop";
    const size = picture.pixels;
    // Cropping is done on the whole, unframed picture, so what was cut can come back.
    const shown = cropping ? { marks: document.marks, crop: null } : document;
    const shownStyle = cropping ? { ...style, ...BARE } : style;
    const visible = visibleRect(shown, size);
    const plan = planScene(visible, shownStyle);
    const selected = cropping ? null : document.marks.find((mark) => mark.id === selectedId);
    const crop = cropDraft ?? document.crop;

    useEffect(() => {
        if (canvasRef.current !== null) {
            paintScene(canvasRef.current, {
                base,
                picture: size,
                document: draft === null ? shown : { ...shown, marks: [...shown.marks, draft] },
                style: shownStyle,
                family,
                measure,
                scale: picture.preview.width / size.width,
            });
        }
    });

    function pointOf(event: PointerEvent): Point | null {
        const box = stageRef.current?.getBoundingClientRect();

        if (box === undefined) {
            return null;
        }

        const point = toPicture(plan, visible, {
            x: ((event.clientX - box.left) / box.width) * plan.width,
            y: ((event.clientY - box.top) / box.height) * plan.height,
        });

        return {
            x: Math.min(visible.x + visible.width, Math.max(visible.x, point.x)),
            y: Math.min(visible.y + visible.height, Math.max(visible.y, point.y)),
        };
    }

    function start(event: PointerEvent, next: Gesture) {
        gesture.current = next;
        stageRef.current?.setPointerCapture(event.pointerId);
    }

    function handleDown(event: PointerEvent<HTMLDivElement>) {
        const point = pointOf(event);

        if (point === null || disabled || event.button !== 0 || gesture.current !== null) {
            return;
        }

        onSettle();
        event.currentTarget.focus({ preventScroll: true });

        if (tool === "crop") {
            start(event, { type: "crop", origin: point });

            return;
        }

        if (tool !== "select") {
            onSelect(null);
            start(event, { type: "draw", kind: tool, path: [point] });

            return;
        }

        const shownWidth = stageRef.current?.clientWidth ?? plan.width;
        const slack = (REACH * plan.width) / shownWidth;
        const hit = markAt(document.marks, point, size, measure, slack);

        onSelect(hit?.id ?? null);

        if (hit !== null) {
            start(event, { type: "move", origin: point, base: hit });
        }
    }

    function handleMove(event: PointerEvent<HTMLDivElement>) {
        const active = gesture.current;
        const point = active === null ? null : pointOf(event);

        if (active === null || point === null) {
            return;
        }

        switch (active.type) {
            case "draw":
                if (active.kind === "pen") {
                    active.path.push(point);
                } else {
                    active.path[1] = point;
                }

                setDraft(drawn(active));
                break;
            case "move":
                onPreview(
                    replaceMark(
                        document,
                        moveMark(
                            active.base,
                            point.x - active.origin.x,
                            point.y - active.origin.y,
                            size,
                        ),
                    ),
                );
                break;
            case "pull":
                onPreview(replaceMark(document, pullMark(active.base, active.grip, point, size)));
                break;
            case "crop":
                setCropDraft(rectFromDrag(active.origin, point, size));
                break;
            case "pull-crop":
                setCropDraft(resizeRect(active.base, active.handle, point, size));
                break;
        }
    }

    function drawn(active: Extract<Gesture, { type: "draw" }>): Mark | null {
        return markFromDrag(active.kind, active.path, { id: "draft", ...look }, size, defaultLabel);
    }

    function handleUp() {
        const active = gesture.current;

        gesture.current = null;
        setDraft(null);
        setCropDraft(null);

        if (active === null) {
            return;
        }

        if (active.type === "draw") {
            const mark = drawn(active);

            if (mark !== null) {
                onDraw(mark);
            }
        } else if (active.type === "move" || active.type === "pull") {
            onSettle();
        } else if (cropDraft !== null) {
            onCrop(cropDraft);
        }
    }

    function handleCancel() {
        gesture.current = null;
        setDraft(null);
        setCropDraft(null);
        onCancel();
    }

    function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const modifier = event.ctrlKey || event.metaKey;
        const key = event.key.toLowerCase();

        if (modifier && (key === "z" || key === "y")) {
            event.preventDefault();
            (key === "y" || event.shiftKey ? onRedo : onUndo)?.();

            return;
        }

        const step = event.shiftKey ? 10 : 1;
        const direction: Record<string, Point> = {
            ArrowLeft: { x: -step, y: 0 },
            ArrowRight: { x: step, y: 0 },
            ArrowUp: { x: 0, y: -step },
            ArrowDown: { x: 0, y: step },
        };
        const by = direction[event.key];

        if (selected === undefined || selected === null || disabled) {
            return;
        }

        if (event.key === "Escape") {
            onSelect(null);
        } else if (event.key === "Delete" || event.key === "Backspace") {
            event.preventDefault();
            onRemove(selected.id);
        } else if (by !== undefined) {
            event.preventDefault();
            onPreview(replaceMark(document, nudge(selected, by, event.altKey)));
            // Each press is its own step, as each drag is.
            onSettle();
        }
    }

    function nudge(mark: Mark, by: Point, resize: boolean): Mark {
        if (!resize) {
            return moveMark(mark, by.x, by.y, size);
        }

        if (mark.kind === "arrow") {
            return pullMark(mark, "to", { x: mark.to.x + by.x, y: mark.to.y + by.y }, size);
        }

        return isArea(mark) ? { ...mark, ...growRect(mark, by.x, by.y, size) } : mark;
    }

    /** A rectangle in the picture's pixels, as a place on the stage. */
    function place(rect: Rect) {
        const at = toScene(plan, visible, rect);

        return {
            left: `${(at.x / plan.width) * 100}%`,
            top: `${(at.y / plan.height) * 100}%`,
            width: `${(rect.width / plan.width) * 100}%`,
            height: `${(rect.height / plan.height) * 100}%`,
        };
    }

    const grips: readonly { readonly grip: Grip; readonly at: Point }[] =
        selected === undefined || selected === null
            ? []
            : selected.kind === "arrow"
              ? [
                    { grip: "from", at: selected.from },
                    { grip: "to", at: selected.to },
                ]
              : isArea(selected)
                ? HANDLES.map((grip) => ({ grip, at: cornerOf(selected, grip) }))
                : [];

    return (
        <div style={{ maxWidth: previewFrameMaxWidth(plan) }} className="mx-auto w-full">
            <div
                ref={stageRef}
                role="group"
                tabIndex={0}
                aria-label={label}
                aria-describedby={describedById}
                onPointerDown={handleDown}
                // Focus is taken by hand above. A touch sends its mouse events after
                // the pointer ones, and would pull focus out of a label just placed.
                onMouseDown={(event) => event.preventDefault()}
                onPointerMove={handleMove}
                onPointerUp={handleUp}
                onPointerCancel={handleCancel}
                onKeyDown={handleKeyDown}
                className={cn(
                    "ring-border/70 bg-checkerboard focus-visible:ring-ring relative w-full touch-none overflow-hidden rounded-lg ring-1 outline-none select-none ring-inset focus-visible:ring-2",
                    tool === "select" ? "cursor-default" : "cursor-crosshair",
                    disabled && "opacity-60",
                )}
            >
                <canvas
                    ref={canvasRef}
                    // The browser keeps the box the right shape before the first paint.
                    width={Math.max(1, Math.round(plan.width))}
                    height={Math.max(1, Math.round(plan.height))}
                    role="img"
                    aria-label={previewLabel}
                    className="block h-auto w-full"
                />

                <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                    {selected !== undefined && selected !== null && (
                        <div
                            style={place(boundsOf(selected, size, measure))}
                            className="border-primary absolute border border-dashed"
                        />
                    )}
                    {grips.map(({ grip, at }) => (
                        <GripDot
                            key={grip}
                            style={place({ ...at, width: 0, height: 0 })}
                            onDown={(event) => {
                                if (selected !== undefined && selected !== null && !disabled) {
                                    onSettle();
                                    start(event, { type: "pull", grip, base: selected });
                                }
                            }}
                        />
                    ))}
                    {cropping && crop !== null && (
                        <>
                            {/* The shadow is the dimming: one element, and no seams. */}
                            <div
                                style={place(crop)}
                                className="border-primary absolute border shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
                            />
                            {HANDLES.map((handle) => (
                                <GripDot
                                    key={handle}
                                    style={place({
                                        ...cornerOf(crop, handle),
                                        width: 0,
                                        height: 0,
                                    })}
                                    onDown={(event) => {
                                        if (!disabled) {
                                            start(event, { type: "pull-crop", handle, base: crop });
                                        }
                                    }}
                                />
                            ))}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

function cornerOf(rect: Rect, handle: Handle): Point {
    return {
        x: rect.x + (handle === "ne" || handle === "se" ? rect.width : 0),
        y: rect.y + (handle === "sw" || handle === "se" ? rect.height : 0),
    };
}

type GripDotProps = {
    style: { left: string; top: string };
    onDown: (event: PointerEvent<HTMLSpanElement>) => void;
};

/** A small square to pull, inside a larger area a finger can hit. */
function GripDot({ style, onDown }: GripDotProps) {
    return (
        <span
            style={{ left: style.left, top: style.top }}
            onPointerDown={(event) => {
                if (event.button === 0) {
                    // Inside the stage, which must not also start a drawing.
                    event.stopPropagation();
                    onDown(event);
                }
            }}
            className="pointer-events-auto absolute grid size-6 -translate-x-1/2 -translate-y-1/2 cursor-move place-items-center"
        >
            <span className="border-primary bg-card size-3 rounded-[3px] border-2" />
        </span>
    );
}
