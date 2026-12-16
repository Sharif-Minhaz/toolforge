# The chat bots

`src/modules/bots/` · `/api/bots/telegram` · `/api/bots/discord` · `/api/bots/sweep`

The Telegram and Discord bots are two more callers of the MCP registry, like the
endpoint and the VS Code extension. Their caller is a platform, not a person and
not our UI, so each is a Route Handler (rule 22). What the platforms changed
about the design is below.

---

## What it is, in this repository's terms

**No bot contains tool logic.** `MCP_TOOLS` is the only list of tools, and
`domain/catalogue.ts` builds every command from it. A tool added to the registry
reaches both chats with nothing edited here (rule 20a); a tool _without_ an MCP
adapter reaches them as a link, from the same classification the extension uses
(`mcp/domain/surfaces.ts`).

```
src/modules/bots/
  domain/        framework-free: classes, commands, parsing, rendering, limits,
                 both platforms' handlers written against ports
  repository/    the Bot API and Discord clients, the webhooks, the limiter
                 binding, the two tables, the cron sweep
  tests/         every handler branch in memory, the signature and secret gates,
                 the generated command lists against each platform's caps
```

The handlers take a `TelegramApi` / `DiscordApi` and a `run` function as ports,
so the part that matters — what is said, to whom, and what is refused — is
tested without a network. The repository files are the thin half.

---

## Decisions worth keeping

### Every operation has a class, decided by a person

`domain/handling.ts` lists each operation as `plain`, `secret` or `network`, and
a test fails when one is unclassified, listed twice, stale, or a `network` kind
that is not classed `network`. "Offline" says what a call costs; "secret" says
what it means to leave the answer in a chat that keeps its history. They are not
the same set (`password_generate` is offline and secret), so the class is a
literal table and not derived.

### A secret never lands in a group

Chats are not end-to-end encrypted by default and groups are read by everyone in
them.

- **Telegram, group:** the result goes to the caller's private chat. If they
  never started the bot, Telegram refuses, the bot sends nothing, and the group
  gets a `t.me/<bot>?start=<command>` button. The tool already ran, and its
  output is thrown away — a secret that was generated and never shown.
- **Telegram, private chat:** a generated secret is a spoiler, carries a Delete
  button, and is deleted after the person's chosen delay (default ten minutes).
  Where the _input_ was a key (`aes`, `rsa_encrypt`, `jwt_sign`, `jwt_verify`) the
  bot deletes the person's own message after reading it, where the platform
  allows. A spoiler cannot wrap a `code` entity, so a secret loses its monospace.
- **Discord:** replies are ephemeral, and a secret is never offered for sharing.

No banner, no disclosure note: the handling is mechanical.

### A message cannot wait ten minutes, so the promise is a row

A serverless function cannot sleep. A scheduled deletion is a
`BotScheduledDeletion` row; every webhook sweeps what is due _after_ responding,
and `/api/bots/sweep` (Vercel Cron, daily) catches quiet periods. Telegram only
lets a bot delete a message younger than 48 hours, so a row older than that is
**dropped without calling the API** (`planSweep`) — the call would fail and the
row would be retried for ever. On the Hobby plan crons run daily, so the
Settings text says "about" ten minutes.

### The limiters fail closed, and are shaped by what an account cannot change

An account is free, so a per-person ceiling alone is not a defence. The bound
that does not move when the account does is the tool, and the deployment's own
daily budget:

| Counter                               | Window | Offline | Network               |
| ------------------------------------- | ------ | ------- | --------------------- |
| per person (`tg:<id>` / `dc:<id>`)    | minute | 30      | 4 Telegram, 8 Discord |
| per tool, across everyone             | minute | 600     | 120                   |
| per person                            | day    | —       | 40                    |
| **whole deployment, all bot callers** | day    | —       | 3,000                 |

Telegram exposes no account age, so its network ceiling is the lower of the two.
**Discord** account age is read from the snowflake — the top bits of an id are
milliseconds since 2015 — and an account under seven days old is refused network
tools with the named `account_too_new`. An id that is not a snowflake is refused,
not waved through.

Everything uses `service_quota` through `spendRateCounters`, salted with
`MCP_IP_SALT` (no new salt), under the namespaces `bots:call`, `bots:network-day`
and `bots:update`. No database or no salt is a refusal (`limiter_unavailable`),
never an unmetered run.

### Authenticate the platform before reading what it sent

- **Telegram:** `X-Telegram-Bot-Api-Secret-Token` against
  `TELEGRAM_WEBHOOK_SECRET`, timing-safe, before the body is parsed. An unset
  secret refuses everything, including an empty header.
- **Discord:** Ed25519 over `timestamp + raw body`, checked on the bytes
  received (re-serialising parsed JSON would change them), with a five-minute
  window so a captured request cannot be replayed later. A malformed key or
  signature is `false`, never a throw. Discord itself tests this when the URL is
  saved, with one signed `PING` and one deliberately bad request.

The webhook answers 200 for anything it accepted, even when handling failed:
a non-2xx makes Telegram redeliver the same update, repeating whatever just
failed. Only authentication, a missing configuration and an oversize body are
not 200.

### A retried update must not run a tool twice

