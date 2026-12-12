import type { McpTool } from "@/modules/mcp/types";

/**
 * How a chat treats each operation, decided by a person rather than by default.
 *
 * Chats are not end-to-end encrypted, keep their history, and are read by every
 * member of a group, so "run this tool" is not one behaviour. Three classes:
 *
 * - **`plain`** — arithmetic on what the caller typed. Answered in place.
 * - **`secret`** — the input or the output is a key, a password or a token.
 *   Answered privately and, where the platform allows, deleted afterwards. See
 *   `docs/case-studies/bots.md`.
 * - **`network`** — reaches somebody else's host. Metered harder than the rest
 *   and refused to very new Discord accounts.
 *
 * **Every operation in the registry is listed, and a test fails when one is
 * not**, so a tool cannot reach chat until somebody has decided how it is
 * handled. Written as a literal table rather than derived from `kind`, because
 * "offline" is a statement about cost and "secret" is a statement about
 * consequence, and the two are not the same set.
 */

export type Handling = "plain" | "secret" | "network";

/** Operations whose input or output is key material. */
export const SECRET_OPERATIONS = [
    "toolforge_aes_crypt",
    "toolforge_rsa_encrypt_crypt",
    "toolforge_rsa_generate",
    "toolforge_password_generate",
    "toolforge_secret_generate",
    "toolforge_jwt_sign",
    "toolforge_jwt_verify",
] as const;

/**
 * The subset of secret operations whose **input** is the secret — a key or a
 * token the caller pasted. On Telegram the bot deletes the caller's own message
 * after reading it. The generators have no secret input, only secret output.
 */
export const SECRET_INPUT_OPERATIONS = [
    "toolforge_aes_crypt",
    "toolforge_rsa_encrypt_crypt",
    "toolforge_jwt_sign",
    "toolforge_jwt_verify",
] as const;

/** Operations that make an outbound request on the caller's behalf. */
export const NETWORK_OPERATIONS = [
    "toolforge_domain_inspector_inspect",
    "toolforge_subdomain_lookup_lookup",
    "toolforge_ip_globe_map",
    "toolforge_link_preview_inspect",
    "toolforge_zakat_calculator_prices",
] as const;

/**
 * Everything else is `plain`, which is a decision and not a default: this list
 * is the other half of the table, and the completeness test compares all three
 * against the registry in both directions.
 */
export const PLAIN_OPERATIONS = [
    "toolforge_age_calculator_calculate",
    "toolforge_age_calculator_convert",
    "toolforge_base64_convert",
    "toolforge_bijoy_unicode_convert",
    "toolforge_bson_convert",
    "toolforge_chmod_convert",
    "toolforge_color_convert",
    "toolforge_cron_explain",
    "toolforge_curl_convert",
    "toolforge_diff_compare",
    "toolforge_docker_compose_convert",
    "toolforge_equation_convert",
    "toolforge_extract_info_scan",
    "toolforge_hash_compare",
    "toolforge_hash_detect",
    "toolforge_hash_generate",
    "toolforge_hex_editor_dump",
    "toolforge_hex_editor_find",
    "toolforge_hex_editor_inspect",
    "toolforge_html_markdown_convert",
    "toolforge_image_to_3d_build",
    "toolforge_json_format",
    "toolforge_jwt_decode",
    "toolforge_land_measurement_convert",
    "toolforge_link_preview_parse",
    "toolforge_lorem_generate",
    "toolforge_markdown_analyze",
    "toolforge_morse_audio",
    "toolforge_morse_convert",
    "toolforge_number_to_words_convert",
    "toolforge_pdf_converter_convert",
    "toolforge_photo_exif_read",
    "toolforge_photo_exif_strip",
    "toolforge_qr_generate",
    "toolforge_regex_test",
    "toolforge_slug_create",
    "toolforge_sort_lines",
    "toolforge_sql_formatter_format",
    "toolforge_text_case_convert",
    "toolforge_timestamp_convert",
    "toolforge_url_convert",
    "toolforge_url_parser_parse",
    "toolforge_uuid_generate",
    "toolforge_zakat_calculator_calculate",
] as const;

const SECRET = new Set<string>(SECRET_OPERATIONS);
const SECRET_INPUT = new Set<string>(SECRET_INPUT_OPERATIONS);
const NETWORK = new Set<string>(NETWORK_OPERATIONS);
const PLAIN = new Set<string>(PLAIN_OPERATIONS);

/** `null` means unclassified, which the caller must treat as a refusal. */
export function handlingOf(toolName: string): Handling | null {
    if (SECRET.has(toolName)) {
        return "secret";
    }

    if (NETWORK.has(toolName)) {
        return "network";
    }

    return PLAIN.has(toolName) ? "plain" : null;
}

/** True when the caller's own message holds the secret and should be removed. */
export function hasSecretInput(toolName: string): boolean {
    return SECRET_INPUT.has(toolName);
}

/**
 * What is wrong with the table, reported together: an operation in the registry
 * with no class, a class naming an operation that is gone, one named twice, and
 * a network-kind operation that is not classed `network`.
 */
export function handlingProblems(tools: readonly McpTool[]): readonly string[] {
    const problems: string[] = [];
    const known = new Set(tools.map((tool) => tool.name));
    const lists = [
        ["secret", SECRET_OPERATIONS],
        ["network", NETWORK_OPERATIONS],
        ["plain", PLAIN_OPERATIONS],
    ] as const;
    const seen = new Map<string, string>();

    for (const [label, names] of lists) {
        for (const name of names) {
            if (!known.has(name)) {
                problems.push(`${name} is classed ${label} but is not in the registry`);
            }

            const before = seen.get(name);

            if (before !== undefined) {
                problems.push(`${name} is classed twice: ${before} and ${label}`);
            }

            seen.set(name, label);
        }
    }

    for (const tool of tools) {
        if (tool.toolId === "catalog") {
            continue;
        }

        if (!seen.has(tool.name)) {
            problems.push(`${tool.name} is not classified: decide plain, secret or network`);
        }

        if (tool.kind === "network" && !NETWORK.has(tool.name)) {
            problems.push(`${tool.name} is a network operation and must be classed network`);
        }
    }

    return problems;
}
