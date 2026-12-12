import { describe, expect, test } from "bun:test";

import { missingRequired, optionalControls, parseAnswer } from "../src/core/arguments";
import { operationNameFromCommand, runCommandId } from "../src/core/commands";
import { buildControls, primaryTextKey } from "../src/core/controls";
import { FILE_OUTPUTS, planOutput, TEXT_OUTPUTS } from "../src/core/output";
import {
    EXTENSION_OPERATIONS,
    LOCAL_OPERATIONS,
    NETWORK_OPERATIONS,
    SURFACE_CLASSIFICATION,
} from "../src/core/registry";
import { resolveSample, SAMPLE_INPUTS } from "../src/core/samples";

const runByName = async (name: string, args: unknown) => {
    const operation = LOCAL_OPERATIONS.find((candidate) => candidate.name === name);

    if (operation === undefined) {
        throw new Error(`no operation ${name}`);
    }

    return operation.run(args);
};

describe("the registry as the extension reads it", () => {
    test("every catalogue tool is classified (rule 20a)", () => {
        expect(SURFACE_CLASSIFICATION.problems).toEqual([]);
    });

    test("offers every local operation and every network operation, and not the catalogue", () => {
        expect(LOCAL_OPERATIONS.length + NETWORK_OPERATIONS.length).toBe(
            EXTENSION_OPERATIONS.length,
        );
        expect(EXTENSION_OPERATIONS.some((operation) => operation.toolId === "catalog")).toBe(
            false,
        );
        expect(LOCAL_OPERATIONS.length).toBeGreaterThan(40);
        expect(NETWORK_OPERATIONS).toHaveLength(5);
    });

    test("command ids are unique and round-trip to the operation name", () => {
        const ids = LOCAL_OPERATIONS.map((operation) => runCommandId(operation));

        expect(new Set(ids).size).toBe(ids.length);

        for (const operation of LOCAL_OPERATIONS) {
            expect(operationNameFromCommand(runCommandId(operation))).toBe(operation.name);
        }
    });
});

describe("controls", () => {
    test("every local operation's schema maps to controls, and none is empty by accident", () => {
        for (const operation of LOCAL_OPERATIONS) {
            const controls = buildControls(operation.schema);

            expect(controls.length, operation.name).toBeGreaterThan(0);
        }
    });

    test("the primary field is a required text field where there is one", () => {
        const controls = buildControls(
            LOCAL_OPERATIONS.find((operation) => operation.name === "toolforge_diff_compare")!
                .schema,
        );

        expect(primaryTextKey(controls)).toBe("left");
    });

    test("a tool with no text input has no primary field", () => {
        const controls = buildControls(
            LOCAL_OPERATIONS.find((operation) => operation.name === "toolforge_uuid_generate")!
                .schema,
        );

        expect(primaryTextKey(controls)).toBeNull();
        expect(missingRequired(controls, {})).toEqual([]);
    });

    test("optional JSON documents are not offered in the palette", () => {
        for (const operation of LOCAL_OPERATIONS) {
            for (const control of optionalControls(buildControls(operation.schema))) {
                expect(control.kind).not.toBe("json");
            }
        }
    });
});

describe("parseAnswer", () => {
    const number = buildControls(
        LOCAL_OPERATIONS.find((operation) => operation.name === "toolforge_age_calculator_convert")!
            .schema,
    ).find((control) => control.key === "year")!;

    test("reads a whole number and refuses a fraction or a word", () => {
        expect(parseAnswer(number, "2024")).toEqual({ ok: true, value: 2024 });
        expect(parseAnswer(number, "20.5").ok).toBe(false);
        expect(parseAnswer(number, "abc").ok).toBe(false);
        expect(parseAnswer(number, "").ok).toBe(false);
    });
});

describe("every local operation runs from a sample", () => {
    test("each one has a sample (this is what fails when a tool is added without one)", () => {
        const missing = LOCAL_OPERATIONS.filter(
            (operation) => SAMPLE_INPUTS[operation.name] === undefined,
        );

        expect(missing.map((operation) => operation.name)).toEqual([]);
    });

    test("no sample belongs to an operation that no longer exists", () => {
        const known = new Set(LOCAL_OPERATIONS.map((operation) => operation.name));

        expect(Object.keys(SAMPLE_INPUTS).filter((name) => !known.has(name))).toEqual([]);
    });

    test("each one answers, and the answer can be delivered", async () => {
        const refused: string[] = [];

        for (const operation of LOCAL_OPERATIONS) {
            const sample = await resolveSample(operation.name, runByName);
            const outcome = await operation.run(sample);
            const plan = planOutput(operation.name, outcome);

            if (plan.kind === "refusal") {
                refused.push(`${operation.name}: ${plan.reason}`);
                continue;
            }

            if (plan.kind === "text") {
                expect(plan.text.length, operation.name).toBeGreaterThan(0);
            }

            if (plan.kind === "file") {
                expect(plan.bytes.byteLength, operation.name).toBeGreaterThan(0);
                expect(plan.filename.length, operation.name).toBeGreaterThan(0);
            }
        }

        expect(refused).toEqual([]);
    });

    test("every named output field really exists in the answer, so a rename cannot fall back silently", async () => {
        for (const [name, spec] of Object.entries({ ...TEXT_OUTPUTS, ...FILE_OUTPUTS })) {
            const operation = LOCAL_OPERATIONS.find((candidate) => candidate.name === name);

            expect(
                operation,
                `${name} is in an output table but is not a local operation`,
            ).toBeDefined();

            const outcome = await operation!.run(await resolveSample(name, runByName));

            expect(outcome.ok, name).toBe(true);

            if (outcome.ok) {
                const data = outcome.data as Record<string, unknown>;
                const fields = "fields" in spec ? spec.fields : [spec.field];

                for (const field of fields) {
                    expect(data[field], `${name}.${field}`).toBeDefined();
                }
            }
        }
    });

    test("a refusal keeps the domain's own name", async () => {
        const operation = LOCAL_OPERATIONS.find(
            (candidate) => candidate.name === "toolforge_hash_compare",
        )!;
        const plan = planOutput(operation.name, await operation.run({ left: "abc", right: "abd" }));

        expect(plan.kind).toBe("refusal");

        if (plan.kind === "refusal") {
            expect(plan.reason).toBe("unrecognized_hash");
        }
    });
});

describe("local tools make no network request (the offline promise)", () => {
    // Two halves. `bundle.test.ts` proves no local tool can even import the node
    // HTTP, socket or DNS modules, so `fetch` is the only door left, and this
    // closes it: every sample runs with it throwing.
    test("every sample runs with fetch throwing", async () => {
        const realFetch = globalThis.fetch;

        try {
            globalThis.fetch = (() => {
                throw new Error("network access attempted");
            }) as unknown as typeof fetch;

            for (const operation of LOCAL_OPERATIONS) {
                const outcome = await operation.run(await resolveSample(operation.name, runByName));

                // `internal_error` is how a throwing handler surfaces, so it is the
                // signature of a tool that reached for the network.
                expect(outcome.ok ? "ok" : outcome.reason, operation.name).not.toBe(
                    "internal_error",
                );
            }
        } finally {
            globalThis.fetch = realFetch;
        }
    });
});
