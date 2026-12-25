import {
    sculptAnswerSchema,
    sculptTicketSchema,
    spaceStatusSchema,
} from "../validation/sculpt-answer";

/**
 * Asking the sculptor, an app of ours on Hugging Face's free graphics cards.
 *
 * The reader's browser asks it and not this site's server. The free runs are counted against
 * whoever asks, so from here every reader has their own few a day, and from the server they
 * would all share one small allowance. Its source is in `spaces/image-to-3d/`.
 */
const SPACE = "Minhaz93041/image-to-3d-volume";
const APP = "https://minhaz93041-image-to-3d-volume.hf.space/gradio_api/call/sculpt";
const STATUS = `https://huggingface.co/api/spaces/${SPACE}/runtime`;

/** After two days without a visitor it goes to sleep, and being asked wakes it. */
const WAKING_STAGES = new Set([
    "SLEEPING",
    "BUILDING",
    "APP_STARTING",
    "RUNNING_BUILDING",
    "RUNNING_APP_STARTING",
]);
const WAKE_ATTEMPTS = 60;
const WAKE_DELAY_MS = 5_000;

/** Times it is asked while it says that it is running. */
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1_500;

export const SCULPT_REFUSALS = [
    "unreachable",
    "used_up",
    "busy",
    "bad_picture",
    "no_shape",
] as const;

export type SculptRefusal = (typeof SCULPT_REFUSALS)[number];

export type VolumeAnswer =
    | { readonly ok: true; readonly volume: string }
    | { readonly ok: false; readonly reason: SculptRefusal; readonly detail: string };

/** What a browser does for this, so that a test needs none. */
export type SpaceTools = {
    /** Rejects once the reader has cancelled, which is passed on. */
    readonly request: (url: string, init?: RequestInit) => Promise<Response>;
    readonly wait: (milliseconds: number) => Promise<void>;
    readonly isCancelled: () => boolean;
    /** Waiting for it to wake, or for its answer. */
    readonly onPhase: (phase: "wake" | "shape") => void;
};

const REFUSALS = {
    bad_picture: "bad_picture",
    quota: "used_up",
    no_gpu: "busy",
    no_answer: "no_shape",
} as const satisfies Record<string, SculptRefusal>;

const refused = (reason: SculptRefusal, detail: string): VolumeAnswer => ({
    ok: false,
    reason,
    detail,
});

/** `picture` is a PNG in base64, as the app's README describes it. */
export async function askForVolume(picture: string, tools: SpaceTools): Promise<VolumeAnswer> {
    const ticket = await takeTicket(picture, tools);

    if (typeof ticket !== "string") {
        return ticket;
    }

    try {
        tools.onPhase("shape");

        const response = await tools.request(`${APP}/${ticket}`);

        return response.ok
            ? readAnswer(await response.text())
            : refused("unreachable", `answer: ${response.status}`);
    } catch (caught) {
        return refused("unreachable", `answer: ${String(caught)}`);
    }
}

/** Asks until the app takes the picture, waiting for it to wake when it was asleep. */
async function takeTicket(picture: string, tools: SpaceTools): Promise<string | VolumeAnswer> {
    let [refusal, awake] = [refused("unreachable", ""), 0];

    for (let attempt = 0; attempt < WAKE_ATTEMPTS && awake < MAX_ATTEMPTS; attempt += 1) {
        try {
            const response = await tools.request(APP, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ data: [picture] }),
            });

            if (response.ok) {
                return sculptTicketSchema.parse(await response.json()).event_id;
            }

            // What it says when too many are waiting already.
            refusal = refused(
                response.status === 503 ? "busy" : "unreachable",
                `ticket: ${response.status}`,
            );
        } catch (caught) {
            refusal = refused("unreachable", `ticket: ${String(caught)}`);
        }

        if (tools.isCancelled()) {
            return refusal;
        }

        if (await isWaking(tools)) {
            tools.onPhase("wake");
            await tools.wait(WAKE_DELAY_MS);
        } else {
            awake += 1;
            await tools.wait(RETRY_DELAY_MS * awake);
        }

        if (tools.isCancelled()) {
            return refusal;
        }
    }

    return refusal;
}

async function isWaking({ request }: SpaceTools): Promise<boolean> {
    try {
        const response = await request(STATUS);

        return WAKING_STAGES.has(spaceStatusSchema.parse(await response.json()).stage);
    } catch {
        return false;
    }
}

/** The last event of a stream of them; the ones before it only say that it is still working. */
export function readAnswer(stream: string): VolumeAnswer {
    const last =
        stream
            .trimEnd()
            .split(/\r?\n\r?\n/)
            .at(-1) ?? "";
    const field = (name: string) =>
        last
            .split(/\r?\n/)
            .find((line) => line.startsWith(`${name}: `))
            ?.slice(name.length + 2) ?? "";

    if (field("event") !== "complete") {
        return refused("busy", `event: ${last.slice(0, 200)}`);
    }

    let data: unknown;

    try {
        data = JSON.parse(field("data"));
    } catch {
        return refused("unreachable", "the answer was cut short");
    }

    const answer = sculptAnswerSchema.safeParse(data);

    if (!answer.success) {
        return refused("unreachable", "the answer was in no known form");
    }

    const [found] = answer.data;

    return "volume" in found
        ? { ok: true, volume: found.volume }
        : refused(REFUSALS[found.refusal], found.refusal);
}
