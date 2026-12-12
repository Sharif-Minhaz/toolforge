import { describe, expect, test } from "bun:test";

import {
    BROWSER_ONLY_TOOL_IDS,
    classifySurfaces,
    EXCLUDED_TOOL_IDS,
    LINK_OUT_TOOL_IDS,
} from "@/modules/mcp/domain/surfaces";
import { MCP_TOOLS } from "@/modules/mcp/tools";
import { TOOL_IDS } from "@/modules/tools/types";

import { z } from "zod";

import { defineMcpTool } from "../domain/define-tool";
import { succeed } from "../domain/result";

// This is the test behind CLAUDE.md rule 20a. If it fails, a tool was added,
// renamed or removed without telling the extension and the two bots.
describe("the real catalogue", () => {
    const { entries, problems } = classifySurfaces(MCP_TOOLS, TOOL_IDS);

    test("every catalogue tool is classified exactly once", () => {
        expect(problems).toEqual([]);
        expect(entries).toHaveLength(TOOL_IDS.length);
    });

    test("the three lists do not overlap", () => {
        const all = [...BROWSER_ONLY_TOOL_IDS, ...LINK_OUT_TOOL_IDS, ...EXCLUDED_TOOL_IDS];

        expect(new Set(all).size).toBe(all.length);
    });

    test("a tool with an MCP adapter is never also listed as outside it", () => {
        const owners = new Set(MCP_TOOLS.map((tool) => tool.toolId));

        for (const id of [...BROWSER_ONLY_TOOL_IDS, ...LINK_OUT_TOOL_IDS, ...EXCLUDED_TOOL_IDS]) {
            expect(owners.has(id)).toBe(false);
        }
    });

    test("every MCP operation lands in exactly one entry", () => {
        const placed = entries.flatMap((entry) => [
            ...entry.offlineOperations,
            ...entry.networkOperations,
        ]);
        const counted = MCP_TOOLS.filter((tool) => tool.toolId !== "catalog").map(
            (tool) => tool.name,
        );

        expect([...placed].sort()).toEqual([...counted].sort());
    });
});

describe("classifySurfaces on fixtures", () => {
    const fake = (toolId: "my-ip" | "uuid") =>
        defineMcpTool({
            toolId,
            verb: "generate",
            title: "Generate",
            description: "d",
            kind: "offline",
            inputSchema: z.object({}),
            run: () => succeed("ok", {}),
        });

    test("names a tool nobody classified", () => {
        // Dropping the Base64 adapter leaves it with no tier at all.
        const withoutBase64 = MCP_TOOLS.filter((tool) => tool.toolId !== "base64");
        const { problems } = classifySurfaces(withoutBase64, TOOL_IDS);

        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain("base64 is not classified");
    });

    test("names a tool that has an adapter and is also listed as outside MCP", () => {
        const { problems } = classifySurfaces([...MCP_TOOLS, fake("my-ip")], TOOL_IDS);

        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain("my-ip has MCP operations");
    });

    test("names an id that is not in the catalogue", () => {
        const { problems } = classifySurfaces(
            MCP_TOOLS,
            TOOL_IDS.filter((id) => id !== "port-scanner"),
        );

        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain("port-scanner is listed as excluded");
    });
});
