"use client";

import {
    IconBulb,
    IconDeviceMobileVibration,
    IconDownload,
    IconMaximize,
    IconMinimize,
    IconMusic,
    IconPlayerPauseFilled,
    IconPlayerPlayFilled,
    IconPlayerStopFilled,
    IconRepeat,
    IconSend,
    type IconProps,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import {
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ComponentType,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useFullscreenEnabled } from "@/modules/tools/components/use-fullscreen-enabled";
import { StepLabel } from "@/modules/tools/components/workbench-step";
import { copyText } from "@/modules/tools/domain/clipboard";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import { buildMorseAudioFilename, renderMorseWav } from "../domain/audio";
import {
    DEFAULT_MORSE_PLAYBACK,
    MAX_MORSE_AUDIO_MS,
    MAX_SHARED_TEXT_LENGTH,
} from "../domain/constants";
import { buildMorseShareUrl } from "../domain/share";
import { buildMorseTimeline, resolvePlaybackSettings } from "../domain/timing";
import type { MorseDirection, MorsePlaybackSettings } from "../types";
import { MorseSoundSettings } from "./morse-sound-settings";
import { useMorsePlayer, type MorsePlayerOutputs } from "./use-morse-player";

const TOOL_PATH = "/tools/morse";

// Whether a device can vibrate does not change during a visit.
const subscribeNever = () => () => {};

/**
 * Whether buzzing the phone can work. Desktop Chrome defines
 * `navigator.vibrate` and silently does nothing with it, so a coarse pointer —
 * a touch screen — is asked for as well. Firefox and Safari have no API at all.
 * `false` on the server, so a desktop's first paint already shows the reason.
 */
function useVibrationSupported(): boolean {
    return useSyncExternalStore(
        subscribeNever,
        () =>
            typeof navigator.vibrate === "function" &&
            window.matchMedia("(any-pointer: coarse)").matches,
        () => false,
    );
}

function isAbort(caught: unknown): boolean {
    return caught instanceof DOMException && caught.name === "AbortError";
}

type ToggleProps = {
    label: string;
    Icon: ComponentType<IconProps>;
    pressed: boolean;
    disabled?: boolean;
    describedBy?: string;
    onClick: () => void;
};

/** A toolbar switch: reads as pressed to a screen reader, and shows it in its fill. */
function Toggle({ label, Icon, pressed, disabled = false, describedBy, onClick }: ToggleProps) {
    return (
        <Button
            variant="outline"
            aria-pressed={pressed}
            aria-describedby={describedBy}
            disabled={disabled}
            onClick={onClick}
            className={cn(
                "h-9",
                pressed &&
                    "border-primary/60 bg-primary/10 text-foreground hover:bg-primary/15 dark:bg-primary/15",
            )}
        >
            <Icon className="size-4" stroke={1.8} aria-hidden="true" />
            {label}
        </Button>
    );
}

type MorsePlayerProps = {
    /** The Morse to sound — the result going to Morse, the input coming back. */
    morse: string;
    /** What a shared link carries: the input as typed, so the friend sees the same page. */
    shareText: string;
    direction: MorseDirection;
    initialPlayback: MorsePlaybackSettings;
    /** The input is still settling; the code below is a keystroke behind. */
    pending: boolean;
};

export function MorsePlayer({
    morse,
    shareText,
    direction,
    initialPlayback,
    pending,
}: MorsePlayerProps) {
    const t = useTranslations("morse.player");
    const tToast = useTranslations("morse.toast");
    const formatter = useFormatter();
    const fullscreenEnabled = useFullscreenEnabled();
    const vibrationSupported = useVibrationSupported();

    const lampId = useId();
    const vibrateHintId = useId();
    const lampRef = useRef<HTMLDivElement>(null);

    const [playback, setPlayback] = useState<MorsePlaybackSettings>(initialPlayback);
    const [repeat, setRepeat] = useState(false);
    const [sound, setSound] = useState(true);
    const [light, setLight] = useState(true);
    const [vibrate, setVibrate] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);

    const player = useMorsePlayer();

    // Memoised: the readout below re-renders ten times a second while a
    // message plays, and a long message is tens of thousands of tones.
    const idleTimeline = useMemo(
        () =>
            buildMorseTimeline(morse, {
                wpm: playback.wpm,
                effectiveWpm: playback.effectiveWpm,
            }),
        [morse, playback.wpm, playback.effectiveWpm],
    );

    const [playing, setPlaying] = useState(idleTimeline);
    const timeline = player.state === "idle" ? idleTimeline : playing;
    const canPlay = idleTimeline.tones.length > 0;

    useEffect(() => {
        function handleChange() {
            setFullscreen(
                document.fullscreenElement !== null &&
                    document.fullscreenElement === lampRef.current,
            );
        }

        document.addEventListener("fullscreenchange", handleChange);

        return () => document.removeEventListener("fullscreenchange", handleChange);
    }, []);

    function outputs(overrides: Partial<MorsePlayerOutputs> = {}): MorsePlayerOutputs {
        return {
            sound,
            vibrate: vibrate && vibrationSupported,
            repeat,
            frequency: playback.frequency,
            volume: playback.volume,
            ...overrides,
        };
    }

    function handlePlay() {
        if (player.state === "paused") {
            player.resume();

            return;
        }

        if (player.state === "playing") {
            player.pause();

            return;
        }

        setPlaying(idleTimeline);

        if (!player.play(idleTimeline, outputs())) {
            toast.error(tToast("audioUnavailable"));
        }
    }

    function patchPlayback(patch: Partial<MorsePlaybackSettings>) {
        const next = resolvePlaybackSettings({ ...playback, ...patch });
        setPlayback(next);
        player.update(outputs({ frequency: next.frequency, volume: next.volume }));
    }

    function resetPlayback() {
        setPlayback(DEFAULT_MORSE_PLAYBACK);
        player.update(
            outputs({
                frequency: DEFAULT_MORSE_PLAYBACK.frequency,
                volume: DEFAULT_MORSE_PLAYBACK.volume,
            }),
        );
    }

    function toggleRepeat() {
        setRepeat(!repeat);
        player.update(outputs({ repeat: !repeat }));
    }

    function toggleSound() {
        setSound(!sound);
        player.update(outputs({ sound: !sound }));
    }

    function toggleVibrate() {
        setVibrate(!vibrate);
        player.update(outputs({ vibrate: !vibrate && vibrationSupported }));
    }

    function toggleFullscreen() {
        if (document.fullscreenElement !== null) {
            document.exitFullscreen().catch((caught: unknown) => {
                logEvent("warn", "morse.exit_fullscreen_failed", { error: describeError(caught) });
            });

            return;
        }

        lampRef.current?.requestFullscreen({ navigationUI: "hide" }).catch(() => {
            toast.error(tToast("fullscreenRefused"));
        });
    }

    function handleSaveAudio() {
        const rendered = renderMorseWav(idleTimeline, playback);

        if (!rendered.ok) {
            toast.error(
                rendered.reason === "too_long"
                    ? tToast("audioTooLong", {
                          minutes: formatter.number(MAX_MORSE_AUDIO_MS / 60_000),
                      })
                    : tToast("audioEmpty"),
            );

            return;
        }

        const filename = buildMorseAudioFilename(new Date());

        try {
            saveBlob({
                filename,
                blob: new Blob([rendered.bytes.slice().buffer], { type: "audio/wav" }),
            });
            toast.success(tToast("downloaded", { filename }));
        } catch (caught) {
            logEvent("error", "morse.audio_download_failed", { error: describeError(caught) });
            toast.error(tToast("downloadFailed"));
        }
    }

    /**
     * The phone's own share sheet where there is one — a friend is reached
     * through whatever app the reader already talks to them in — and the
     * clipboard everywhere else. Built from the live input, not the settled
     * one: the reader means the message they can see.
     */
    async function handleSend() {
        const link = buildMorseShareUrl({
            path: TOOL_PATH,
            text: shareText,
            direction,
            playback,
        });

        if (!link.ok) {
            toast.error(
                link.reason === "empty"
                    ? tToast("sendEmpty")
                    : tToast("sendTooLong", { max: formatter.number(MAX_SHARED_TEXT_LENGTH) }),
            );

            return;
        }

        const url = new URL(link.url, window.location.origin).toString();

        if (typeof navigator.share === "function") {
            try {
                await navigator.share({ title: t("shareTitle"), text: t("shareText"), url });

                return;
            } catch (caught) {
                if (isAbort(caught)) {
                    return;
                }

                // Refused for some other reason — no share target, or not
                // allowed here. The clipboard still works.
                logEvent("warn", "morse.share_failed", { error: describeError(caught) });
            }
        }

        const copied = await copyText(url);

        if (!copied.ok) {
            toast.error(tToast("copyFailedDenied"));

            return;
        }

        toast.success(tToast("linkCopied"));
    }

    const { frame } = player;
    const current = frame.letter === null ? undefined : timeline.letters[frame.letter];
    const lit = light && frame.on && player.state !== "idle";

    function clock(milliseconds: number): string {
        const seconds = Math.max(0, Math.round(milliseconds / 1000));

        return t("clock", {
            minutes: formatter.number(Math.floor(seconds / 60)),
            seconds: formatter.number(seconds % 60, { minimumIntegerDigits: 2 }),
        });
    }

    const progress =
        timeline.totalMs === 0 ? 0 : Math.min(1, frame.elapsedMs / timeline.totalMs) * 100;

    return (
        <div className="flex min-w-0 flex-col gap-3">
            <StepLabel step={3}>{t("label")}</StepLabel>

            <div className="flex flex-wrap items-center gap-2">
                <Button
                    onClick={handlePlay}
                    disabled={!canPlay && player.state === "idle"}
                    className="h-9 px-4"
                >
                    {player.state === "playing" ? (
                        <IconPlayerPauseFilled className="size-4" aria-hidden="true" />
                    ) : (
                        <IconPlayerPlayFilled className="size-4" aria-hidden="true" />
                    )}
                    {player.state === "playing"
                        ? t("pause")
                        : player.state === "paused"
                          ? t("resume")
                          : t("play")}
                </Button>
                <Button
                    variant="outline"
                    onClick={player.stop}
                    disabled={player.state === "idle"}
                    className="h-9"
                >
                    <IconPlayerStopFilled className="size-4" aria-hidden="true" />
                    {t("stop")}
                </Button>

                <span aria-hidden="true" className="bg-border mx-1 hidden h-6 w-px sm:block" />

                <Toggle
                    label={t("repeat")}
                    Icon={IconRepeat}
                    pressed={repeat}
                    onClick={toggleRepeat}
                />
                <Toggle label={t("sound")} Icon={IconMusic} pressed={sound} onClick={toggleSound} />
                <Toggle
                    label={t("light")}
                    Icon={IconBulb}
                    pressed={light}
                    onClick={() => setLight(!light)}
                />
                <Toggle
                    label={t("vibrate")}
                    Icon={IconDeviceMobileVibration}
                    pressed={vibrate && vibrationSupported}
                    disabled={!vibrationSupported}
                    describedBy={vibrationSupported ? undefined : vibrateHintId}
                    onClick={toggleVibrate}
                />

                <span aria-hidden="true" className="bg-border mx-1 hidden h-6 w-px sm:block" />

                <MorseSoundSettings
                    settings={playback}
                    onChange={patchPlayback}
                    onReset={resetPlayback}
                />
                <Button
                    variant="outline"
                    onClick={handleSaveAudio}
                    disabled={!canPlay}
                    className="h-9"
                >
                    <IconDownload className="size-4" stroke={1.8} aria-hidden="true" />
                    {t("saveAudio")}
                </Button>
                <Button
                    variant="outline"
                    onClick={() => void handleSend()}
                    disabled={shareText.trim().length === 0}
                    className="h-9"
                >
                    <IconSend className="size-4" stroke={1.8} aria-hidden="true" />
                    {t("send")}
                </Button>
            </div>

            {!vibrationSupported && (
                <p
                    id={vibrateHintId}
                    className="text-muted-foreground text-[0.6875rem] leading-[1.4]"
                >
                    {t("vibrateUnsupported")}
                </p>
            )}

            {/*
              The lamp. The letter being sent and its dots and dashes are
              written inside it, so nothing is conveyed by the flash alone.
            */}
            <div
                ref={lampRef}
                id={lampId}
                className={cn(
                    "ring-border relative flex h-44 min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl ring-1 ring-inset sm:h-52",
                    "[&:fullscreen]:h-full [&:fullscreen]:rounded-none",
                    lit ? "bg-primary text-primary-foreground" : "bg-muted/60 text-foreground",
                    (pending || !canPlay) && player.state === "idle" && "opacity-55",
                )}
            >
                <span className="font-mono text-5xl leading-none font-semibold tracking-tight sm:text-6xl">
                    {current?.character ?? (current === undefined ? "" : "?")}
                </span>
                <span
                    className={cn(
                        "font-mono text-sm tracking-[0.3em]",
                        lit ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                >
                    {current?.pattern ?? (player.state === "idle" ? t("lampIdle") : "")}
                </span>

                {fullscreenEnabled && (
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={toggleFullscreen}
                        aria-label={fullscreen ? t("exitFullscreen") : t("fullscreen")}
                        title={fullscreen ? t("exitFullscreen") : t("fullscreen")}
                        className={cn(
                            "absolute top-2 right-2",
                            lit
                                ? "text-primary-foreground hover:bg-primary-foreground/15"
                                : "text-muted-foreground",
                        )}
                    >
                        {fullscreen ? (
                            <IconMinimize className="size-4" stroke={1.8} aria-hidden="true" />
                        ) : (
                            <IconMaximize className="size-4" stroke={1.8} aria-hidden="true" />
                        )}
                    </Button>
                )}

                <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 px-3 pb-2">
                    <div
                        role="progressbar"
                        aria-label={t("progressLabel")}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(progress)}
                        className={cn(
                            "h-1 flex-1 overflow-hidden rounded-full",
                            lit ? "bg-primary-foreground/25" : "bg-border",
                        )}
                    >
                        <div
                            className={cn("h-full", lit ? "bg-primary-foreground" : "bg-primary")}
                            style={{ width: `${progress}%` }}
                        />
                    </div>
                    <span
                        className={cn(
                            "font-mono text-[0.6875rem] tabular-nums",
                            lit ? "text-primary-foreground/80" : "text-muted-foreground",
                        )}
                    >
                        {t("progress", {
                            elapsed: clock(player.state === "idle" ? 0 : frame.elapsedMs),
                            total: clock(timeline.totalMs),
                        })}
                    </span>
                </div>
            </div>

            <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">{t("lampHint")}</p>
        </div>
    );
}
