import type { Reply, ReplyFile } from "./render";

/**
 * How a reply is routed to fit the platform it is going to.
 *
 * **Text is never truncated.** A formatted document cut at 4,096 characters is
 * a different document, and one that parses is worse than one that fails. Over
 * the limit, the whole body goes out as a file and the message says so.
 */

export const TELEGRAM_TEXT_LIMIT = 4096;
export const DISCORD_TEXT_LIMIT = 2000;

/** A Telegram `copy_text` button carries at most this many characters. */
export const TELEGRAM_COPY_LIMIT = 256;

export type Delivery = {
    /** What to say in the message, or `null` when the files are the whole answer. */
    readonly text: string | null;
    /** Files to attach, in order. */
    readonly files: readonly ReplyFile[];
    /** True when the body did not fit and was moved into a file. */
    readonly overflowed: boolean;
};

/**
 * `formatted` is the message exactly as it would be sent, markup included, so
 * the limit is applied to what the platform will count.
 */
export function chooseDelivery(
    reply: Reply,
    formatted: string,
    limit: number,
    caption: string,
): Delivery {
    if (formatted.length <= limit) {
        return {
            text: formatted.length === 0 ? null : formatted,
            files: reply.files,
            overflowed: false,
        };
    }

    const extension = reply.isJson ? "json" : "txt";
    const file: ReplyFile = {
        filename: `result.${extension}`,
        mime: reply.isJson ? "application/json" : "text/plain",
        bytes: new TextEncoder().encode(reply.body),
        kind: "document",
    };

    return { text: caption, files: [...reply.files, file], overflowed: true };
}

/** `"3.2 KB"`: the size line under an attached result. */
export function describeSize(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
