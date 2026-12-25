import { describe, expect, test } from "bun:test";

import { everySecond } from "@/modules/image-to-3d/domain/height-grid";
import { inModelAxes, surfaceNet } from "@/modules/image-to-3d/domain/surface-net";

import { signedVolume, unmatchedEdges } from "./geometry";
import { ball, block, both, gridOf, meshOf, reachOf, type Inside } from "./solids";

const SIDE = 49;
const netOf = (inside: Inside, side = SIDE) => surfaceNet(gridOf(inside, side));

describe("the surface found in a grid", () => {
    test("of a ball is a closed ball, the right way out and the right size", () => {
        const mesh = meshOf(netOf(ball(0.5)));

        expect(unmatchedEdges(mesh)).toEqual([]);
        expect(signedVolume(mesh) / ((4 / 3) * Math.PI * 0.5 ** 3)).toBeCloseTo(1, 1);
        reachOf(mesh.positions).forEach((reach) => expect(Math.abs(reach - 1)).toBeLessThan(0.02));
    });

    test("is turned from the model's axes into the object's", () => {
        const net = netOf(block([1.2, 0.8, 0.3]));

        [1.2, 0.8, 0.3].forEach((wanted, axis) => {
            expect(Math.abs(reachOf(net.positions)[axis] - wanted)).toBeLessThan(0.05);
        });
        // And back again, to ask the model what colour it is there.
        [0.3, 1.2, 0.8].forEach((wanted, axis) => {
            expect(Math.abs(reachOf(inModelAxes(net.positions))[axis] - wanted)).toBeLessThan(0.05);
        });
    });

    test("closes where the object runs into the edge of the grid", () => {
        const mesh = meshOf(netOf(block([3, 0.4, 0.4])));

        expect(unmatchedEdges(mesh)).toEqual([]);
        expect(signedVolume(mesh)).toBeGreaterThan(0);
    });

    test("has no crumbs floating round it, and keeps a second piece of any size", () => {
        const crumb = netOf(both(ball(0.5), ball(0.04, [0.7, 0.7, 0])));
        const pair = netOf(both(ball(0.3, [-0.4, 0, 0]), ball(0.2, [0.4, 0, 0])));

        expect(reachOf(crumb.positions)[0]).toBeLessThan(1.05);
        expect(reachOf(pair.positions)[0]).toBeGreaterThan(1.25);
    });

    test("is nothing at all for an empty answer", () => {
        const net = netOf(() => -1);

        expect(net.quads).toHaveLength(0);
        expect(net.positions).toHaveLength(0);
    });
});

describe("a grid at half its fineness", () => {
    test("is the same object, from every second corner", () => {
        const half = everySecond(gridOf(ball(0.5), SIDE));

        expect(half.side).toBe(25);
        reachOf(surfaceNet(half).positions).forEach((reach) =>
            expect(Math.abs(reach - 1)).toBeLessThan(0.04),
        );
    });
});
