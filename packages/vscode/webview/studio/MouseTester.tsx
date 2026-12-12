import { useEffect, useRef, useState } from "preact/hooks";

import { summarizePolling } from "@/modules/mouse-tester/domain/polling";
import { buttonFromIndex, wheelDirectionOf } from "@/modules/mouse-tester/domain/input";
import type { MouseButton, PollingSummary, WheelDirection } from "@/modules/mouse-tester/types";

import { text, type Language } from "../strings";

const BUTTONS: readonly MouseButton[] = ["left", "middle", "right", "back", "forward"];
const WHEELS: readonly WheelDirection[] = ["up", "down", "left", "right"];

/** Enough recent move reports to read a rate from, and no more to keep. */
const MAX_STAMPS = 600;

type Counts = {
    readonly clicks: Readonly<Record<MouseButton, number>>;
    readonly wheel: Readonly<Record<WheelDirection, number>>;
    readonly doubles: number;
};

const EMPTY: Counts = {
    clicks: { left: 0, middle: 0, right: 0, back: 0, forward: 0 },
    wheel: { up: 0, down: 0, left: 0, right: 0 },
    doubles: 0,
};

export function MouseTester({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [counts, setCounts] = useState<Counts>(EMPTY);
    const [down, setDown] = useState<ReadonlySet<MouseButton>>(new Set());
    const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
    const [polling, setPolling] = useState<PollingSummary | null>(null);
    const stampsRef = useRef<number[]>([]);
    const areaRef = useRef<HTMLDivElement>(null);

    // A wheel listener has to be non-passive to stop the page scrolling under the test.
    useEffect(() => {
        const area = areaRef.current;

        if (area === null) {
            return undefined;
        }

        const onWheel = (event: WheelEvent): void => {
            event.preventDefault();

            const direction = wheelDirectionOf(event.deltaX, event.deltaY);

            if (direction !== null) {
                setCounts((current) => ({
                    ...current,
                    wheel: { ...current.wheel, [direction]: current.wheel[direction] + 1 },
                }));
            }
        };

        area.addEventListener("wheel", onWheel, { passive: false });

        return () => area.removeEventListener("wheel", onWheel);
    }, []);

    // Read the rate a quarter of a second after the last move, not on every report.
    useEffect(() => {
        const timer = setInterval(() => setPolling(summarizePolling(stampsRef.current)), 500);

        return () => clearInterval(timer);
    }, []);

    return (
        <div class="studio">
            <p class="muted">{label("msNote")}</p>
            <div
                class="mouse-area"
                ref={areaRef}
                tabIndex={0}
                onContextMenu={(event) => event.preventDefault()}
                onPointerDown={(event) => {
                    const button = buttonFromIndex(event.button);

                    event.preventDefault();

                    if (button !== null) {
                        setDown((current) => new Set(current).add(button));
                        setCounts((current) => ({
                            ...current,
                            clicks: { ...current.clicks, [button]: current.clicks[button] + 1 },
                        }));
                    }
                }}
                onPointerUp={(event) => {
                    const button = buttonFromIndex(event.button);

                    if (button !== null) {
                        setDown((current) => {
                            const next = new Set(current);

                            next.delete(button);

                            return next;
                        });
                    }
                }}
                onDblClick={() =>
                    setCounts((current) => ({ ...current, doubles: current.doubles + 1 }))
                }
                onPointerLeave={() => setDown(new Set())}
                onPointerMove={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    // Every report the mouse sent since the last frame, each with its own time.
                    const reports = event.getCoalescedEvents?.() ?? [event];

                    for (const report of reports) {
                        stampsRef.current.push(report.timeStamp);
                    }

                    if (stampsRef.current.length > MAX_STAMPS) {
                        stampsRef.current.splice(0, stampsRef.current.length - MAX_STAMPS);
                    }

                    setPosition({
                        x: Math.round(event.clientX - box.left),
                        y: Math.round(event.clientY - box.top),
                    });
                }}
            >
                <span class="muted">{label("msArea")}</span>
            </div>

            <div class="chips">
                {BUTTONS.map((button) => (
                    <div key={button} class={down.has(button) ? "chip chip-on" : "chip"}>
                        <span>{label(`ms_${button}` as Parameters<typeof text>[1])}</span>
                        <strong>{counts.clicks[button]}</strong>
                    </div>
                ))}
                <div class="chip">
                    <span>{label("msDouble")}</span>
                    <strong>{counts.doubles}</strong>
                </div>
            </div>
            <div class="chips">
                {WHEELS.map((direction) => (
                    <div key={direction} class="chip">
                        <span>{label(`ms_wheel_${direction}` as Parameters<typeof text>[1])}</span>
                        <strong>{counts.wheel[direction]}</strong>
                    </div>
                ))}
            </div>

            <div class="result" aria-live="polite">
                <h2>{label("converted")}</h2>
                <p>
                    {label("msPosition")}:{" "}
                    {position === null ? "—" : `${position.x}, ${position.y}`}
                </p>
                <p>
                    {label("msPolling")}:{" "}
                    {polling === null
                        ? label("msMoveMore")
                        : `${Math.round(polling.medianHz)} Hz${polling.rateClass === null ? "" : ` (≈ ${polling.rateClass} Hz)`} · ${label("msJitter")} ${polling.jitterPercent.toFixed(1)}%`}
                </p>
                <div class="actions">
                    <button
                        type="button"
                        class="secondary"
                        onClick={() => {
                            setCounts(EMPTY);
                            setPolling(null);
                            stampsRef.current = [];
                        }}
                    >
                        {label("reset")}
                    </button>
                </div>
            </div>
        </div>
    );
}
