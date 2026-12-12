import { useState } from "preact/hooks";

import { MAX_INPUT_BYTES } from "../../src/core/image-plan";
import { text, type Language } from "../strings";
import { kb, loadPicture, type Picture } from "./media";

/**
 * Choose pictures with a button or by dropping them. One or several; each is
 * checked and decoded here, and a bad one is named rather than skipped.
 */
export function PicturePicker({
    language,
    multiple,
    onPictures,
    summary,
}: {
    language: Language;
    multiple: boolean;
    onPictures: (pictures: readonly Picture[]) => void;
    summary: string | null;
}) {
    const [problem, setProblem] = useState<string | null>(null);

    const take = async (files: readonly File[]): Promise<void> => {
        const chosen = multiple ? files : files.slice(0, 1);

        if (chosen.length === 0) {
            return;
        }

        const pictures: Picture[] = [];

        for (const file of chosen) {
            if (!file.type.startsWith("image/")) {
                setProblem(text(language, "refusal_not_an_image"));

                return;
            }

            if (file.size === 0) {
                setProblem(text(language, "refusal_empty_file"));

                return;
            }

            if (file.size > MAX_INPUT_BYTES) {
                setProblem(text(language, "refusal_too_large"));

                return;
            }

            try {
                pictures.push(await loadPicture(file));
            } catch {
                setProblem(text(language, "refusal_decode_failed"));

                return;
            }
        }

        setProblem(null);
        onPictures(pictures);
    };

    return (
        <div
            class="drop"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
                event.preventDefault();
                void take([...(event.dataTransfer?.files ?? [])]);
            }}
        >
            <label class="secondary file-button">
                {text(language, multiple ? "chooseFiles" : "chooseFile")}
                <input
                    type="file"
                    accept="image/*"
                    multiple={multiple}
                    hidden
                    onChange={(event) => void take([...(event.currentTarget.files ?? [])])}
                />
            </label>{" "}
            <span class="muted">{text(language, "dropHere")}</span>
            {summary !== null ? <p class="muted">{summary}</p> : null}
            {problem !== null ? (
                <p class="problem" role="alert">
                    {problem}
                </p>
            ) : null}
        </div>
    );
}

export function describe(picture: Picture): string {
    return `${picture.file.name} · ${picture.width} × ${picture.height} · ${kb(picture.file.size)}`;
}
