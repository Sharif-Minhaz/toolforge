import {
    highlight,
    type HighlightLanguage,
    HIGHLIGHT_LANGUAGES,
} from "@/modules/tools/domain/highlight";

/** The site's tokenizers, painted with the editor's own theme colours. */

export function asLanguage(name: string): HighlightLanguage {
    return HIGHLIGHT_LANGUAGES.find((language) => language === name) ?? "plain";
}

export function Tokens({ value, language }: { value: string; language: string }) {
    return (
        <>
            {highlight(value, asLanguage(language)).map((token, index) => (
                <span key={index} class={`tok tok-${token.kind}`}>
                    {token.text}
                </span>
            ))}
        </>
    );
}
