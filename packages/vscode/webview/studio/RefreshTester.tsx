import { useEffect, useRef, useState } from "preact/hooks";

import { READING_REFRESH_MS } from "@/modules/refresh-rate-tester/domain/constants";
import {
    createFrameRecorder,
    readFrames,
    recordFrame,
} from "@/modules/refresh-rate-tester/domain/frames";
import type { FrameReading } from "@/modules/refresh-rate-tester/types";

import { text, type Language } from "../strings";

const SPEED_PX_PER_SECOND = 600;

export function RefreshTester({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [reading, setReading] = useState<FrameReading>({ status: "warming_up" });
    const blockRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const recorder = createFrameRecorder();
        let handle = 0;
        let started: number | null = null;

        const frame = (time: number): void => {
            recordFrame(recorder, time);
            started ??= time;

            const track = trackRef.current;
            const block = blockRef.current;

            if (track !== null && block !== null) {
                // A block crossing the track at a fixed speed: smooth on a high rate, steppy on a low one.
                const room = Math.max(1, track.clientWidth - block.clientWidth);
                const distance = ((time - started) / 1000) * SPEED_PX_PER_SECOND;
                const cycle = distance % (room * 2);

                block.style.transform = `translateX(${cycle <= room ? cycle : room * 2 - cycle}px)`;
            }

            handle = requestAnimationFrame(frame);
        };

        handle = requestAnimationFrame(frame);

        // Read the numbers four times a second; drawing them every frame would cost more than the test.
        const timer = setInterval(() => setReading(readFrames(recorder)), READING_REFRESH_MS);

        return () => {
            cancelAnimationFrame(handle);
            clearInterval(timer);
        };
    }, []);

    return (
        <div class="studio">
            <p class="muted">{label("rrNote")}</p>
            <div class="track" ref={trackRef}>
                <div class="block" ref={blockRef} />
            </div>

            <div class="result" aria-live="off">
                <h2>{label("rrHz")}</h2>
                {reading.status === "ready" ? (
                    <>
                        <p class="big">{reading.summary.hz.toFixed(1)} Hz</p>
                        <p>
                            {label("rrNearest")}:{" "}
                            {reading.summary.nearestRate === null
                                ? "—"
                                : `${reading.summary.nearestRate} Hz`}
                        </p>
                        <p>
                            {label("msJitter")}: {reading.summary.jitterMs.toFixed(2)} ms ·{" "}
                            {label("rrDropped")}: {reading.summary.droppedFrames}
                        </p>
                    </>
                ) : (
                    <p class="muted">{label("rrWarming")}</p>
                )}
            </div>
        </div>
    );
}
