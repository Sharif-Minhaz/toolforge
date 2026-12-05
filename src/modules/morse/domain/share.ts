import type { MorseDirection, MorsePlaybackSettings } from "../types";
import {
    DEFAULT_MORSE_DIRECTION,
    DEFAULT_MORSE_PLAYBACK,
    MAX_SHARED_TEXT_LENGTH,
} from "./constants";

export type MorseShareRequest = {
    /** Root-relative path of the tool page, `/tools/morse`. */
    readonly path: string;
    readonly text: string;
    readonly direction: MorseDirection;
    readonly playback: MorsePlaybackSettings;
};

export type MorseShareResult =
    | { readonly ok: true; readonly url: string }
    | { readonly ok: false; readonly reason: "empty" | "too_long" };

/**
 * The link that reopens the page with this message, this way round, at this
 * speed and pitch. Only what differs from the defaults is written, so the
 * common link stays short. Volume is the recipient's own business and is left
 * out.
 *
 * A message longer than the page accepts from a link is refused rather than
 * cut: a friend sent half a message is sent a different one.
 */
export function buildMorseShareUrl(request: MorseShareRequest): MorseShareResult {
    if (request.text.trim().length === 0) {
        return { ok: false, reason: "empty" };
    }

    if (request.text.length > MAX_SHARED_TEXT_LENGTH) {
        return { ok: false, reason: "too_long" };
    }

    const params = new URLSearchParams();
    params.set("text", request.text);

    if (request.direction !== DEFAULT_MORSE_DIRECTION) {
        params.set("to", request.direction === "to-morse" ? "morse" : "text");
    }

    const { wpm, effectiveWpm, frequency } = request.playback;

    if (wpm !== DEFAULT_MORSE_PLAYBACK.wpm) {
        params.set("wpm", String(wpm));
    }

    if (effectiveWpm !== wpm) {
        params.set("fwpm", String(effectiveWpm));
    }

    if (frequency !== DEFAULT_MORSE_PLAYBACK.frequency) {
        params.set("hz", String(frequency));
    }

    return { ok: true, url: `${request.path}?${params.toString()}` };
}
