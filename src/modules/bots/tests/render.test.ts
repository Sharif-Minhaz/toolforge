import { describe, expect, test } from "bun:test";

import { MCP_TOOLS } from "@/modules/mcp/tools";

import { chooseDelivery, describeSize } from "../domain/deliver";
import { renderOutcome } from "../domain/render";

function tool(name: string) {
    const found = MCP_TOOLS.find((candidate) => candidate.name === name);

    if (found === undefined) {
        throw new Error(name);
    }

    return found;
}

describe("renderOutcome", () => {
    test("a tool with one answer is shown as just that answer", async () => {
        const reply = renderOutcome(await tool("toolforge_base64_convert").run({ text: "hello" }));

        expect(reply).toMatchObject({ ok: true, body: "aGVsbG8=", isJson: false, files: [] });
    });

    test("a tool without a single answer shows the rest of its data as JSON", async () => {
        const reply = renderOutcome(
            await tool("toolforge_cron_explain").run({ expression: "0 3 * * 1-5" }),
        );

        expect(reply.isJson).toBe(true);
        expect(JSON.parse(reply.body)).toHaveProperty("runs");
    });

    test("a refusal keeps its domain name and lists what was wrong", async () => {
        const reply = renderOutcome(await tool("toolforge_json_format").run({ text: "{}" }));

        expect(reply.ok).toBe(false);
        expect(reply.reason).toBe("invalid_arguments");
        expect(reply.body).toContain("input: ");
    });

    test("a WAV leaves the body and arrives as an audio file", async () => {
        const reply = renderOutcome(await tool("toolforge_morse_audio").run({ text: "sos" }));

        expect(reply.files).toHaveLength(1);
        expect(reply.files[0]).toMatchObject({ mime: "audio/wav", kind: "audio" });
        expect(reply.body).not.toContain("UklGR");
    });

    test("a QR code arrives as an SVG document", async () => {
        const reply = renderOutcome(await tool("toolforge_qr_generate").run({ text: "hi" }));

        expect(reply.files[0]).toMatchObject({ filename: "qr.svg", mime: "image/svg+xml" });
    });
});

describe("chooseDelivery", () => {
    const reply = {
        ok: true,
        reason: null,
        summary: "ok",
        body: "x".repeat(5000),
        isJson: false,
        files: [],
    };

    test("a message that fits goes out as it is", () => {
        const delivery = chooseDelivery(reply, "short", 4096, "caption");

        expect(delivery).toMatchObject({ text: "short", overflowed: false });
        expect(delivery.files).toHaveLength(0);
    });

    test("one over the limit becomes a file with the whole body, never a cut one", () => {
        const delivery = chooseDelivery(reply, "x".repeat(4097), 4096, "caption");

        expect(delivery.overflowed).toBe(true);
        expect(delivery.text).toBe("caption");
        expect(delivery.files[0]?.bytes.length).toBe(5000);
        expect(delivery.files[0]?.filename).toBe("result.txt");
    });

    test("an overflowing JSON body is a .json file", () => {
        const delivery = chooseDelivery({ ...reply, isJson: true }, "x".repeat(2001), 2000, "c");

        expect(delivery.files[0]).toMatchObject({
            filename: "result.json",
            mime: "application/json",
        });
    });

    test("sizes read the way a person says them", () => {
        expect(describeSize(900)).toBe("900 B");
        expect(describeSize(3277)).toBe("3.2 KB");
        expect(describeSize(5 * 1024 * 1024)).toBe("5.0 MB");
    });
});
