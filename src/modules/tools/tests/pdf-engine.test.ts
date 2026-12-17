import { describe, expect, test } from "bun:test";

import { engineFrom } from "../domain/pdf-engine";

describe("finding the engine inside a module wrapper", () => {
    class Instance {
        virtualfs = {};
        // On the prototype, as pdfmake's are.
        createPdf() {}
    }

    const instance = new Instance();

    test("takes it bare, under default, or under default twice", () => {
        for (const wrapped of [
            instance,
            { default: instance },
            { default: { default: instance } },
        ]) {
            expect(engineFrom(wrapped) as unknown).toBe(instance);
        }
    });

    test("skips a wrapper that copied the file system but not the methods", () => {
        const namespace = { virtualfs: instance.virtualfs, default: instance };

        expect(engineFrom(namespace) as unknown).toBe(instance);
    });

    test("skips a wrapper that names the file system but has none", () => {
        expect(engineFrom({ virtualfs: undefined, default: instance }) as unknown).toBe(instance);
    });

    test("says what is wrong when there is no engine at all", () => {
        expect(() => engineFrom({ default: {} })).toThrow("did not load");
        expect(() => engineFrom(undefined)).toThrow("did not load");
    });
});
