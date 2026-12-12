import type { HostMessage, WebviewMessage } from "./core/messages";
import { decodeBase64 } from "./core/output";

/**
 * Picture work for the Explorer menu, done by a page because only a page has a
 * canvas that decodes every format a browser does and re-encodes it.
 *
 * One request at a time, so a batch of large pictures holds one in memory rather
 * than all of them. The page answers each with a result or a named refusal, and
 * a page that is closed mid-batch answers every picture still waiting with
 * `cancelled`, so no caller waits on a tab that is gone.
 */

export type JobWork = Extract<HostMessage, { type: "job" }>["work"];

export type JobOutcome =
    | {
          readonly ok: true;
          readonly bytes: Uint8Array;
          readonly mime: string;
          readonly width: number;
          readonly height: number;
      }
    | { readonly ok: false; readonly reason: string };

export type JobInput = {
    readonly name: string;
    readonly mime: string;
    readonly base64: string;
    readonly work: JobWork;
    readonly index: number;
    readonly count: number;
};

type JobReply = Extract<WebviewMessage, { type: "jobReady" | "jobDone" | "jobFailed" }>;

export class PictureJobs {
    private nextId = 0;
    private readonly waiting = new Map<number, (outcome: JobOutcome) => void>();
    private isReady = false;
    private readonly onReady: (() => void)[] = [];
    private cancelled = false;

    constructor(private readonly send: (message: HostMessage) => void) {}

    /** The page's replies. Anything else is not for this class. */
    receive(message: WebviewMessage): void {
        if (message.type === "jobReady") {
            this.isReady = true;

            for (const resume of this.onReady.splice(0)) {
                resume();
            }

            return;
        }

        if (message.type === "jobDone" || message.type === "jobFailed") {
            this.settle(message);
        }
    }

    private settle(message: Extract<JobReply, { type: "jobDone" | "jobFailed" }>): void {
        const resolve = this.waiting.get(message.id);

        if (resolve === undefined) {
            return;
        }

        this.waiting.delete(message.id);
        resolve(
            message.type === "jobDone"
                ? {
                      ok: true,
                      bytes: decodeBase64(message.base64),
                      mime: message.mime,
                      width: message.width,
                      height: message.height,
                  }
                : { ok: false, reason: message.reason },
        );
    }

    run(input: JobInput): Promise<JobOutcome> {
        if (this.cancelled) {
            return Promise.resolve({ ok: false, reason: "cancelled" });
        }

        const id = this.nextId;

        this.nextId += 1;

        return new Promise((resolve) => {
            this.waiting.set(id, resolve);

            const post = (): void =>
                this.send({
                    type: "job",
                    id,
                    name: input.name,
                    mime: input.mime,
                    base64: input.base64,
                    index: input.index,
                    count: input.count,
                    work: input.work,
                });

            if (this.isReady) {
                post();
            } else {
                this.onReady.push(post);
            }
        });
    }

    /** The page is gone: every picture still waiting is answered, none is left hanging. */
    cancel(): void {
        this.cancelled = true;

        for (const [id, resolve] of this.waiting) {
            this.waiting.delete(id);
            resolve({ ok: false, reason: "cancelled" });
        }
    }
}
