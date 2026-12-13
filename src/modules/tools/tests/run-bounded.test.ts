import { describe, expect, it } from "bun:test";

import { runBounded } from "../repository/run-bounded";

describe("runBounded", () => {
    it("returns what the work returns", () => {
        expect(runBounded(() => 42, 1_000)).toEqual({ ok: true, value: 42 });
    });

    it("stops a catastrophic backtracking match instead of hanging", () => {
        const started = Date.now();
        const result = runBounded(() => /(a+)+$/.test(`${"a".repeat(40)}b`), 100);

        expect(result).toEqual({ ok: false });
        expect(Date.now() - started).toBeLessThan(5_000);
    });

    it("passes an error thrown by the work through", () => {
        expect(() =>
            runBounded(() => {
                throw new RangeError("boom");
            }, 1_000),
        ).toThrow(RangeError);
    });
});
