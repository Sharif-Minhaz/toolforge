export type PdfEngine = typeof import("pdfmake");

/**
 * The pdfmake instance inside whatever a bundler made of `import("pdfmake")`.
 *
 * The package is CommonJS, so the wrapper differs by who loaded it: the instance
 * itself, under `default`, or under `default` twice. It is picked by what this
 * file needs of it: the file system **and** the methods, since a namespace can
 * copy the first without carrying the second. Assuming a shape is what broke
 * every server conversion in Document to PDF, with `undefined.writeFileSync` as
 * the only clue.
 */
export function engineFrom(loaded: unknown): PdfEngine {
    let candidate = loaded;

    for (let depth = 0; depth < 3; depth += 1) {
        if (typeof candidate !== "object" || candidate === null) {
            break;
        }

        if (isEngine(candidate)) {
            return candidate as PdfEngine;
        }

        candidate = "default" in candidate ? candidate.default : undefined;
    }

    throw new Error("The PDF engine did not load as an engine");
}

function isEngine(candidate: object): boolean {
    return (
        "virtualfs" in candidate &&
        candidate.virtualfs !== undefined &&
        "createPdf" in candidate &&
        typeof candidate.createPdf === "function"
    );
}

/**
 * Takes away the engine's network and disk.
 *
 * Nothing on this site builds a document that names a URL: a picture is embedded
 * as a `data:` URI by the time it reaches a definition, and the converter's
 * `read-html.ts` refuses a remote `src` rather than passing it through. Saying so
 * to the engine closes the gap between that intent and what the engine would
 * otherwise be willing to do with a definition — which matters most on the
 * server, where an outbound fetch would be ours to make.
 */
export function sealEngine(pdfMake: PdfEngine): PdfEngine {
    pdfMake.setUrlAccessPolicy(() => false);

    // Defined on the server subclass only; the browser build has no local file
    // system to reach and no such method. Guarded rather than assumed, because
    // the published type declares both unconditionally.
    if (typeof pdfMake.setLocalAccessPolicy === "function") {
        pdfMake.setLocalAccessPolicy(() => false);
    }

    return pdfMake;
}
