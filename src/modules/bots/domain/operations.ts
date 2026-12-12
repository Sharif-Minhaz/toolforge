import type { McpTool } from "@/modules/mcp/types";
import type { ToolCategory, ToolId } from "@/modules/tools/types";

import { fieldsOf, primaryKey, type Field } from "./fields";
import { handlingOf, type Handling } from "./handling";

/**
 * The registry, as a chat sees it: a command per operation.
 *
 * **One command per MCP operation**, named from the tool so a name in chat and a
 * name on the endpoint are the same word. A tool with one operation is its own
 * id — `/base64` — and a tool with several keeps the verb — `/hash_generate`,
 * `/hash_compare` — with the bare id (`/hash`) as an alias for its everyday one.
 *
 * Underscores, never hyphens, because that is what Telegram allows in a command
 * (`a-z`, `0-9`, `_`, at most 32), and one spelling across both platforms means
 * a person never has to remember which they are on.
 */

/** How many characters Telegram allows in a command. Discord's limit is the same. */
export const MAX_COMMAND_LENGTH = 32;

/**
 * What a bare tool id means when the tool has several operations. A test fails
 * for any multi-operation tool missing here, so an alias is a decision rather
 * than whichever operation happened to sort first.
 */
export const DEFAULT_VERBS: Readonly<Record<string, string>> = {
    "age-calculator": "calculate",
    hash: "generate",
    "hex-editor": "dump",
    jwt: "decode",
    "link-preview": "parse",
    morse: "convert",
    "photo-exif": "read",
    "zakat-calculator": "calculate",
};

/**
 * Operations that read a file the person attached, and which field it fills.
 *
 * `encoding` names the companion field when the file has to be declared as
 * Base64 (`pdf_converter_convert` takes text or Base64 in the same `content`),
 * and `name` the field that carries the file's own name, which that tool uses to
 * choose the format.
 */
export type FileInput = {
    readonly field: string;
    readonly encodingField?: string;
    readonly nameField?: string;
};

export const FILE_INPUTS: Readonly<Record<string, FileInput>> = {
    toolforge_photo_exif_read: { field: "photo" },
    toolforge_photo_exif_strip: { field: "photo" },
    toolforge_hex_editor_dump: { field: "bytes" },
    toolforge_hex_editor_inspect: { field: "bytes" },
    toolforge_hex_editor_find: { field: "bytes" },
    toolforge_pdf_converter_convert: {
        field: "content",
        encodingField: "encoding",
        nameField: "filename",
    },
};

/** The largest attachment a bot will download, before the tool's own ceiling applies. */
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

export type BotOperation = {
    /** `base64`, `hash_generate`. Unique, ≤ 32 characters, `[a-z0-9_]`. */
    readonly command: string;
    readonly tool: McpTool;
    readonly toolId: ToolId;
    readonly category: ToolCategory;
    readonly handling: Handling;
    readonly fields: readonly Field[];
    /** The field the message's own text fills, or `null` for a tool that takes no text. */
    readonly primary: string | null;
    readonly fileInput: FileInput | null;
};

export function buildOperations(
    tools: readonly McpTool[],
    categoryOf: (toolId: ToolId) => ToolCategory | null,
): readonly BotOperation[] {
    const registered = tools.filter(
        (tool): tool is McpTool & { toolId: ToolId } => tool.toolId !== "catalog",
    );
    const perTool = new Map<string, number>();

    for (const tool of registered) {
        perTool.set(tool.toolId, (perTool.get(tool.toolId) ?? 0) + 1);
    }

    const operations: BotOperation[] = [];

    for (const tool of registered) {
        const category = categoryOf(tool.toolId);
        const handling = handlingOf(tool.name);

        // Unclassified or uncatalogued operations are left out rather than
        // guessed at; `handling.test.ts` is what makes that a build failure.
        if (category === null || handling === null) {
            continue;
        }

        const fields = fieldsOf(tool);

        operations.push({
            command: commandFor(tool, (perTool.get(tool.toolId) ?? 0) > 1),
            tool,
            toolId: tool.toolId,
            category,
            handling,
            fields,
            primary: primaryKey(fields),
            fileInput: FILE_INPUTS[tool.name] ?? null,
        });
    }

    return operations;
}

function commandFor(tool: McpTool, hasSiblings: boolean): string {
    const rest = tool.name.replace(/^toolforge_/, "");

    return hasSiblings ? rest : tool.toolId.replaceAll("-", "_");
}

/** The name a bare tool id resolves through, or `null` when it has no alias. */
export function aliasesOf(operations: readonly BotOperation[]): ReadonlyMap<string, BotOperation> {
    const aliases = new Map<string, BotOperation>();
    const taken = new Set(operations.map((operation) => operation.command));

    for (const [toolId, verb] of Object.entries(DEFAULT_VERBS)) {
        const target = operations.find(
            (operation) => operation.toolId === toolId && operation.tool.name.endsWith(`_${verb}`),
        );
        const alias = toolId.replaceAll("-", "_");

        if (target !== undefined && !taken.has(alias)) {
            aliases.set(alias, target);
        }
    }

    return aliases;
}

/** A typed command (without its slash) to the operation it names. */
export function resolveCommand(
    operations: readonly BotOperation[],
    name: string,
): BotOperation | null {
    const wanted = name.toLowerCase().replaceAll("-", "_");

    return (
        operations.find((operation) => operation.command === wanted) ??
        aliasesOf(operations).get(wanted) ??
        null
    );
}

/** Operations a person can reach, grouped the way `/tools` shows them. */
export function operationsInCategory(
    operations: readonly BotOperation[],
    category: ToolCategory,
): readonly BotOperation[] {
    return operations.filter((operation) => operation.category === category);
}

export function categoriesOf(operations: readonly BotOperation[]): readonly ToolCategory[] {
    const present = new Set(operations.map((operation) => operation.category));

    return (
        [
            "developer",
            "security",
            "text",
            "calculators",
            "internet",
            "images",
            "ai",
            "devices",
        ] as const
    ).filter((category) => present.has(category));
}
