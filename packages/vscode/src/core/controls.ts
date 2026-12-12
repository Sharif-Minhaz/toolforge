import { z } from "zod";

/**
 * A tool's input schema, turned into the controls that ask for it.
 *
 * One mapper feeds the command-palette flow today and the Workbench panel next,
 * so the two can never disagree about what a tool needs. It reads the JSON
 * Schema Zod publishes rather than Zod's internals, which is also what an MCP
 * client sees — the extension asks for exactly what a model is told to send.
 */

type Base = {
    readonly key: string;
    readonly label: string;
    readonly description: string;
    readonly required: boolean;
};

export type Control = Base &
    (
        | {
              readonly kind: "text";
              readonly multiline: boolean;
              readonly maxLength: number | null;
              readonly defaultValue: string | null;
          }
        | {
              readonly kind: "number";
              readonly integer: boolean;
              readonly min: number | null;
              readonly max: number | null;
              readonly defaultValue: number | null;
          }
        | { readonly kind: "boolean"; readonly defaultValue: boolean | null }
        | {
              readonly kind: "choice";
              readonly options: readonly string[];
              readonly defaultValue: string | null;
          }
        // Arrays and objects: asked for as a JSON document, because a palette
        // cannot honestly draw a list of parts or a nested contact card.
        | { readonly kind: "json"; readonly defaultValue: unknown }
    );

type JsonSchemaNode = {
    type?: string | readonly string[];
    enum?: readonly unknown[];
    default?: unknown;
    description?: string;
    maxLength?: number;
    minimum?: number;
    maximum?: number;
};

/** Where a text box is a document rather than a line. */
const MULTILINE_FROM = 200;

export function buildControls(schema: z.ZodObject<z.ZodRawShape>): readonly Control[] {
    const json = z.toJSONSchema(schema, { io: "input" }) as {
        properties?: Record<string, JsonSchemaNode>;
        required?: readonly string[];
    };
    const required = new Set(json.required ?? []);

    return Object.entries(json.properties ?? {}).map(([key, node]) =>
        toControl(key, node, required.has(key)),
    );
}

function toControl(key: string, node: JsonSchemaNode, required: boolean): Control {
    const base: Base = {
        key,
        label: humanise(key),
        description: node.description ?? "",
        required,
    };

    if (node.enum !== undefined && node.enum.every((option) => typeof option === "string")) {
        return {
            ...base,
            kind: "choice",
            options: node.enum as readonly string[],
            defaultValue: typeof node.default === "string" ? node.default : null,
        };
    }

    switch (node.type) {
        case "string":
            return {
                ...base,
                kind: "text",
                multiline: (node.maxLength ?? Number.POSITIVE_INFINITY) >= MULTILINE_FROM,
                maxLength: node.maxLength ?? null,
                defaultValue: typeof node.default === "string" ? node.default : null,
            };
        case "integer":
        case "number":
            return {
                ...base,
                kind: "number",
                integer: node.type === "integer",
                min: node.minimum ?? null,
                max: node.maximum ?? null,
                defaultValue: typeof node.default === "number" ? node.default : null,
            };
        case "boolean":
            return {
                ...base,
                kind: "boolean",
                defaultValue: typeof node.default === "boolean" ? node.default : null,
            };
        default:
            return { ...base, kind: "json", defaultValue: node.default ?? null };
    }
}

/** `payloadJson` → `Payload json`. Labels are for a palette prompt, not a catalogue. */
export function humanise(key: string): string {
    const spaced = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ");

    return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/** Names tried, in order, when no required text field leads. */
const PRIMARY_NAMES = ["text", "input", "content", "value"] as const;

/**
 * The field the current selection fills.
 *
 * The first required text field, which for `diff` is `left` and for `hash` is
 * `text`. A tool with none — `uuid`, `password` — has no primary field and runs
 * without the editor's text.
 */
export function primaryTextKey(controls: readonly Control[]): string | null {
    const firstRequired = controls.find((control) => control.kind === "text" && control.required);

    if (firstRequired !== undefined) {
        return firstRequired.key;
    }

    for (const name of PRIMARY_NAMES) {
        if (controls.some((control) => control.kind === "text" && control.key === name)) {
            return name;
        }
    }

    return null;
}
