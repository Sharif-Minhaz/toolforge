import { describe, expect, test } from "bun:test";

import { EXCLUDED_TOOL_IDS } from "@/modules/mcp/domain/surfaces";
import { MCP_TOOLS } from "@/modules/mcp/tools";
import { getTools } from "@/modules/tools/domain/tool-catalog";

import { BOT_LINK_OUTS, BOT_OPERATIONS } from "../domain/catalogue";
import { handlingProblems, handlingOf, hasSecretInput } from "../domain/handling";
import {
    DEFAULT_VERBS,
    FILE_INPUTS,
    MAX_COMMAND_LENGTH,
    aliasesOf,
    categoriesOf,
    resolveCommand,
} from "../domain/operations";

describe("handling classification", () => {
    test("every registry operation is classified, once, and nothing stale is listed", () => {
        expect(handlingProblems(MCP_TOOLS)).toEqual([]);
    });

    test("a network operation is never classed anything else", () => {
        for (const tool of MCP_TOOLS) {
            if (tool.kind === "network") {
                expect(handlingOf(tool.name)).toBe("network");
            }
        }
    });

    test("an unknown operation has no class, which callers refuse", () => {
        expect(handlingOf("toolforge_made_up_thing")).toBeNull();
    });

    test("key-bearing inputs are the ones whose own message gets deleted", () => {
        expect(hasSecretInput("toolforge_jwt_sign")).toBe(true);
        expect(hasSecretInput("toolforge_password_generate")).toBe(false);
        expect(handlingOf("toolforge_password_generate")).toBe("secret");
    });
});

describe("commands", () => {
    test("every classified operation became a command", () => {
        const expected = MCP_TOOLS.filter((tool) => tool.toolId !== "catalog").length;

        expect(BOT_OPERATIONS).toHaveLength(expected);
    });

    test("names are unique and fit what Telegram allows", () => {
        const names = BOT_OPERATIONS.map((operation) => operation.command);

        expect(new Set(names).size).toBe(names.length);

        for (const name of names) {
            expect(name).toMatch(/^[a-z0-9_]+$/);
            expect(name.length).toBeLessThanOrEqual(MAX_COMMAND_LENGTH);
        }
    });

    test("a tool with one operation is its own id; several keep the verb", () => {
        expect(resolveCommand(BOT_OPERATIONS, "base64")?.tool.name).toBe(
            "toolforge_base64_convert",
        );
        expect(resolveCommand(BOT_OPERATIONS, "hash_generate")?.tool.name).toBe(
            "toolforge_hash_generate",
        );
    });

    test("the bare id of a multi-operation tool reaches its everyday operation", () => {
        expect(resolveCommand(BOT_OPERATIONS, "hash")?.tool.name).toBe("toolforge_hash_generate");
        expect(resolveCommand(BOT_OPERATIONS, "jwt")?.tool.name).toBe("toolforge_jwt_decode");
        expect(resolveCommand(BOT_OPERATIONS, "Hash-Generate")?.command).toBe("hash_generate");
    });

    test("every multi-operation tool has a default, and every default names a real operation", () => {
        const perTool = new Map<string, number>();

        for (const operation of BOT_OPERATIONS) {
            perTool.set(operation.toolId, (perTool.get(operation.toolId) ?? 0) + 1);
        }

        for (const [toolId, count] of perTool) {
            if (count > 1) {
                expect(DEFAULT_VERBS[toolId]).toBeDefined();
            }
        }

        expect(aliasesOf(BOT_OPERATIONS).size).toBe(Object.keys(DEFAULT_VERBS).length);
    });

    test("an unknown command resolves to nothing", () => {
        expect(resolveCommand(BOT_OPERATIONS, "nope")).toBeNull();
    });

    test("every file input names a field the tool really has", () => {
        for (const [name, input] of Object.entries(FILE_INPUTS)) {
            const operation = BOT_OPERATIONS.find((candidate) => candidate.tool.name === name);

            expect(operation).toBeDefined();
            expect(operation?.fields.some((field) => field.key === input.field)).toBe(true);
        }
    });

    test("a command never collides with a link-out command", () => {
        const commands = new Set(BOT_OPERATIONS.map((operation) => operation.command));

        for (const linkOut of BOT_LINK_OUTS) {
            expect(commands.has(linkOut.command)).toBe(false);
        }
    });

    test("link-outs exist and every category an operation lives in is listed", () => {
        expect(BOT_LINK_OUTS.length).toBeGreaterThan(10);
        expect(categoriesOf(BOT_OPERATIONS).length).toBeGreaterThan(2);
    });

    test("every catalogue tool reaches a chat as a command, a link, or is excluded on purpose", () => {
        const runnable = new Set<string>(BOT_OPERATIONS.map((operation) => operation.toolId));
        const linked = new Set<string>(BOT_LINK_OUTS.map((linkOut) => linkOut.toolId));
        const excluded = new Set<string>(EXCLUDED_TOOL_IDS);
        const missing = getTools()
            .map((tool) => tool.id)
            .filter((id) => !runnable.has(id) && !linked.has(id) && !excluded.has(id));

        expect(missing).toEqual([]);
    });
});
