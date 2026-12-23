import { describe, expect, test } from "bun:test";
import { unzipSync } from "fflate";
import sharp from "sharp";
import type { BufferGeometry, Mesh as ThreeMesh } from "three";
import { MTLLoader } from "three/examples/jsm/loaders/MTLLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";

import { buildModelBytes } from "@/modules/image-to-3d/domain/export";
import { skinMould } from "@/modules/image-to-3d/domain/photo-skin";
import { mouldObject } from "@/modules/image-to-3d/domain/mould";
import { estimateBytes } from "@/modules/image-to-3d/domain/stats";
import { MODEL_FORMATS, type ModelFormat } from "@/modules/image-to-3d/types";

import { BLUE, paint, RED, WHITE } from "./pictures";
import { part, spec } from "./specs";

/**
 * A model wearing its photo, written out and read back.
 *
 * What goes wrong here is silent: a picture stored upside down for one format and
 * not the other still opens everywhere, with a face on its chin.
 */

const photo = paint(160, 160, (x, y) =>
    Math.hypot(x - 80, y - 80) < 60 ? (y < 80 ? RED : BLUE) : WHITE,
);
const mould = mouldObject({
    spec: spec([part({ shape: "sphere", size: [10, 10, 10] })], "ball"),
    photo,
    object: Uint8Array.from({ length: 160 * 160 }, (_, pixel) =>
        photo.data[pixel * 4 + 1] === 255 ? 0 : 1,
    ),
    detail: "low",
    relief: false,
});

if (mould === null) {
    throw new Error("the fixture moulded nothing");
}

const { mesh, picture } = skinMould(mould, photo, false);
const jpeg = new Uint8Array(
    await sharp(picture.data, {
        raw: { width: picture.width, height: picture.height, channels: 4 },
    })
        .removeAlpha()
        .jpeg({ quality: 90 })
        .toBuffer(),
);

function bytesFor(format: ModelFormat): Uint8Array {
    return buildModelBytes({
        mesh,
        format,
        name: "ball",
        stem: "ball",
        generatedAt: new Date("2026-12-24T00:00:00Z"),
        picture: jpeg,
    });
}

/** What colour a vertex takes from the picture, read from the top left as glTF does. */
async function sample(image: Uint8Array, u: number, v: number): Promise<number[]> {
    const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
    const x = Math.min(info.width - 1, Math.floor(u * info.width));
    const y = Math.min(info.height - 1, Math.floor(v * info.height));

    return [...data.subarray((y * info.width + x) * info.channels).subarray(0, 3)];
}

/** The front's highest and lowest points well inside the outline: red, then blue. */
function frontPoints(positions: ArrayLike<number>): [number, number] {
    const front = Array.from({ length: positions.length / 3 }, (_, vertex) => vertex).filter(
        (vertex) => positions[vertex * 3 + 2] > 0,
    );
    const heights = front.map((vertex) => positions[vertex * 3 + 1]);
    const span = Math.max(...heights);
    const nearest = (share: number) =>
        front.toSorted(
            (a, b) =>
                Math.abs(positions[a * 3 + 1] - span * share) -
                Math.abs(positions[b * 3 + 1] - span * share),
        )[0];

    return [nearest(0.75), nearest(0.25)];
}

describe("a GLB with its photo inside", () => {
    const bytes = bytesFor("glb");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const jsonLength = view.getUint32(12, true);
    const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
    const chunk = bytes.subarray(28 + jsonLength);
    const slice = (index: number) => {
        const { byteOffset, byteLength } = gltf.bufferViews[index];

        return chunk.slice(byteOffset, byteOffset + byteLength);
    };
    const floats = (accessor: number) =>
        new Float32Array(slice(gltf.accessors[accessor].bufferView).buffer);

    test("carries the JPEG whole, and a material that shows it untinted", () => {
        expect(gltf.images).toHaveLength(1);
        expect(gltf.images[0].mimeType).toBe("image/jpeg");
        expect(slice(gltf.images[0].bufferView)).toEqual(jpeg);

        const material = gltf.materials[0].pbrMetallicRoughness;

        expect(material.baseColorTexture.index).toBe(0);
        expect(material.baseColorFactor ?? [1, 1, 1, 1]).toEqual([1, 1, 1, 1]);
    });

    test("puts the top of the photo at the top of the model", async () => {
        const { POSITION, TEXCOORD_0 } = gltf.meshes[0].primitives[0].attributes;
        const [positions, uvs] = [floats(POSITION), floats(TEXCOORD_0)];
        const [upper, lower] = frontPoints(positions);
        const image = slice(gltf.images[0].bufferView);

        expect(uvs.length / 2).toBe(positions.length / 3);
        expect((await sample(image, uvs[upper * 2], uvs[upper * 2 + 1]))[0]).toBeGreaterThan(150);
        expect((await sample(image, uvs[lower * 2], uvs[lower * 2 + 1]))[2]).toBeGreaterThan(130);
    });

    test("is still aligned to four bytes with an image of any length in it", () => {
        expect(view.getUint32(8, true)).toBe(bytes.byteLength);
        expect(bytes.byteLength % 4).toBe(0);

        for (const { byteOffset } of gltf.bufferViews) {
            expect(byteOffset % 4).toBe(0);
        }
    });
});

describe("an OBJ with its photo beside it", () => {
    const files = unzipSync(bytesFor("obj"));
    const text = (name: string) => new TextDecoder().decode(files[name]);

    test("names a picture the archive holds", () => {
        const mtl = text("model.mtl");
        const named = /^map_Kd (.+)$/m.exec(mtl)?.[1] ?? "";

        expect(Object.keys(files)).toContain(named);
        expect(files[named]).toEqual(jpeg);
        expect(
            Object.values(new MTLLoader().parse(mtl, "").materialsInfo).every(
                (info) => info.map_kd === named,
            ),
        ).toBe(true);
    });

    test("puts the top of the photo at the top, measured from the bottom left", async () => {
        const [child] = new OBJLoader().parse(text("model.obj")).children as ThreeMesh[];
        const geometry = child.geometry as BufferGeometry;
        const uvs = geometry.getAttribute("uv").array;
        const [upper, lower] = frontPoints(geometry.getAttribute("position").array);
        const at = (vertex: number) => sample(jpeg, uvs[vertex * 2], 1 - uvs[vertex * 2 + 1]);

        expect((await at(upper))[0]).toBeGreaterThan(150);
        expect((await at(lower))[2]).toBeGreaterThan(130);
    });
});

describe("estimateBytes with a photo", () => {
    test("stays within a factor of two", () => {
        const stats = {
            vertices: mesh.positions.length / 3,
            triangles: mesh.indices.length / 3,
            parts: mesh.groups.length,
            picturePixels: picture.width * picture.height,
        };

        for (const format of MODEL_FORMATS) {
            const actual = bytesFor(format).byteLength;

            expect(estimateBytes(stats, format)).toBeGreaterThan(actual / 2);
            expect(estimateBytes(stats, format)).toBeLessThan(actual * 2);
        }
    });
});
