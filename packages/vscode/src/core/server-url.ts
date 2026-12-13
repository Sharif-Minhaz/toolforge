/**
 * The ToolForge server the extension talks to.
 *
 * Every request to it carries the reader's GitHub token, and the hosted-server secrets and
 * short-link edit tokens kept in `SecretStorage`. So the address is never taken on trust: the
 * setting is application-scoped (a repository's `.vscode/settings.json` cannot change it), and
 * whatever the setting holds must be HTTPS, or plain HTTP to this machine for development.
 * Anything else falls back to the real server rather than sending those credentials elsewhere.
 */
export const DEFAULT_SERVER_URL = "https://toolforge.minhaz.bond";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function checkedServerUrl(raw: string | undefined): string {
    if (raw === undefined) {
        return DEFAULT_SERVER_URL;
    }

    let url: URL;

    try {
        url = new URL(raw);
    } catch {
        return DEFAULT_SERVER_URL;
    }

    const allowed =
        url.username === "" &&
        url.password === "" &&
        (url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname)));

    return allowed ? raw : DEFAULT_SERVER_URL;
}
