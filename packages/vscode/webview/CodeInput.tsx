import { Tokens } from "./Code";

/**
 * A text box with the colour painted behind it. The textarea holds the text and
 * the caret; the highlighted copy behind must lay out identically, character for
 * character, which is why both share one class for font, padding and wrapping.
 */

type Props = {
    id: string;
    value: string;
    language: string;
    rows: number;
    onInput: (value: string) => void;
};

export function CodeInput({ id, value, language, rows, onInput }: Props) {
    return (
        <div class="code-input" style={{ "--rows": String(rows) }}>
            <pre class="code-input-paint" aria-hidden="true">
                <Tokens value={value} language={language} />
                {"\n"}
            </pre>
            <textarea
                id={id}
                class="code-input-text"
                value={value}
                spellcheck={false}
                autocomplete="off"
                onInput={(event) => onInput(event.currentTarget.value)}
            />
        </div>
    );
}
