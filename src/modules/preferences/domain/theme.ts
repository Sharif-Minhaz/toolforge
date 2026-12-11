/**
 * Where `next-themes` keeps the reader's choice. Its default key; the provider
 * in `components/layout/providers.tsx` does not override it.
 */
export const THEME_STORAGE_KEY = "theme";

/**
 * The theme for a document that has no `ThemeProvider`.
 *
 * `app/global-not-found.tsx` bypasses every layout, so `next-themes` never
 * runs there and the page would paint light for a reader who chose dark. This
 * reproduces the provider's own decision — an explicit `light` or `dark` wins,
 * anything else follows the operating system — before first paint, the same
 * way `SIDEBAR_BOOT_SCRIPT` restores the rail.
 */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"}catch(e){}`;
