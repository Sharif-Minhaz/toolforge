import type { HostMessage, WebviewMessage } from "../src/core/messages";

/** The one place the webview touches `acquireVsCodeApi`, so components stay plain. */

type VsCodeApi = { postMessage(message: WebviewMessage): void };

declare function acquireVsCodeApi(): VsCodeApi;

const api = acquireVsCodeApi();

export function send(message: WebviewMessage): void {
    api.postMessage(message);
}

type Handler = (message: HostMessage) => void;

const handlers = new Set<Handler>();

export function subscribe(handler: Handler): () => void {
    handlers.add(handler);

    return () => {
        handlers.delete(handler);
    };
}

export function dispatch(message: HostMessage): void {
    for (const handler of handlers) {
        handler(message);
    }
}