Telegram redelivers an update it did not see acknowledged. `update_id` is spent
against a limit-of-one counter (namespace `bots:update`, one-hour window), so the
second delivery is refused by the same table the limits already use and the bots
needed no table for it. If the counter cannot run, the update is dropped — the
limiter is also down, so nothing could have run it.

### Telegram keeps no conversation state

Guided mode (`/tools` → category → tool → prompt) holds its state **in the
prompt message**. The first line is `▸ /base64 --mode decode`; the reader's reply
is run as if they had typed that whole line, with `--` before their text so an
answer that starts with dashes is still text. Callback data is under 64 bytes
(tested at the longest command), and a choice is an index, so nothing is stored
and an old keyboard still works after a deploy that does not reorder a schema.

A message carries one markup, so a tool with a choice field gets its choices as
buttons and asks the reader to reply to the prompt; a tool without gets a
force-reply, which opens the reply box by itself in a private chat.

### A second required option is shown, not asked for

Guided mode asks for one thing: the primary text. Ten operations need more —
`aes` needs a passphrase, `regex` a test string — and the first live use of the
bot ran `aes` without one and printed the schema's complaint. The bot now answers
with the whole line to send (`/aes --secret "SECRET" TEXT`). It does not ask in
turn, because the only place to keep the first answer is the prompt's own first
line, which would leave a passphrase in a bot message. Discord's modal already
collects every required text field.

Two related gaps showed up with files. A picture or any other unreadable file
given to the PDF converter is now answered with the formats it reads. Discord's
file path had never passed the attachment's name to the converter, which picks
its reader from it, so every conversion there would have been refused.

### Discord answers in three seconds and works afterwards

Every command replies at once with something cheap — a modal, a short message,
an ephemeral "thinking…" — and returns the slow part as `work`, which the route
hands to `after()`. `after()` runs inside the function's `maxDuration` (60 s on
the route; check it against the plan before raising it), so it has to cover the
slowest network tool.

Slash options are one line, so the **primary text option is never required**:
leaving it out opens a modal. The options already given ride in the modal's
`custom_id` (100 characters); options too long to carry are refused by name
rather than dropped.

**Share to channel is a follow-up, not a post.** An interaction token can send a
public follow-up with no permission in the channel, which a bot post would need.
The content shared is the ephemeral message's own, which Discord supplies and a
caller cannot forge.

Commands are generated: one top-level command per category, one subcommand per
tool, split into `developer`, `developer-2`, … at 25 subcommands or 7,000
characters of Discord's 8,000. Link-out tools are subcommands too, so the list
is the whole catalogue. A test holds every cap (100 commands, 25 subcommands, 25
options, 25 choices, 100-character descriptions, required options first).

### Arguments are typed by the schema, not by us

`fields.ts` reads the JSON Schema Zod publishes — what an MCP client sees — so a
chat asks for exactly what a model is told to send. `T | null` is the option
`T`; a union of numeric constants (`keySize: 128 | 192 | 256`) is a choice whose
value is sent as the number. The tool's own strict schema is the only validator.

An unknown flag is refused **by name** and never dropped: `--bytes 64` on a tool
whose field is `byteLength` must not quietly give a smaller secret. Flags are
parsed only from the start of the message and the rest is text, verbatim, so a
document that contains `--` is never read as options. iOS turns a typed `--` into
a dash; a leading `—` or `–` before a letter is read as `--`.

### Text is never truncated

A formatted answer over the platform limit (4,096 on Telegram, 2,000 on Discord)
goes out as a file holding the whole body, `result.txt` or `result.json`. Cut at
the limit it would be a different document, and one that still parses is worse
than one that does not. WAV, PDF, 3-D models and stripped photos come out as
files from their own fields; a QR code is an SVG document.

### Attachments

`photo_exif`, `hex_editor` and `pdf_converter` read a file. Telegram **recompresses
a photo** and removes its metadata, so a photo sent as a photo would report "no
EXIF"; the bot asks for it as a file instead. `pdf_converter` is the exception: a
page only needs the picture, so it takes the largest size of a photo sent as a
photo. Both bots convert PNG and JPEG and refuse other pictures before the
download, because redrawing those needs a browser
([`pdf-converter.md`](pdf-converter.md#a-picture-is-a-page-with-one-thing-on-it)). Discord offers an attachment
option. Downloads are capped at 2 MiB, and Discord's are fetched only from
`cdn.discordapp.com` / `media.discordapp.net` over https with no redirects
(rule 11), even though the URL arrives inside a signed interaction.

---

## What is not done, and how to check it

None of this has run against Telegram or Discord yet; every test is in memory.

- **Telegram:** run `bun scripts/register-telegram.ts` against a deployed
  preview, then try `/base64 hello`, a reply to a message, `/tools`, an inline
  query, `/password` in a group (with and without having started the bot), and
  `/settings`.
- **Discord:** save the interactions URL in the Developer Portal — it refuses the
  address unless the signature check is right — then `bun scripts/register-discord.ts`
  and try a slash command, a modal, a message command and Share.
- The Postgres statement behind the counters and the two new tables' migration
  (`20261212000000_chat_bots`) have not run against a real database. Apply it
  with `bun run db:deploy`.
- Not built: Telegram's "decode instead" result button, and a Discord settings
  command (Discord has no Bangla locale; replies follow `locale` and fall back to
  English).
