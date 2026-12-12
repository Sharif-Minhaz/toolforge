/**
 * One working input per local operation, keyed by the registry's tool name.
 *
 * This exists for the tests, and it is also what makes rule 20a bite: a new
 * local tool with no entry here fails the suite, so nobody can add one without
 * also exercising it through the extension. The values are small on purpose.
 */

export const SAMPLE_JPEG_BASE64 =
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

const MD5_HELLO = "5d41402abc4b2a76b9719d911017c592";
const SECRET = "s3cret-s3cret-s3cret-s3cret";

export const SAMPLE_INPUTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
    toolforge_aes_crypt: { text: "hello", secret: "pw" },
    toolforge_age_calculator_calculate: { birth: "1990-05-17" },
    toolforge_age_calculator_convert: { calendar: "gregorian", year: 2024, month: 3, day: 1 },
    toolforge_base64_convert: { text: "hello" },
    toolforge_bijoy_unicode_convert: { text: "Avwg" },
    toolforge_bson_convert: { input: '{"a":1}' },
    toolforge_chmod_convert: { mode: "755" },
    toolforge_color_convert: { color: "#ff8800" },
    toolforge_cron_explain: { expression: "*/5 * * * *" },
    toolforge_curl_convert: { input: "curl https://example.com -H 'A: b'" },
    toolforge_diff_compare: { left: "a\nb", right: "a\nc" },
    toolforge_docker_compose_convert: { input: "docker run -p 80:80 nginx" },
    toolforge_equation_convert: { text: "x2 + y2 = r2" },
    toolforge_extract_info_scan: { text: "mail a@b.com or call +1 202 555 0100" },
    toolforge_hash_compare: { left: MD5_HELLO, right: MD5_HELLO },
    toolforge_hash_detect: { value: MD5_HELLO },
    toolforge_hash_generate: { text: "hello" },
    toolforge_hex_editor_dump: { bytes: "48656c6c6f" },
    toolforge_hex_editor_find: { bytes: "48656c6c6f", query: "6c6c" },
    toolforge_hex_editor_inspect: { bytes: "48656c6c6f" },
    toolforge_html_markdown_convert: { text: "<h1>Hi</h1><p>x</p>" },
    toolforge_image_to_3d_build: {
        parts: [
            { name: "a", shape: "box", size: [1, 1, 1], position: [0, 0, 0], color: "#ff0000" },
        ],
    },
    toolforge_json_format: { input: '{"b":1,"a":[1,2]}' },
    toolforge_jwt_decode: {
        token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.sig",
    },
    toolforge_jwt_sign: { payloadJson: '{"sub":"1"}', secret: SECRET },
    toolforge_jwt_verify: {
        token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.sig",
        algorithm: "HS256",
        secret: SECRET,
    },
    toolforge_land_measurement_convert: { value: "1" },
    toolforge_link_preview_parse: {
        html: "<title>T</title><meta property='og:title' content='X'>",
    },
    toolforge_lorem_generate: {},
    toolforge_markdown_analyze: { markdown: "# T\n\nbody" },
    toolforge_morse_audio: { text: "sos" },
    toolforge_morse_convert: { text: "sos" },
    toolforge_number_to_words_convert: { number: "1234" },
    toolforge_password_generate: {},
    toolforge_pdf_converter_convert: { filename: "a.md", content: "# Hi\n\ntext" },
    toolforge_photo_exif_read: { photo: SAMPLE_JPEG_BASE64 },
    toolforge_photo_exif_strip: { photo: SAMPLE_JPEG_BASE64 },
    toolforge_qr_generate: { text: "https://example.com" },
    toolforge_regex_test: { pattern: "a+", testString: "caat" },
    toolforge_rsa_encrypt_crypt: { text: "hi", keyText: "" },
    toolforge_rsa_generate: {},
    toolforge_secret_generate: {},
    toolforge_slug_create: { text: "Hello World!" },
    toolforge_sort_lines: { text: "b\na" },
    toolforge_sql_formatter_format: { sql: "select a,b from t where x=1" },
    toolforge_text_case_convert: { text: "hello world" },
    toolforge_timestamp_convert: { input: "1700000000" },
    toolforge_url_convert: { text: "a b&c" },
    toolforge_url_parser_parse: { url: "https://a.com:8080/p?q=1#h" },
    toolforge_uuid_generate: {},
    toolforge_zakat_calculator_calculate: { goldPricePerGram: "70", silverPricePerGram: "1" },
};

type Runner = (name: string, args: unknown) => Promise<{ ok: boolean; data?: unknown }>;

function field(outcome: { ok: boolean; data?: unknown }, key: string): string {
    const data = outcome.data;

    if (!outcome.ok || typeof data !== "object" || data === null) {
        throw new Error(`sample setup failed reading ${key}`);
    }

    return String((data as Record<string, unknown>)[key]);
}

/**
 * The sample for an operation, with anything that must come from another tool
 * filled in: an RSA message needs a real public key, and a JWT can only be
 * verified if it was really signed. Everything else is the literal sample.
 */
export async function resolveSample(name: string, run: Runner): Promise<Record<string, unknown>> {
    const sample = { ...SAMPLE_INPUTS[name] };

    if (name === "toolforge_rsa_encrypt_crypt") {
        sample.keyText = field(await run("toolforge_rsa_generate", {}), "publicKey");
    }

    if (name === "toolforge_jwt_verify" || name === "toolforge_jwt_decode") {
        sample.token = field(
            await run("toolforge_jwt_sign", SAMPLE_INPUTS.toolforge_jwt_sign),
            "token",
        );
    }

    return sample;
}
