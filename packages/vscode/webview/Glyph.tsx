/** A tool's own icon, from the site's Tabler set, in the editor's text colour. */

export function Glyph({ svg, size = 16 }: { svg: string | undefined; size?: number }) {
    if (svg === undefined) {
        return <span class="glyph" style={{ width: size, height: size }} />;
    }

    return (
        <svg
            class="glyph"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            // Markup rendered from our own catalogue at build time; nothing a stranger wrote.
            dangerouslySetInnerHTML={{ __html: svg }}
        />
    );
}
