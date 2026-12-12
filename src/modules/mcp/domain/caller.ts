/**
 * Who is on the other end of an MCP call, once that has been established.
 *
 * One union for every surface that will ever call a registry tool, so the
 * access decision and the rate limiter are written once against it rather than
 * once per surface. One member per surface that can call a registry tool; adding a member here is what makes the compiler point at every `switch` that
 * has to learn about it.
 *
 * **`anonymous` means "nobody was verified", not "nobody sent anything".** A
 * caller who presents the shared operator token is still `anonymous` here: that
 * token is checked per tool, by `decideMcpAccess`, because it grants nothing
 * about *who* the caller is and so has no identity to meter.
 *
 * **`github` is a person signed in to the VS Code extension** with the editor's
 * own GitHub sign-in. `githubId` is GitHub's numeric account id, which is stable
 * when the login name changes; it is verified against GitHub on each new token
 * (see `github-token.ts`) and never taken from anything the caller says.
 *
 * **`telegram` and `discord` are people on the two chat bots**, identified by the
 * id the platform verified — Telegram's numeric user id, and Discord's snowflake
 * kept as a string because it does not fit a JavaScript number exactly. Neither
 * is a credential: the bots authenticate the *platform* (a webhook secret, an
 * Ed25519 signature) and then trust the id inside what it sent.
 *
 * **`account` is a person who signed in.** `userId` is the `sub` of a token the
 * authorization server issued to an OAuth client — an opaque identifier, never
 * an email address, so it is safe to log and to hash into a counter.
 */
export type CallerIdentity =
    | { readonly kind: "anonymous" }
    | { readonly kind: "account"; readonly userId: string }
    | { readonly kind: "github"; readonly githubId: number }
    | { readonly kind: "telegram"; readonly telegramId: number }
    | { readonly kind: "discord"; readonly discordId: string };

export const ANONYMOUS_CALLER: CallerIdentity = { kind: "anonymous" };

/**
 * What the per-caller counter is keyed on, or `null` when the caller has no
 * identity of their own and is metered by network address instead.
 *
 * Prefixed with the kind so two surfaces whose identifiers happen to collide —
 * a Telegram user id and a Discord one are both just numbers — can never share
 * a bucket.
 */
export function callerRateKey(caller: CallerIdentity): string | null {
    switch (caller.kind) {
        case "account":
            return `acct:${caller.userId}`;
        case "github":
            return `gh:${caller.githubId}`;
        case "telegram":
            return `tg:${caller.telegramId}`;
        case "discord":
            return `dc:${caller.discordId}`;
        case "anonymous":
            return null;
    }
}
