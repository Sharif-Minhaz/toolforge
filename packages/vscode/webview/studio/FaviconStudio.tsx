import { useEffect, useState } from "preact/hooks";

import {
    buildFaviconHeadHtml,
    FAVICON_ICO_NAME,
    FAVICON_ICO_SIZES,
    FAVICON_PNGS,
    FAVICON_SNIPPET_NAME,
} from "@/modules/tools/domain/favicon";
import { buildIcoFile } from "@/modules/tools/domain/ico";

import { send } from "../bus";
import { text, type Language } from "../strings";
import { base64Of, blobOf, bytesOf, newCanvas, type Picture } from "./media";
import { describe, PicturePicker } from "./PicturePicker";

type Made = { readonly filename: string; readonly blob: Blob; readonly url: string | null };

function loadImage(picture: Picture): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();

        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("decode"));
        image.src = picture.url;
    });
}

/** The picture cropped to a centred square and drawn at `size` — a favicon is always square. */
async function square(image: HTMLImageElement, size: number): Promise<Blob> {
    const edge = Math.min(image.naturalWidth, image.naturalHeight);
    const { canvas, context } = newCanvas(size, size);

    context.imageSmoothingQuality = "high";
    context.drawImage(
        image,
        (image.naturalWidth - edge) / 2,
        (image.naturalHeight - edge) / 2,
        edge,
        edge,
        0,
        0,
        size,
        size,
    );

    return blobOf(canvas, "image/png");
}

export function FaviconStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [picture, setPicture] = useState<Picture | null>(null);
    const [files, setFiles] = useState<readonly Made[]>([]);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (picture === null) {
            return;
        }

        let live = true;

        void (async () => {
            try {
                const image = await loadImage(picture);
                const made: Made[] = [];

                // The .ico holds the three small sizes as PNGs inside it.
                const icoImages = [];

                for (const size of FAVICON_ICO_SIZES) {
                    icoImages.push({ size, png: await bytesOf(await square(image, size)) });
                }

                made.push({
                    filename: FAVICON_ICO_NAME,
                    blob: new Blob([buildIcoFile(icoImages)], { type: "image/vnd.microsoft.icon" }),
                    url: null,
                });

                for (const spec of FAVICON_PNGS) {
                    const blob = await square(image, spec.size);

                    made.push({ filename: spec.name, blob, url: URL.createObjectURL(blob) });
                }

                made.push({
                    filename: FAVICON_SNIPPET_NAME,
                    blob: new Blob([buildFaviconHeadHtml()], { type: "text/html" }),
                    url: null,
                });

                if (live) {
                    setFiles((previous) => {
                        previous.forEach((old) => old.url !== null && URL.revokeObjectURL(old.url));

                        return made;
                    });
                }
            } catch {
                if (live) {
                    setFailed(true);
                }
            }
        })();

        return () => {
            live = false;
        };
    }, [picture]);

    return (
        <div class="studio">
            <p class="muted">{label("offlineNote")}</p>
            <PicturePicker
                language={language}
                multiple={false}
                summary={picture === null ? null : describe(picture)}
                onPictures={(next) => {
                    setFailed(false);
                    setFiles([]);
                    setPicture(next[0] ?? null);
                }}
            />
            <p class="muted">{label("faviconNote")}</p>

            <div class="result" aria-live="polite">
                <h2>{label("converted")}</h2>
                {failed ? (
                    <div class="refusal" role="alert">
                        {label("refusal_decode_failed")}
                    </div>
                ) : null}
                <ul class="file-list">
                    {files.map((file) => (
                        <li key={file.filename}>
                            {file.url !== null ? (
                                <img class="favicon-thumb" src={file.url} alt="" />
                            ) : (
                                <span class="favicon-thumb" />
                            )}
                            <span>{file.filename}</span>
                        </li>
                    ))}
                </ul>
                {files.length > 0 ? (
                    <div class="actions">
                        <button
                            type="button"
                            class="primary"
                            onClick={() => {
                                void Promise.all(
                                    files.map(async (file) => ({
                                        filename: file.filename,
                                        base64: await base64Of(file.blob),
                                    })),
                                ).then((encoded) => send({ type: "saveFiles", files: encoded }));
                            }}
                        >
                            {label("saveAll")} ({files.length})
                        </button>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
