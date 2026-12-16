const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** Where black and white text are equally readable on a colour, by WCAG contrast. */
const EVEN_LUMINANCE = 0.179;

export function isHexColor(value: string): boolean {
    return HEX_COLOR.test(value);
}

/** Whether a `#rrggbb` colour needs dark text on it. Anything unreadable counts as dark. */
export function isLightColor(value: string): boolean {
    const match = HEX_COLOR.exec(value);

    if (match === null) {
        return false;
    }

    const [red, green, blue] = match.slice(1).map((pair) => {
        const channel = parseInt(pair, 16) / 255;

        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });

    return 0.2126 * red + 0.7152 * green + 0.0722 * blue > EVEN_LUMINANCE;
}
