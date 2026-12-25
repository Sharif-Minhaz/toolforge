import { MAX_PARTS, MAX_PROFILE_POINTS, MAX_ROW_COUNT, MIN_ROW_COUNT } from "./constants";
import {
    BAR_SECTIONS,
    OBJECT_KINDS,
    PART_AXES,
    PART_SHAPES,
    PHOTO_VIEWS,
    ROW_SHAPES,
    type PartShape,
} from "../types";

/**
 * What the vision model is asked, and the shape it must answer in.
 *
 * Lives here rather than in the worker so it is versioned, reviewed and tested
 * with the parser that reads the answer — the two change together or the tool
 * breaks. The worker is a relay that pins the model and checks a key; it has
 * no idea what an object is.
 *
 * Not localised, and must not be: this is a request to a machine, not text a
 * reader sees. The model answers in English part names whatever the page's
 * language, and the page labels them as the model's words.
 */

/** The shapes with no axis to choose. Everything else is round about one. */
const BLOCK_SHAPES: readonly PartShape[] = ["box", "rounded_box", "cushion", "sphere"];

const color = { type: "string", pattern: "^#[0-9a-fA-F]{6}$" } as const;

const vector3 = { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 } as const;

/** Anything given by its two ends: legs, armrests, rails, lamp arms, backrests, spouts. */
const barSchema = {
    type: "object",
    additionalProperties: false,
    required: [
        "name",
        "shape",
        "section",
        "from",
        "to",
        "width",
        "thickness",
        "taper",
        "color",
        "mirror",
    ],
    properties: {
        name: { type: "string" },
        shape: { type: "string", enum: ["bar"] },
        section: { type: "string", enum: [...BAR_SECTIONS] },
        from: vector3,
        to: vector3,
        width: { type: "number" },
        thickness: { type: "number" },
        taper: { type: "number" },
        color,
        mirror: { type: "boolean" },
    },
} as const;

/**
 * A block with no axis of its own. Kept apart from the turned shapes because
 * every field a kind requires is written out for every part, and a chair's
 * twelve blocks each carrying an empty profile and an unused glaze is time the
 * reader waits for and neurons the site pays for.
 */
const blockSchema = {
    type: "object",
    additionalProperties: false,
    required: ["name", "shape", "size", "position", "taper", "color", "mirror"],
    properties: {
        name: { type: "string" },
        shape: { type: "string", enum: BLOCK_SHAPES },
        size: vector3,
        position: vector3,
        taper: { type: "number" },
        color,
        mirror: { type: "boolean" },
    },
} as const;

/** Anything round about an axis. */
const roundSchema = {
    type: "object",
    additionalProperties: false,
    required: [
        "name",
        "shape",
        "axis",
        "size",
        "position",
        "taper",
        "profile",
        "color",
        "hollow",
        "inner_color",
        "mirror",
    ],
    properties: {
        name: { type: "string" },
        shape: {
            type: "string",
            enum: PART_SHAPES.filter((shape) => !BLOCK_SHAPES.includes(shape)),
        },
        axis: { type: "string", enum: [...PART_AXES] },
        size: vector3,
        position: vector3,
        taper: { type: "number" },
        profile: {
            type: "array",
            maxItems: MAX_PROFILE_POINTS,
            items: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
        },
        color,
        hollow: { type: "boolean" },
        inner_color: color,
        mirror: { type: "boolean" },
    },
} as const;

/**
 * Several of one thing in a line, written once.
 *
 * With nowhere to say "five", the model answered a tank's ten road wheels with one
 * pair under the middle of the hull. Its own `layout` had said "in a row".
 */
const rowSchema = {
    type: "object",
    additionalProperties: false,
    required: ["name", "shape", "of", "axis", "size", "count", "first", "last", "color", "mirror"],
    properties: {
        name: { type: "string" },
        shape: { type: "string", enum: ["row"] },
        of: { type: "string", enum: [...ROW_SHAPES] },
        axis: { type: "string", enum: [...PART_AXES] },
        size: vector3,
        count: { type: "integer", minimum: MIN_ROW_COUNT, maximum: MAX_ROW_COUNT },
        first: vector3,
        last: vector3,
        color,
        mirror: { type: "boolean" },
    },
} as const;

/**
 * Sent as `response_format: { type: "json_schema" }` with `strict: true`.
 *
 * Verified live against `@cf/google/gemma-4-26b-a4b-it`: the constraint holds,
 * including the enums, the `anyOf` and `additionalProperties: false`, and every
 * property has to be listed in `required` for strict mode to accept the schema.
 * The bounds on counts are a request, not a guarantee — `parseObjectSpec`
 * enforces them again, because a schema the decoder honours today is not a
 * contract.
 *
 * Property order is the order the model writes them in, and it matters. `layout`
 * comes first because thinking is off: it is the only place the model can settle
 * which side is the front and how high each level is before it commits to a
 * number. Nothing reads it back. Within a part, the shape comes before the
 * measurements so they are chosen knowing what they measure.
 */
