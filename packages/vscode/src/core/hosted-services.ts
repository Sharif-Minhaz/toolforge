/**
 * The hosted fixtures the editor can reach. A literal here rather than an import from the
 * site's domain, because the page's protocol imports this and must not carry the site's
 * document reader; a test holds it equal to the server's own list.
 */
export const HOSTED_SERVICES = ["json-server", "graphql-server", "mock-server"] as const;

export type HostedService = (typeof HOSTED_SERVICES)[number];
