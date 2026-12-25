import { describe, expect, test } from "bun:test";

import { askForVolume, readAnswer } from "@/modules/image-to-3d/domain/sculpt-space";

const complete = (answer: unknown) => `event: complete\ndata: ${JSON.stringify([answer])}\n\n`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Script = {
    /** What the app says each time it is asked; the last is said from then on. */
    readonly tickets: readonly (() => Response)[];
    readonly stages?: readonly string[];
    readonly stream?: string;
    readonly cancelAfter?: number;
};

const TAKEN = () => json({ event_id: "abc123" });
const DOWN = () => {
    throw new TypeError("Failed to fetch");
};

/** An app that keeps to a script, and what was done with it. */
async function askApp({ tickets, stages = ["RUNNING"], stream = "", cancelAfter }: Script) {
    const log = { asked: 0, checked: 0, waited: 0, phases: [] as string[], bodies: [] as string[] };
    const take = <Item>(items: readonly Item[], index: number) =>
        items[Math.min(index, items.length - 1)];
    const answer = await askForVolume("cGljdHVyZQ==", {
        request: async (url, init) => {
            if (url.includes("/api/spaces/")) {
                return json({ stage: take(stages, log.checked++) });
            }

            if (init?.method === "POST") {
                log.bodies.push(String(init.body));

                return take(tickets, log.asked++)();
            }

            expect(url.endsWith("/sculpt/abc123")).toBe(true);

            return new Response(stream);
        },
        wait: async (milliseconds) => {
            log.waited += milliseconds;
        },
        isCancelled: () => cancelAfter !== undefined && log.asked >= cancelAfter,
        onPhase: (phase) => {
            log.phases.push(phase);
        },
    });

    return { answer, log };
}

describe("asking the sculptor", () => {
    test("sends the picture and brings back the volume", async () => {
        const { answer, log } = await askApp({
            tickets: [TAKEN],
            stream: `event: heartbeat\ndata: null\n\n${complete({ volume: "H4sI", seconds: 0.3 })}`,
        });

        expect(answer).toEqual({ ok: true, volume: "H4sI" });
        expect(log.bodies).toEqual(['{"data":["cGljdHVyZQ=="]}']);
        expect(log.waited).toBe(0);
    });

    test("waits for it to wake, and says that it is waiting", async () => {
        const { answer, log } = await askApp({
            tickets: [DOWN, DOWN, DOWN, DOWN, DOWN, TAKEN],
            stages: ["SLEEPING", "BUILDING", "APP_STARTING"],
            stream: complete({ volume: "H4sI" }),
        });

        expect(answer.ok).toBe(true);
        // More often than it would be asked if it were awake and only unreachable.
        expect(log.phases).toEqual(["wake", "wake", "wake", "wake", "wake", "shape"]);
    });

    test("gives up on one that is awake and cannot be reached", async () => {
        const { answer, log } = await askApp({ tickets: [DOWN] });

        expect(answer).toMatchObject({ ok: false, reason: "unreachable" });
        expect(log.asked).toBe(3);
        expect(log.phases).toEqual([]);
    });

    test("does not take a queue that is full for a broken connection", async () => {
        const { answer } = await askApp({ tickets: [() => json({}, 503)] });

        expect(answer).toMatchObject({ ok: false, reason: "busy" });
    });

    test("stops asking once the reader has cancelled", async () => {
        const { log } = await askApp({ tickets: [DOWN], stages: ["SLEEPING"], cancelAfter: 2 });

        expect(log.asked).toBe(2);
    });
});

describe("the sculptor's last word", () => {
    test.each([
        ["bad_picture", "bad_picture"],
        ["quota", "used_up"],
        ["no_gpu", "busy"],
        ["no_answer", "no_shape"],
    ])("a refusal of %s is %s", (refusal, reason) => {
        expect(readAnswer(complete({ refusal }))).toMatchObject({ ok: false, reason });
    });

    test("an error without a reason is something to try again", () => {
        expect(readAnswer("event: error\ndata: null\n\n")).toMatchObject({ reason: "busy" });
    });

    test("an answer that was cut short, or is something else, is no answer", () => {
        expect(readAnswer('event: complete\ndata: [{"volume": "H4')).toMatchObject({ ok: false });
        expect(readAnswer(complete({ mesh: "H4sI" }))).toMatchObject({ ok: false });
        expect(readAnswer("")).toMatchObject({ ok: false });
    });
});
