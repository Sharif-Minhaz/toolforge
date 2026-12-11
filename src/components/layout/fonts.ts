import { Inter, JetBrains_Mono, Noto_Sans_Bengali } from "next/font/google";

/**
 * The site's three faces, declared once for both documents that open an
 * `<html>`: `app/[locale]/layout.tsx` and `app/global-not-found.tsx`. The 404
 * bypasses every layout, so it would otherwise declare its own copies and
 * drift.
 */

const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
    display: "swap",
});

// Inter carries no Bengali glyphs; this sits directly behind it in the stack so
// the Bangla locale keeps the same optical weight instead of falling back to
// whatever the operating system happens to ship.
const notoSansBengali = Noto_Sans_Bengali({
    subsets: ["bengali"],
    variable: "--font-bengali",
    display: "swap",
});

const jetBrainsMono = JetBrains_Mono({
    subsets: ["latin"],
    variable: "--font-jetbrains-mono",
    display: "swap",
});

/** The CSS variables `globals.css` reads, for the `className` of `<html>`. */
export const FONT_VARIABLES = `${inter.variable} ${notoSansBengali.variable} ${jetBrainsMono.variable}`;
