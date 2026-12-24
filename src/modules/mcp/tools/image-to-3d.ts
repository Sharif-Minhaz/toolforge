import { z } from "zod";

import { buildObjectMesh, meshHeight, scaleMesh } from "@/modules/image-to-3d/domain/assemble";
import {
    DEFAULT_SETTINGS,
    FORMAT_EXTENSIONS,
    MAX_HEIGHT_MM,
    MAX_PARTS,
    MAX_PROFILE_POINTS,
    MAX_ROW_COUNT,
    MIN_HEIGHT_MM,
    MIN_ROW_COUNT,
} from "@/modules/image-to-3d/domain/constants";
import { buildModelBytes } from "@/modules/image-to-3d/domain/export";
import { BAR_SECTIONS, PART_AXES, PART_SHAPES, ROW_SHAPES } from "@/modules/image-to-3d/types";
import {
    meshDetailSchema,
    modelFormatSchema,
} from "@/modules/image-to-3d/validation/model-options";
import { parseObjectSpec } from "@/modules/image-to-3d/validation/object-spec";
import { bytesToBase64 } from "@/modules/tools/domain/base64";

import { defineMcpTool } from "../domain/define-tool";
import { refuse, refuseWithReason, succeed } from "../domain/result";

/**
 * The Image to 3D Model's second half — a description of an object as
 * primitives, built into a mesh and written as GLB, OBJ, STL or PLY.
 *
 * Exposed under `CLAUDE.md` rule 20 because that half needs no canvas, no
 * worker and nobody's API budget: the builder and the four writers are pure,
 * and `reference.test.ts` already drives them through three.js's own loaders
 * under `bun test`. The *first* half — sending a picture to a vision model to
 * get the description — is withheld, for the AI tools' reason in `index.ts`:
 * it spends the Workers AI allowance this deployment shares between tools, and
 * a model calling over MCP has eyes of its own. It can look at the picture and
 * write the parts itself, which is exactly what this tool takes.
 *
 * What the page does with the photo afterwards — fitting the parts to it, cutting them
 * along their outline in it, wearing it, moulding a body from it — is withheld too. It
 * needs the decoded pixels and a second question to the model, and there is no picture here.
 *
 * The parts are the same shape the page's vision model is asked for, read by
 * the same `parseObjectSpec`, so a description that builds here builds there
 * and is bounded by the same rules.
 *
 * The output is bounded too: a file that came back as several megabytes of
 * base64 would be several megabytes of somebody's context window, so past the
 * ceiling the call is refused by name with the setting that would shrink it.
 */

/** The file itself, before base64 turns it into four thirds of that. */
const MAX_MCP_MODEL_BYTES = 1_572_864;

/*
 * Arrays of a fixed length, never `z.tuple`. A tuple publishes `items` as an
 * array of schemas, which ChatGPT refuses — and it refuses the whole server's
 * tool list, not the one tool. `tests/protocol.test.ts` holds every tool to it.
 */
const vector3 = z.array(z.number().finite()).length(3);

const nameSchema = z
    .string()
    .max(80)
    .describe("Two or three plain words: `mug handle`, `left ear`");

const colorSchema = z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#9ca3af")
    .describe("The part's colour as #rrggbb");

const mirrorSchema = z
    .boolean()
    .default(false)
    .describe("Add a copy mirrored across x = 0, for one of a left/right pair");

/** A piece given by its two ends — the form that cannot be turned the wrong way. */
const barSchema = z.object({
    name: nameSchema,
    shape: z
        .literal("bar")
        .describe(
            "A piece running from one place to another: a leg, an armrest, a rail, a lamp arm, a spout, or a backrest or cushion that leans",
        ),
    section: z
        .enum(BAR_SECTIONS)
        .default("square")
        .describe(
            "Cut across: square for a sharp-edged beam or board, eased for wood with rounded edges, round for a rod, soft for a cushion",
        ),
    from: vector3.describe("Centimetres: the middle of one end"),
    to: vector3.describe("Centimetres: the middle of the other end"),
    width: z.number().finite().positive().describe("Centimetres across, level with the ground"),
    thickness: z.number().finite().positive().describe("Centimetres across the other way"),
    taper: z
        .number()
        .finite()
        .default(1)
        .describe("Width at `to` as a share of the width at `from`, 0–1. Ignored when soft"),
    color: colorSchema,
    mirror: mirrorSchema,
});

/** Several of one piece in a line, written once: `readRow` in the parser writes them out. */
const rowSchema = z.object({
    name: nameSchema,
    shape: z
        .literal("row")
        .describe(
            "Identical pieces in a straight line at equal distances: the road wheels along one side of a tank, the legs along a bench",
        ),
    of: z.enum(ROW_SHAPES).describe("The shape of one piece"),
    axis: z.enum(PART_AXES).default("y").describe("The world axis one piece's length runs along"),
    size: vector3.describe("Centimetres along world x, y and z: the box one piece fills"),
    count: z
        .number()
        .int()
        .min(MIN_ROW_COUNT)
        .max(MAX_ROW_COUNT)
        .describe("How many pieces are in the line, each counting as a part"),
    first: vector3.describe("Centimetres: the centre of the piece at one end of the line"),
    last: vector3.describe("Centimetres: the centre of the piece at the other end"),
    color: colorSchema,
    mirror: mirrorSchema,
});

