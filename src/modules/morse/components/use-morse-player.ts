"use client";

import { useEffect, useRef, useState } from "react";

import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { MAX_VIBRATION_ENTRIES, MORSE_RAMP_MS } from "../domain/constants";
import { signalAt, vibrationPattern } from "../domain/timing";
import type { MorseTimeline } from "../types";

export type MorsePlayerState = "idle" | "playing" | "paused";

/** What the sounder is doing at this moment, for the lamp and the readout. */
export type MorseFrame = {
    readonly on: boolean;
    /** Index into the timeline's letters, or `null` before the first and after the last. */
    readonly letter: number | null;
    readonly elapsedMs: number;
};

/** The live settings — each can change mid-message and takes effect at once. */
export type MorsePlayerOutputs = {
    readonly sound: boolean;
    readonly vibrate: boolean;
    readonly repeat: boolean;
    readonly frequency: number;
    readonly volume: number;
};

const IDLE_FRAME: MorseFrame = { on: false, letter: null, elapsedMs: 0 };

/** A little lead-in, so the first tone is not cut by the audio device waking up. */
const LEAD_IN_SECONDS = 0.08;

/** How often the progress readout moves between signal changes. */
const PROGRESS_STEP_MS = 100;

type Session = {
    readonly context: AudioContext;
    readonly oscillator: OscillatorNode;
    readonly master: GainNode;
    envelope: GainNode;
    readonly timeline: MorseTimeline;
    /** Audio-clock time, in seconds, of the current pass's first tone. */
    startAt: number;
    /** Where the current vibration slice runs out, in ms from the pass's start. */
    vibrateUntil: number;
};

function masterLevel(outputs: MorsePlayerOutputs): number {
    return outputs.sound ? outputs.volume / 100 : 0;
}

