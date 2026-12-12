import type SpeedTestEngine from "@cloudflare/speedtest";
import { useEffect, useRef, useState } from "preact/hooks";

import {
    bufferbloatGrade,
    buildRun,
    mbpsFractionDigits,
    verdictsByUseCase,
} from "@/modules/speed-test/domain/analysis";
import { MAX_TEST_DURATION_MS } from "@/modules/speed-test/domain/constants";
import type { SpeedRun, UseCase, Verdict } from "@/modules/speed-test/types";

import { text, type Language } from "../strings";

type Phase = "latency" | "download" | "upload";

type State =
    | { readonly status: "idle" }
    | { readonly status: "running"; readonly phase: Phase }
    | { readonly status: "done"; readonly run: SpeedRun }
    | { readonly status: "failed" };

function mbps(bps: number | null): string {
    return bps === null ? "—" : `${(bps / 1_000_000).toFixed(mbpsFractionDigits(bps))} Mbps`;
}

function ms(value: number | null): string {
    return value === null ? "—" : `${value.toFixed(value < 10 ? 1 : 0)} ms`;
}

/**
 * Internet Speed Test, in a tab of its own: Cloudflare's measurement engine talks to
 * Cloudflare's speed host, which only that tab's policy allows. Nothing is reported
 * back — both logging URLs are `null`, the library's documented off switch — and the
 * verdicts are the site's own, so a number reads the same here as there.
 */
export function SpeedStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [state, setState] = useState<State>({ status: "idle" });
    const engineRef = useRef<SpeedTestEngine | null>(null);

    // A test left running when the tab closes would keep pulling data.
    useEffect(() => () => engineRef.current?.pause(), []);

    const start = async (): Promise<void> => {
        engineRef.current?.pause();
        setState({ status: "running", phase: "latency" });

        const { default: SpeedTest } = await import("@cloudflare/speedtest");
        const engine = new SpeedTest({
            autoStart: false,
            logAimApiUrl: null,
            logMeasurementApiUrl: null,
            abortTestDuration: MAX_TEST_DURATION_MS,
        });

        engineRef.current = engine;

        // Pings are interleaved between transfers; a ping keeps the direction that was running.
        let phase: Phase = "latency";

        engine.onResultsChange = ({ type }) => {
            if (engineRef.current !== engine) {
                return;
            }

            if (type === "download" || type === "upload") {
                phase = type;
            }

            setState({ status: "running", phase });
        };
        engine.onFinish = (results) => {
            if (engineRef.current !== engine) {
                return;
            }

            engineRef.current = null;

            const run = buildRun(results.getSummary(), Date.now());

            setState(run === null ? { status: "failed" } : { status: "done", run });
        };
        // One request failing is normal and the run carries on; only a run with no download fails.
        engine.onError = () => undefined;
        engine.play();
    };

    const cancel = (): void => {
        engineRef.current?.pause();
        engineRef.current = null;
        setState({ status: "idle" });
    };

    const grade = state.status === "done" ? bufferbloatGrade(state.run) : null;

    return (
        <div class="studio">
            <p class="muted">{label("speedNote")}</p>
            <div class="actions">
                {state.status === "running" ? (
                    <button type="button" class="secondary" onClick={cancel}>
                        {label("cancel")}
                    </button>
                ) : (
                    <button type="button" class="primary" onClick={() => void start()}>
                        {state.status === "idle" ? label("speedStart") : label("speedAgain")}
                    </button>
                )}
            </div>

            <div class="result" aria-live="polite">
                {state.status === "running" ? (
                    <p class="muted">
                        {state.phase === "latency"
                            ? label("speedLatency")
                            : state.phase === "download"
                              ? label("speedDownloading")
                              : label("speedUploading")}
                    </p>
                ) : null}
                {state.status === "failed" ? (
                    <p class="refusal">
                        <strong>{label("refused")}</strong> <code>speed_test_failed</code>
                        <br />
                        {label("speedFailed")}
                    </p>
                ) : null}
                {state.status === "done" ? (
                    <>
                        <div class="stat">
                            <p class="big">{mbps(state.run.downloadBps)}</p>
                            <p class="muted">{label("speedDownload")}</p>
                        </div>
                        <table class="kv">
                            <tbody>
                                <tr>
                                    <th scope="row">{label("speedUpload")}</th>
                                    <td>{mbps(state.run.uploadBps)}</td>
                                </tr>
                                <tr>
                                    <th scope="row">{label("speedPing")}</th>
                                    <td>{ms(state.run.latencyMs)}</td>
                                </tr>
                                <tr>
                                    <th scope="row">{label("msJitter")}</th>
                                    <td>{ms(state.run.jitterMs)}</td>
                                </tr>
                                <tr>
                                    <th scope="row">{label("speedLoaded")}</th>
                                    <td>{ms(state.run.loadedLatencyMs)}</td>
                                </tr>
                                {grade === null ? null : (
                                    <tr>
                                        <th scope="row">{label("speedBloat")}</th>
                                        <td>{grade}</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                        <h2>{label("speedUses")}</h2>
                        <table class="kv">
                            <tbody>
                                {verdictsByUseCase(state.run).map((verdict) => (
                                    <tr key={verdict.useCase}>
                                        <th scope="row">
                                            {labelOfUseCase(language, verdict.useCase)}
                                        </th>
                                        <td>{verdictLabel(language, verdict.verdict)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </>
                ) : null}
            </div>
        </div>
    );
}

function labelOfUseCase(language: Language, useCase: UseCase): string {
    switch (useCase) {
        case "streaming-4k":
            return text(language, "speedUse4k");
        case "streaming-hd":
            return text(language, "speedUseHd");
        case "video-call":
            return text(language, "speedUseCall");
        case "gaming":
            return text(language, "speedUseGaming");
        case "live-upload":
            return text(language, "speedUseUpload");
    }
}

function verdictLabel(language: Language, verdict: Verdict): string {
    return text(
        language,
        verdict === "great" ? "speedGreat" : verdict === "ok" ? "speedOk" : "speedPoor",
    );
}