const solidSchema = z.object({
    name: nameSchema,
    shape: z
        .enum(PART_SHAPES)
        .describe(
            "box (sharp edges), rounded_box (softened ones), cushion (a stuffed pillow, thin at its edges), cylinder, cone, sphere (an ellipsoid filling the box), capsule, torus (a ring), or lathe (a turned shape from `profile`)",
        ),
    axis: z
        .enum(PART_AXES)
        .default("y")
        .describe("The world axis the part's length runs along; `y` is upright"),
    size: vector3.describe(
        "Centimetres along world x, y and z — the box the part fills. For a torus, the axis extent is the tube's depth",
    ),
    position: vector3.describe("Centimetres: the centre of that box. Y is up, +z faces the viewer"),
    tilt: vector3
        .default([0, 0, 0])
        .describe("Degrees about x, y, z, applied in that order, for a part that leans"),
    taper: z
        .number()
        .finite()
        .default(1)
        .describe("Box and cylinder only: top width as a share of the bottom, 0–1"),
    profile: z
        .array(z.array(z.number().finite()).length(2))
        .max(MAX_PROFILE_POINTS)
        .default([])
        .describe(
            "Lathe only: [radius, height] points tracing one side from bottom to top, any unit — stretched to fill the box",
        ),
    color: colorSchema,
    hollow: z
        .boolean()
        .default(false)
        .describe(
            "Cylinder or lathe only: an open container — cup, bowl, vase — built as a thin wall and floor, open at the top. Never add separate interior or lid parts",
        ),
    inner_color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional()
        .describe("The inside of a hollow part as #rrggbb, when it differs from `color`"),
    mirror: mirrorSchema,
});

export const imageTo3dBuildTool = defineMcpTool({
    toolId: "image-to-3d",
    verb: "build",
    title: "Build a 3D model from primitives",
    description:
        "Build a 3D model file from a description of an object as simple solids — boxes, cushions, cylinders, cones, spheres, capsules, rings and lathed profiles, each with a size, centre, colour and name — bars given by their two ends, and rows of identical pieces — and return it as base64 GLB, OBJ (zipped with its material file), STL or PLY. Sizes are centimetres at real-world scale, Y up; the result is stood on the ground and centred whatever positions are given. Use the object's own front as +z, so left/right pairs mirror across x = 0. Use a `bar` for legs, armrests, rails and anything that leans; an end left just short of another part, or floating over a shorter upright, is joined to it. Use a `row` for three or more of one thing in a line, such as wheels. Cups, bowls and vases are one part with `hollow: true`. A ring level with a body and beside it becomes a handle: it is moved onto the body's surface and only its outer half is built. Every part is a closed solid and becomes its own named, coloured object in GLB and OBJ. This does not look at a picture: describe the object yourself, part by part. Parts come out in one flat colour each; moving them to fit a photo and painting the photo on them happens only on the ToolForge page. GLB is in metres as glTF requires; the other three are in millimetres.",
    kind: "offline",
    inputSchema: z.object({
        name: z.string().max(80).default("object").describe("What the object is"),
        parts: z
            .array(z.union([barSchema, rowSchema, solidSchema]))
            .min(1)
            .max(MAX_PARTS),
        format: modelFormatSchema.default(DEFAULT_SETTINGS.format),
        detail: meshDetailSchema
            .default(DEFAULT_SETTINGS.detail)
            .describe("How finely curves are divided: low, medium or high"),
        height: z
            .number()
            .int()
            .min(MIN_HEIGHT_MM)
            .max(MAX_HEIGHT_MM)
            .optional()
            .describe("Millimetres to the top. Omit to keep the size the parts describe"),
    }),
    run: ({ name, parts, format, detail, height }) => {
        const pieces = parts.reduce(
            (sum, part) => sum + (part.shape === "row" ? part.count : 1),
            0,
        );

        // The parser stops at the limit, which for a model's answer is a sound object with a
        // few rivets missing and for a caller's is one they did not ask for.
        if (pieces > MAX_PARTS) {
            return refuse(
                "too_many_parts",
                `The rows written out come to ${pieces} parts, and ${MAX_PARTS} is the most one model can have.`,
                { reason: "too_many_parts", parts: pieces, limit: MAX_PARTS },
            );
        }

        // Through the page's own parser, so the same bounds apply: absurd sizes
        // clamped, profiles cut at the first return to the axis, broken lathes
        // turned into cylinders.
        const parsed = parseObjectSpec(JSON.stringify({ name, height_cm: 0, parts }));

        if (!parsed.ok) {
            return refuseWithReason("Image to 3D Model", parsed.reason);
        }

        const built = buildObjectMesh(parsed.spec, detail);

        if (built === null) {
            return refuseWithReason("Image to 3D Model", "no_object");
        }

        const mesh = height === undefined ? built.mesh : scaleMesh(built.mesh, height);
        const bytes = buildModelBytes({
            mesh,
            format,
            name: parsed.spec.name,
            stem: "model",
            // Only ever reaches a ZIP entry's timestamp. Fixed so the same call
            // returns the same bytes.
            generatedAt: new Date(0),
        });

        if (bytes.length > MAX_MCP_MODEL_BYTES) {
            return refuse(
                "output_too_large",
                "The model file is larger than this endpoint will return as base64.",
                {
                    reason: "output_too_large",
                    bytes: bytes.length,
                    limit: MAX_MCP_MODEL_BYTES,
                    // The one setting that shrinks every format at once.
                    suggestion: detail === "low" ? "fewer parts" : "detail: low",
                },
            );
        }

        const top = Math.round(meshHeight(mesh));

        return succeed(
            `Built ${parsed.spec.name} from ${built.stats.parts} parts: ${built.stats.triangles} triangles, ${top} mm tall, as ${format.toUpperCase()}.`,
            {
                filename: `model.${FORMAT_EXTENSIONS[format]}`,
                format,
                heightMm: top,
                parts: mesh.groups.map((group) => group.name),
                triangles: built.stats.triangles,
                vertices: built.stats.vertices,
                bytes: bytes.length,
                base64: bytesToBase64(bytes),
            },
        );
    },
});
