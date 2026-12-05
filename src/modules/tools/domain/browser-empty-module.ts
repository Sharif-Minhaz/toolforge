/**
 * What `fs` and `path` resolve to in the browser bundle.
 *
 * Some WebAssembly glue — QPDF's, for one — is one file that runs in a page, a
 * worker and Node, and chooses at run time which of them it is in. Its Node
 * branch `require`s `fs` and `path`. That branch never runs in a page, but a
 * bundler resolves every `require` it can see before anything runs, and `fs` is
 * not something a browser build can provide. Mapped to this empty module (see
 * `turbopack.resolveAlias` in `next.config.ts`) the import resolves and the dead
 * branch stays dead.
 */
const empty = {};

export default empty;
