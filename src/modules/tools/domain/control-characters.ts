/**
 * Control characters replaced with a space — tab, line feed and carriage return
 * excepted.
 *
 * What a speech service chokes on and what a document reader leaves behind are
 * the same set: PDF.js's stray `\u0002` glyph markers and a form feed from a
 * pasted page both turn up in a text box and in a request body, and neither is
 * a character anyone typed. Lifted here from the Text to Speech chunker when the
 * document reader moved to `tools/`, so the reader no longer reaches into a tool.
 */
export function replaceControlCharacters(text: string): string {
    let cleaned = "";

    for (const character of text) {
        cleaned += isControl(character.charCodeAt(0)) ? " " : character;
    }

    return cleaned;
}

function isControl(code: number): boolean {
    const kept = code === 0x09 || code === 0x0a || code === 0x0d;

    return (code < 0x20 && !kept) || code === 0x7f;
}
