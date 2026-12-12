import { z } from "zod";

import type { McpTool } from "@/modules/mcp/types";

/**
 * A tool's arguments, as the fields a chat can ask for.
 *
 * Read from the JSON Schema Zod publishes for the tool, which is also what an
 * MCP client sees — so a bot asks for exactly what a model is told to send, and
 * the extension, the two bots and the endpoint can never disagree about what a
 * tool takes. The tool's own strict schema stays the one validator: nothing in
 * this file decides whether a value is *acceptable*, only what *shape* to try.
 */

export type Field = {
    /** The schema's key — `urlSafe`. */
    readonly key: string;
    readonly description: string;
    readonly required: boolean;
} & (
    | { readonly kind: "text"; readonly maxLength: number | null }
    | { readonly kind: "number"; readonly integer: boolean }
    | { readonly kind: "boolean" }
    // `numeric` when the options are numbers (`keySize: 128 | 192 | 256`): the
    // person picks a word, and the value sent is the number it spells.
    | { readonly kind: "choice"; readonly options: readonly string[]; readonly numeric: boolean }
    // Arrays and objects: a chat has nowhere to draw a list of parts, so they
    // are typed as a JSON document and parsed on the way in.
    | { readonly kind: "json" }
);

type JsonSchemaNode = {
    type?: string | readonly string[];
    enum?: readonly unknown[];
    const?: unknown;
    anyOf?: readonly JsonSchemaNode[];
    description?: string;
    maxLength?: number;
};

export function fieldsOf(tool: McpTool): readonly Field[] {
    const json = z.toJSONSchema(tool.inputSchema, { io: "input" }) as {
        properties?: Record<string, JsonSchemaNode>;
        required?: readonly string[];
    };
    const required = new Set(json.required ?? []);

    return Object.entries(json.properties ?? {}).map(([key, node]) =>
        toField(key, node, required.has(key)),
    );
}

function toField(key: string, outer: JsonSchemaNode, required: boolean): Field {
    const node = unwrap(outer);
    const base = { key, description: outer.description ?? node.description ?? "", required };

    const constants = node.anyOf?.map((member) => member.const);

    if (constants !== undefined && constants.length > 0) {
        if (constants.every((value) => typeof value === "string")) {
            return { ...base, kind: "choice", options: constants as string[], numeric: false };
        }

        if (constants.every((value) => typeof value === "number")) {
            return { ...base, kind: "choice", options: constants.map(String), numeric: true };
        }
    }

    if (node.enum !== undefined && node.enum.every((option) => typeof option === "string")) {
        return {
            ...base,
            kind: "choice",
            options: node.enum as readonly string[],
            numeric: false,
        };
    }

    switch (node.type) {
        case "string":
            return { ...base, kind: "text", maxLength: node.maxLength ?? null };
        case "integer":
        case "number":
            return { ...base, kind: "number", integer: node.type === "integer" };
        case "boolean":
            return { ...base, kind: "boolean" };
        default:
            return { ...base, kind: "json" };
    }
}

/**
 * `T | null` is the field `T`: a chat has no way to type `null`, and leaving the
 * option off is how it is expressed. Any other union is left as it is.
 */
function unwrap(node: JsonSchemaNode): JsonSchemaNode {
    const members = node.anyOf?.filter((member) => member.type !== "null");

    if (node.anyOf === undefined || members === undefined || members.length === node.anyOf.length) {
        return node;
    }

    const only = members.length === 1 ? members[0] : undefined;

    return only === undefined
        ? { ...node, anyOf: members }
        : { ...only, description: node.description };
}

/** Names tried, in order, when no required text field leads. */
const PRIMARY_NAMES = ["text", "input", "content", "value"] as const;

/**
 * The field the message's own text fills.
 *
 * The first required text field — for `diff` that is `left`, for `hash` it is
 * `text`. A tool with none (`uuid`, `password`) has no primary field and runs
 * without text.
 */
export function primaryKey(fields: readonly Field[]): string | null {
    const firstRequired = fields.find((field) => field.kind === "text" && field.required);

    if (firstRequired !== undefined) {
        return firstRequired.key;
    }

    for (const name of PRIMARY_NAMES) {
        if (fields.some((field) => field.kind === "text" && field.key === name)) {
            return name;
        }
    }

    return null;
}

/**
 * What a person types for a field: `urlSafe` → `url-safe`.
 *
 * Kebab-case on Telegram, where a flag is typed by hand; `snakeName` below for
 * Discord, whose option names may not contain a capital letter.
 */
export function kebabName(key: string): string {
    return key.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

export function snakeName(key: string): string {
    return kebabName(key).replaceAll("-", "_");
}

/** Every spelling a person might use for `key`, for matching a flag to a field. */
export function spellingsOf(key: string): readonly string[] {
    return [key, kebabName(key), snakeName(key)];
}