function canVibrate(): boolean {
    return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

function stopVibration(): void {
    if (canVibrate()) {
        navigator.vibrate(0);
    }
}

/** Silences the oscillator, releases the audio device and stops the motor. */
function closeSession(session: Session | null): void {
    stopVibration();

    if (session === null) {
        return;
    }

    try {
        session.oscillator.stop();
    } catch {
        // Already stopped — nothing left to silence.
    }

    session.context.close().catch((caught: unknown) => {
        logEvent("warn", "morse.audio_close_failed", { error: describeError(caught) });
    });
}

/**
 * Keys every tone of one pass onto a fresh envelope, against the audio clock.
 *
 * Everything is scheduled up front so the rhythm is the audio hardware's, not
 * the main thread's — a busy tab cannot stretch a dit. A fresh gain node per
 * pass, so a pass cut short by Stop or a repeat leaves no stray automation
 * behind on the next one.
 */
function schedulePass(session: Session): void {
    const { context, oscillator, master, timeline } = session;
    const envelope = context.createGain();
    envelope.gain.value = 0;
    oscillator.connect(envelope);
    envelope.connect(master);

    session.envelope.disconnect();
    session.envelope = envelope;

    for (const tone of timeline.tones) {
        const start = session.startAt + tone.startMs / 1000;
        const end = start + tone.durationMs / 1000;
        const ramp = Math.min(MORSE_RAMP_MS, tone.durationMs / 4) / 1000;

        envelope.gain.setValueAtTime(0, start);
        envelope.gain.linearRampToValueAtTime(1, start + ramp);
        envelope.gain.setValueAtTime(1, end - ramp);
        envelope.gain.linearRampToValueAtTime(0, end);
    }
}

/**
 * Plays a Morse timeline as sound, and reports where it is so the page can
 * flash the lamp and buzz the phone in step.
 *
 * The audio clock is the one clock: the lamp and the vibration read their
 * position from `AudioContext.currentTime`, so all three stay together, and
 * pausing is suspending the context — the clock stops, and resuming picks up
 * mid-dah where it left off. With the sound off the context still runs, at
 * zero volume, so the lamp keeps the same time.
 */
export function useMorsePlayer() {
    const [state, setState] = useState<MorsePlayerState>("idle");
    const [frame, setFrame] = useState<MorseFrame>(IDLE_FRAME);

    const sessionRef = useRef<Session | null>(null);
    const outputsRef = useRef<MorsePlayerOutputs | null>(null);
    const frameRef = useRef<MorseFrame>(IDLE_FRAME);
    const rafRef = useRef<number | null>(null);

    function publish(next: MorseFrame) {
        const current = frameRef.current;

        if (
            current.on === next.on &&
            current.letter === next.letter &&
            Math.abs(current.elapsedMs - next.elapsedMs) < PROGRESS_STEP_MS
        ) {
            return;
        }

        frameRef.current = next;
        setFrame(next);
    }

    function cancelLoop() {
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
    }

    function vibrateFrom(session: Session, elapsedMs: number) {
        if (outputsRef.current?.vibrate !== true || !canVibrate()) {
            return;
        }

        const slice = vibrationPattern(session.timeline, elapsedMs, MAX_VIBRATION_ENTRIES);
        session.vibrateUntil = slice.untilMs;

        if (slice.pattern.length > 0) {
            navigator.vibrate(slice.pattern);
        }
    }

    function teardown() {
        cancelLoop();
        closeSession(sessionRef.current);
        sessionRef.current = null;
    }

    function stop() {
        teardown();
        frameRef.current = IDLE_FRAME;
        setFrame(IDLE_FRAME);
        setState("idle");
    }

    function tick() {
        const session = sessionRef.current;

        if (session === null) {
            return;
        }

        const { timeline } = session;
        const elapsedMs = (session.context.currentTime - session.startAt) * 1000;
        const passMs = timeline.totalMs + timeline.units.wordGapMs;

        if (elapsedMs >= timeline.totalMs) {
            if (outputsRef.current?.repeat !== true) {
                stop();

                return;
            }

            // A word gap after the last letter, then the message again.
            if (elapsedMs >= passMs) {
                session.startAt += passMs / 1000;
                schedulePass(session);
                vibrateFrom(session, 0);
            }
        } else if (elapsedMs >= session.vibrateUntil) {
            vibrateFrom(session, elapsedMs);
        }

        const signal = signalAt(timeline, elapsedMs);
        publish({ on: signal.on, letter: signal.letter, elapsedMs: Math.max(0, elapsedMs) });
        rafRef.current = requestAnimationFrame(tick);
    }

    /** Starts the message from the top. Called from a click: browsers only start audio inside one. */
    function play(timeline: MorseTimeline, outputs: MorsePlayerOutputs): boolean {
        teardown();
        outputsRef.current = outputs;

        if (timeline.tones.length === 0) {
            return false;
        }

        let context: AudioContext;

        try {
            context = new AudioContext();
        } catch (caught) {
            logEvent("error", "morse.audio_unavailable", { error: describeError(caught) });

            return false;
        }

        const oscillator = context.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.value = outputs.frequency;

        const master = context.createGain();
        master.gain.value = masterLevel(outputs);
        master.connect(context.destination);

        const placeholder = context.createGain();
        const session: Session = {
            context,
            oscillator,
            master,
            envelope: placeholder,
            timeline,
            startAt: context.currentTime + LEAD_IN_SECONDS,
            vibrateUntil: 0,
        };

        schedulePass(session);
        oscillator.start();
        sessionRef.current = session;

        vibrateFrom(session, 0);
        setState("playing");
        rafRef.current = requestAnimationFrame(tick);

        return true;
    }

    function pause() {
        const session = sessionRef.current;

        if (session === null) {
            return;
        }

        cancelLoop();
        stopVibration();
        setState("paused");
        session.context.suspend().catch((caught: unknown) => {
            logEvent("warn", "morse.audio_suspend_failed", { error: describeError(caught) });
        });
    }

    function resume() {
        const session = sessionRef.current;

        if (session === null) {
            return;
        }

        setState("playing");
        session.context
            .resume()
            .then(() => {
                if (sessionRef.current !== session) {
                    return;
                }

                const elapsedMs = (session.context.currentTime - session.startAt) * 1000;
                vibrateFrom(session, Math.max(0, elapsedMs));
                rafRef.current = requestAnimationFrame(tick);
            })
            .catch((caught: unknown) => {
                logEvent("warn", "morse.audio_resume_failed", { error: describeError(caught) });
                stop();
            });
    }

    /** Applies a changed toggle, pitch or volume to the message already playing. */
    function update(outputs: MorsePlayerOutputs) {
        const previous = outputsRef.current;
        outputsRef.current = outputs;

        const session = sessionRef.current;

        if (session === null) {
            return;
        }

        const now = session.context.currentTime;
        session.master.gain.setTargetAtTime(masterLevel(outputs), now, 0.01);
        session.oscillator.frequency.setTargetAtTime(outputs.frequency, now, 0.01);

        if (previous?.vibrate === outputs.vibrate || state !== "playing") {
            return;
        }

        if (outputs.vibrate) {
            vibrateFrom(session, Math.max(0, (now - session.startAt) * 1000));
        } else {
            stopVibration();
        }
    }

    // Leaving the page stops the sound and the motor. The ref objects are
    // captured, not their values: the cleanup must close whichever session is
    // live when the page goes, not the one there was on mount.
    useEffect(() => {
        const sessions = sessionRef;
        const frames = rafRef;

        return () => {
            if (frames.current !== null) {
                cancelAnimationFrame(frames.current);
            }

            closeSession(sessions.current);
        };
    }, []);

    return { state, frame, play, pause, resume, stop, update };
}
