import { useEffect, useState } from "preact/hooks";

import type { HostMessage } from "../src/core/messages";
import { resizeWidth } from "../src/core/files";
import { planImage, type ImageOptions, type ImagePlan } from "../src/core/image-plan";
import { send, subscribe } from "./bus";
import { base64Of, encodePicture, loadPicture } from "./studio/media";
import { text, type Language } from "./strings";

type JobMessage = Extract<HostMessage, { type: "job" }>;

/** Why a picture was left alone, as the host names it. */
type Skipped =
    | "not_smaller"
    | Extract<ImagePlan, { ok: false }>["refusal"]
    | "decode_failed"
    | "encode_failed";

function blobOfBase64(base64: string, mime: string): Blob {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
    }

    return new Blob([bytes], { type: mime });
}

/**
 * One picture, start to finish: decode, plan with the same rules the studios use,
 * draw, encode. A compression that would not make the file smaller is reported
 * instead of written, so running Compress on an already-small picture never
 * leaves a bigger copy beside it.
 */
async function work(
    message: JobMessage,
): Promise<
    | { ok: true; base64: string; mime: string; width: number; height: number }
    | { ok: false; reason: Skipped }
> {
    const blob = blobOfBase64(message.base64, message.mime);
    let picture: Awaited<ReturnType<typeof loadPicture>>;

    try {
        picture = await loadPicture(new File([blob], message.name, { type: message.mime }));
    } catch {
        return { ok: false, reason: "decode_failed" };
    }

    try {
        const kind = message.work.kind;
        const width =
            message.work.kind === "resize"
                ? resizeWidth(
                      message.work.width !== null
                          ? { kind: "width", pixels: message.work.width }
                          : { kind: "percent", percent: message.work.percent ?? 50 },
                      picture.width,
                  )
                : null;

        if (message.work.kind === "resize" && width === null) {
            return { ok: false, reason: "not_smaller" };
        }

        const options: ImageOptions = {
            format: message.work.kind === "convert" ? message.work.format : "same",
            quality: kind === "compress" ? 80 : 88,
            width,
            height: null,
            keepAspect: true,
        };
        const plan = planImage(
            kind,
            {
                name: message.name,
                type: message.mime,
                size: blob.size,
                width: picture.width,
                height: picture.height,
            },
            options,
        );

        if (!plan.ok) {
            return { ok: false, reason: plan.refusal };
        }

        const made = await encodePicture(picture.url, plan);

        if (kind === "compress" && made.size >= blob.size) {
            return { ok: false, reason: "not_smaller" };
        }

        return {
            ok: true,
            base64: await base64Of(made),
            mime: plan.mime,
            width: plan.width,
            height: plan.height,
        };
    } catch {
        return { ok: false, reason: "encode_failed" };
    } finally {
        URL.revokeObjectURL(picture.url);
    }
}

/** The page the Explorer menu's picture actions run in: progress, and nothing to operate. */
export function Job({ language }: { language: Language }) {
    const [current, setCurrent] = useState<{ name: string; index: number; count: number } | null>(
        null,
    );

    useEffect(() => {
        const unsubscribe = subscribe((message) => {
            if (message.type !== "job") {
                return;
            }

            setCurrent({ name: message.name, index: message.index, count: message.count });
            void work(message).then((outcome) => {
                send(
                    outcome.ok
                        ? {
                              type: "jobDone",
                              id: message.id,
                              base64: outcome.base64,
                              mime: outcome.mime,
                              width: outcome.width,
                              height: outcome.height,
                          }
                        : { type: "jobFailed", id: message.id, reason: outcome.reason },
                );
            });
        });

        // The host sends its first picture once it hears the page is listening.
        send({ type: "jobReady" });

        return unsubscribe;
    }, []);

    return (
        <div class="studio pad">
            <h1>{text(language, "jobTitle")}</h1>
            {current === null ? (
                <p class="muted">…</p>
            ) : (
                <p>
                    {current.index + 1} / {current.count} · {current.name}
                </p>
            )}
            <p class="muted">{text(language, "jobNote")}</p>
        </div>
    );
}