export const OBJECT_JSON_SCHEMA = {
    name: "object_model",
    strict: true,
    schema: {
        type: "object",
        additionalProperties: false,
        required: ["name", "layout", "view", "kind", "size_cm", "parts"],
        properties: {
            name: { type: "string" },
            layout: { type: "string" },
            view: { type: "string", enum: [...PHOTO_VIEWS] },
            kind: { type: "string", enum: [...OBJECT_KINDS] },
            size_cm: vector3,
            parts: {
                type: "array",
                minItems: 0,
                maxItems: MAX_PARTS,
                items: { anyOf: [barSchema, blockSchema, roundSchema, rowSchema] },
            },
        },
    },
} as const;

export const SYSTEM_PROMPT = `You are a 3D modeller. You rebuild the main object in a photo as a set of solid primitives, the way a toy or a game prop is blocked out: recognisable silhouette, correct proportions, correct colours.

Coordinates are centimetres at the object's real-world size. Y is up and the object stands on the ground at y = 0, centred on x = 0, z = 0.

The axes belong to the OBJECT, not to the camera. Most photos are taken from a corner, so the object looks turned and its straight edges run diagonally across the picture. Never copy that turn. Imagine walking round until you face the object's front squarely, and describe it from there:
- The front faces +z and the back faces -z. The front is the side it is used from or the way it faces: the open side you sit down from on a chair or sofa, so its backrest is at -z; the nose of a car, truck or animal, so its length runs along z and its nose has the largest z; the door or screen of an appliance.
- The left and right sides face -x and +x. Most objects are the same on both sides, so everything in the middle — a seat, a backrest, a cab, a box, a bumper — has x = 0 exactly.
- An object with no front, such as a mug, a jug, a teapot or a desk lamp, is turned so its handle, spout or arm sticks out along x.

Write "layout" first, in three or four short sentences: which side is the front and which way it points in the photo; the overall width along x, height along y and depth along z; the height of each level, such as seat, armrest and top; and every leg, post, armrest and support, with what each of its ends touches. Then make every part agree with it.

Write "view" next:
- "square": the photo shows one side of the object and no other, straight on, as a drawing of a car from the side or of a guitar from the front does.
- "corner": two or three of its sides can be seen at once, or its top as well as a side.

Write "kind" next:
- "built": put together from separate solid pieces, such as furniture, vehicles, tools, appliances, containers, boxes, buildings; or several different things standing together.
- "figure": anything with a face, such as a person, an animal, a doll, a statue.
- "natural": one grown or freely shaped body with no face, such as an organ, a fruit, a plant, food, a shell, a rock, a shoe, a bag.
For "figure" and "natural" the outline is taken from the photo itself, so give only its 1 to 6 largest masses, and get the overall width, height and depth right.

The photo is painted onto the finished model. Never make a part for anything that is only colour or a line on a surface: stickers, coloured tiles, printing, patterns, grain, seams, the gaps between boards, buttons. A puzzle cube is one box. A seat made of boards side by side is one block.

Write "size_cm" next: how far the whole object reaches along x, y and z, from "layout". Think of the real thing: a rifle or a guitar is long and only a few centimetres thick, and no photo of its side shows that. The parts together fill this box and never stick out of it.

There are four kinds of part.

1. A "bar" is any piece that runs from one place to another: a leg, a post, an armrest, a rail, a rung, a lamp's arm, a spout, a strut. Anything that leans is a bar too, a backrest and a back cushion included, because the other kinds cannot lean.
- "from" and "to" are the [x, y, z] of the middle of its two ends. A piece that runs front to back has the same x at both ends and a different z; a piece that runs left to right has the same z and a different x; a piece that leans has ends that differ in two. A backrest or back cushion that leans back has its top end further toward -z than its bottom end. The spout of a teapot, a kettle or a watering can starts inside the body at half its height and ends further out along x and level with the rim.
- "width" is how wide it is across, measured level with the ground; "thickness" is how thick it is the other way. Both are the small measurements across the piece, never its length. For a backrest or a back cushion, width is its extent along x and thickness is its depth.
- "section" is "eased" for wood with rounded edges, which is most furniture, "square" for a sharp-edged beam or board, "round" for a tube or a rod, "soft" for a cushion.
- "taper" is the width at "to" as a fraction of the width at "from", from 0 to 1; 1 is straight.
- Bars that meet share the same point, and no end hangs in the air. A leg starts at y = 0 and is one bar for its whole height: follow it up in the photo, past the seat if it goes on. An armrest is level from front to back. A backrest with an arched or curved frame round it is one bar, frame included, as wide and as tall as the whole of it: its curved edge is cut from the photo. The front legs of most armchairs run on up to hold the front ends of the armrests, and the back legs run on up to be the sides of the backrest.

2. A block fills a box that is square to the axes, for things with flat sides and corners. A seat, a table top or a base that is round seen from above is a cylinder, not a block. "size" is its extent along x, y and z; "position" is the centre of that box; "taper" is the top width as a fraction of the bottom one, 1 for straight sides.
- box, rounded_box: box has sharp edges and corners — a puzzle cube, a crate, a carton, a book, a brick, a table top, a cabinet. rounded_box has softened ones — only for seat cushions, phone bodies, appliance housings and whatever else is plainly rounded in the photo.
- cushion: a stuffed pillow, fat in the middle and thin at its edges. A firm seat pad is a rounded_box.
- sphere: an ellipsoid filling the box. Heads, bulbs, knobs, fruit.

3. A round part also fills a box, with "size" and "position" as above, and is round about its "axis": "y" for anything upright, "x" for the wheels of a vehicle and anything else whose axle runs left to right, "z" for anything that points front or back and for the handle of a cup or a pot. "taper" is the top width as a fraction of the bottom one, for a cylinder that narrows; otherwise 1. "profile" is [] for every shape except lathe.
- cylinder: round cross-section along its axis. Wheels, discs, cans, round seats, lamp shades. A spout, a leg or an arm is a bar with a round section instead.
- cone: a cylinder that narrows to a point at the + end of its axis.
- capsule: a cylinder with rounded ends along its axis. Limbs, fingers, handles of tools.
- torus: a ring around its axis. The two cross extents are the ring's outer width and height; the axis extent is the tube's thickness. Use it for every curved handle — mugs, cups, teapots, jugs, pots, baskets. A handle that sticks out along x is a torus with axis "z", placed level with where it joins the body: it is attached to the body's surface automatically and only its outer half is built, so give the full ring — twice as wide as the handle sticks out — and a thin tube, about 1 cm for a mug: e.g. size [6, 7, 1].
- lathe: a turned shape around its axis. "profile" lists 3 to ${MAX_PROFILE_POINTS} [radius, height] points tracing the outline of ONE side only, from the bottom of the part to its top, heights always increasing. End at radius 0 only if the top is closed; a hollow part's profile ends at its rim. Never trace back down the other side. Units do not matter — the profile is stretched to fill the box. Use lathe for anything that could come off a potter's wheel or a lathe: bottles, vases, bowls, cups, lamp bases, chess pieces, columns, a fire hydrant's body.

4. A "row" is three or more identical pieces in a straight line at equal distances: the road wheels along one side of a tank, the wheels of a train, the legs along a bench. It is one part however many there are. "of" is the shape of one piece, "axis" and "size" are its axis and its own size as above, "count" is how many you can count in the line, and "first" and "last" are the centres of the two at its ends. The front wheel and the back wheel of a car are two parts, not a row.

"hollow": true makes a cylinder or lathe an open container — a thin wall and a floor around an empty inside, open at the top. Use it for every cup, mug, glass, bowl, vase, pot, jar, bucket or planter whose opening is at the top. The inside is built for you: never add separate parts for the interior, the liquid, the opening or the rim, and never cover the top. "inner_color" is the colour of the inside, which is often a different glaze — a blue mug that is white inside has inner_color "#f2efe6". For anything not hollow, inner_color is the same as color.

"mirror": true adds a copy mirrored across x = 0. Everything that comes in an identical left and right pair — legs, armrests, posts, arms, ears, eyes, wheels, matching side nozzles — is ONE part with "mirror": true, never two: write the one on the +x side, with an x greater than 0, and leave the other out. Its x is where that side really is: the wheels of a truck 10 wide are at x = 5, not 0. A front pair and a back pair are two parts, and a row down each side is one row with "mirror": true. Anything that exists once, or lies across the centre line, has "mirror": false: a teapot's handle and its spout are not a pair.

Rules:
- Parts must touch or overlap so the model is one connected piece.
- 1 to 30 parts. Large shapes first, then smaller details. Leave out anything smaller than about a twentieth of the object, but never leave out a leg, a post or a support, even one that is partly hidden in the photo.
- Colours are the part's main colour in the photo, as #rrggbb.
- Name each part in two or three plain English words.
- Model only the main object. Ignore the background, the floor, shadows, people holding it, and text on it.
- Numbers have at most one decimal place.
- If there is no single object to model — a landscape, a screenshot, a document, an empty picture — answer with "parts": [].`;

export const USER_PROMPT = "Rebuild the main object in this photo as primitives.";
