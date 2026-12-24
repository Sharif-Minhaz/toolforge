import { describe, expect, test } from "bun:test";

import { imageTo3dBuildTool } from "@/modules/mcp/tools/image-to-3d";
import { base64ToBytes } from "@/modules/tools/domain/base64";

const MUG_PARTS = [
    {
        name: "mug body",
        shape: "cylinder",
        size: [8, 12, 8],
        position: [0, 6, 0],
        color: "#8b1a1a",
    },
    {
        name: "mug handle",
        shape: "torus",
        axis: "z",
        size: [3, 7, 2.5],
        position: [4, 6, 0],
        color: "#8b1a1a",
    },
];

describe("toolforge_image_to_3d_build", () => {
    test("builds the description a caller wrote into a GLB it can open", async () => {
        const outcome = await imageTo3dBuildTool.run({ name: "red mug", parts: MUG_PARTS });

        expect(outcome.ok).toBe(true);

        if (!outcome.ok) {
            return;
        }

        const data = outcome.data as { base64: string; parts: string[]; heightMm: number };
        const bytes = base64ToBytes(data.base64);

        // `glTF` magic: the file is a GLB, not a refusal wearing base64.
        expect(new TextDecoder().decode(bytes?.subarray(0, 4))).toBe("glTF");
        expect(data.parts).toEqual(["mug body", "mug handle"]);
        expect(data.heightMm).toBe(120);
    });

    test("scales to the height asked for", async () => {
        const outcome = await imageTo3dBuildTool.run({
            parts: MUG_PARTS,
            height: 60,
            format: "stl",
        });

        expect(outcome.ok && (outcome.data as { heightMm: number }).heightMm).toBe(60);
    });

    test("takes a piece by its two ends", async () => {
        const outcome = await imageTo3dBuildTool.run({
            parts: [
                {
                    name: "leaning post",
                    shape: "bar",
                    from: [0, 0, 0],
                    to: [0, 40, -30],
                    width: 0.1,
                    thickness: 0.1,
                },
            ],
        });

        expect(outcome.ok).toBe(true);
        // 40 cm up, whatever the 50 cm length: it leans rather than stands.
        expect(outcome.ok && (outcome.data as { heightMm: number }).heightMm).toBe(401);
    });

    const wheels = (count: number) => ({
        name: "road wheels",
        shape: "row",
        of: "cylinder",
        axis: "x",
        size: [8, 15, 15],
        count,
        first: [20, 7.5, 40],
        last: [20, 7.5, -40],
        mirror: true,
    });

    test("writes a row out, each piece by its own name", async () => {
        const outcome = await imageTo3dBuildTool.run({ parts: [wheels(5)] });

        expect(outcome.ok && [...new Set((outcome.data as { parts: string[] }).parts)]).toEqual(
            [1, 2, 3, 4, 5].map((index) => `road wheel ${index}`),
        );
    });

    test("refuses rows that come to more parts than there can be, rather than drop some", async () => {
        const outcome = await imageTo3dBuildTool.run({
            parts: Array.from({ length: 4 }, () => wheels(12)),
        });

        expect(outcome.ok ? "built" : outcome.reason).toBe("too_many_parts");
    });

    test("refuses, by name, a description with nothing buildable in it", async () => {
        const outcome = await imageTo3dBuildTool.run({
            parts: [{ name: "x", shape: "teapot", size: [1, 1, 1], position: [0, 0, 0] }],
        });

        expect(outcome.ok).toBe(false);
    });
});
