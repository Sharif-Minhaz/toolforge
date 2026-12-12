/**
 * Whether a tool answers as you type or only when you press Run.
 *
 * A deterministic conversion over text in memory is cheap and re-runs 300 ms
 * after the last keystroke. A tool that generates something (a UUID, a password,
 * a key pair) would change its answer on every keystroke, and one that costs real
 * work (a key pair, a hash with a deliberate cost, a PDF) should not run on a
 * half-typed input — those wait for a press.
 */

const PRESS_TO_RUN = new Set<string>([
    "toolforge_aes_crypt",
    "toolforge_image_to_3d_build",
    "toolforge_lorem_generate",
    "toolforge_morse_audio",
    "toolforge_password_generate",
    "toolforge_pdf_converter_convert",
    "toolforge_qr_generate",
    "toolforge_rsa_encrypt_crypt",
    "toolforge_rsa_generate",
    "toolforge_secret_generate",
    "toolforge_uuid_generate",
    "toolforge_jwt_sign",
]);

export type RunMode = "live" | "press";

export function runModeOf(operationName: string): RunMode {
    return PRESS_TO_RUN.has(operationName) ? "press" : "live";
}

export const LIVE_DEBOUNCE_MS = 300;

/** Names tried for the languages the site's highlighter knows; others stay plain. */
export const INPUT_LANGUAGE: Readonly<Record<string, string>> = {
    toolforge_json_format: "json",
    toolforge_curl_convert: "shell",
    toolforge_html_markdown_convert: "html",
    toolforge_equation_convert: "plain",
    toolforge_hex_editor_dump: "hex",
};

export const OUTPUT_LANGUAGE: Readonly<Record<string, string>> = {
    toolforge_json_format: "json",
    toolforge_bson_convert: "json",
    toolforge_hex_editor_dump: "hex",
    toolforge_html_markdown_convert: "plain",
    toolforge_curl_convert: "shell",
};
