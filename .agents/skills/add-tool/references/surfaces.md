# The VS Code extension and the bots

What to edit by hand when a tool changes, and what tells you if you forgot. Why the surfaces are
built this way is in `docs/case-studies/bots.md` and `docs/plans/vscode-extension-and-bots.md`.

An *operation* is one MCP tool, `toolforge_<tool>_<verb>`. A catalogue tool can have several.

**Two kinds of table.** Where the last column says *test*, `bun test` fails until the entry
exists. Where it says *silent*, everything stays green and the surface behaves badly. Check the
silent ones by reading.

---

## New tool with an MCP adapter

### Bots — `src/modules/bots/domain/`

| Table | Add an entry when | If forgotten |
| --- | --- | --- |
| `handling.ts` → `PLAIN_OPERATIONS`, `SECRET_OPERATIONS` or `NETWORK_OPERATIONS` | Always, exactly one, per operation | *test* |
| `handling.ts` → `SECRET_INPUT_OPERATIONS` | The **input** is a key or token, so Telegram deletes the person's message | *silent* |
| `operations.ts` → `DEFAULT_VERBS` | The tool has more than one operation | *test* |
| `operations.ts` → `FILE_INPUTS` | The operation reads a file. Set `encodingField` / `nameField` if the schema has them | *silent*: it can only be pasted as text |
| `render.ts` → `ANSWER_KEYS` | The answer is one string under a field name not listed | *silent*: shown as JSON |
| `render.ts` → `BLOBS`, `TEXT_FILES` | The answer holds a file (Base64 bytes, SVG) | *silent*: Base64 pasted into the chat |
| `discord.ts` → `MESSAGE_COMMANDS` | Almost never. Discord allows five and all five are used | — |

**Choosing the class is a decision, not a default.** `network` if `kind` is `"network"`. `secret`
if the input or the output is a key, password or token, even when the tool is offline: a secret
is kept out of groups and deleted afterwards. Otherwise `plain`. When unsure, choose `secret`
and say so.

Prefer naming the adapter's output field after an existing entry in `ANSWER_KEYS` over adding a
new one.

### Extension — `packages/vscode/src/core/`

| Table | Add an entry when | If forgotten |
| --- | --- | --- |
| `samples.ts` → `SAMPLE_INPUTS` | Every **offline** operation: one small input that succeeds | *test* |
| `output.ts` → `TEXT_OUTPUTS` | The answer is text worth pasting. Name the field(s) and the language | *silent*: a JSON dump |
| `output.ts` → `FILE_OUTPUTS` | The answer is a file to save | *silent*: a JSON dump |
| `run-mode.ts` → `PRESS_TO_RUN` | It generates something random, or is slow. Anything else offline re-runs as you type | *silent*: a new result on every keystroke |
| `run-mode.ts` → `INPUT_LANGUAGE`, `OUTPUT_LANGUAGE` | The input or output is code | *silent*: no highlighting |
| `files.ts` → `FILE_ACTIONS` (and `FileActionId`, `OUTPUT_SUFFIX`, the case in `src/file-actions.ts`) | Optional: right-clicking a file to run this is clearly useful | — |

An offline adapter is bundled into the extension. If it reaches `repository/`, Prisma, Supabase,
Next, React, the whole message catalogue or a Node network module, `tests/bundle.test.ts` fails.
Fix the adapter's imports, not the test.

## New tool without an MCP adapter

Add the id to **one** list in `src/modules/mcp/domain/surfaces.ts` (*test*):

- `BROWSER_ONLY_TOOL_IDS`: it needs pixels or a PDF engine in the reader's browser
- `LINK_OUT_TOOL_IDS`: it needs hardware, a cookie, or a paid API
- `EXCLUDED_TOOL_IDS`: it must not be offered anywhere

Both bots then answer with a button to the page, and the extension opens the site. That is
complete. Do not add it to `handling.ts`.

The extension can also run such a tool itself, as a *studio*: an entry in `STUDIOS`
(`packages/vscode/src/core/studios.ts`), a component in `webview/studio/`, its case in
`webview/Studio.tsx`, and its strings in both languages in `webview/strings.ts`. That is a second
UI to maintain. Build it only when asked; otherwise mention it in the handoff as possible. A tool
with a studio stays in its `surfaces.ts` list, because the bots still need it there.

## Changed tool

Walk both tables above for each operation touched, then check:

- **Output field renamed** — `TEXT_OUTPUTS` / `FILE_OUTPUTS` is tested; `ANSWER_KEYS` and `BLOBS`
  are not.
- **Option added** — it reaches all three from the schema, and its `.describe()` text is what
  people read there. If it is now required, update `SAMPLE_INPUTS`.
- **Option or choice renamed** — check the presets in `MESSAGE_COMMANDS` and the arguments in
  `packages/vscode/src/file-actions.ts`.
- **Accepted file types changed** — check `KIND_EXTENSIONS` and `FILE_ACTIONS` in `files.ts`, and
  grep both bot handlers for the operation's name. `pdf_converter` has special cases in
  `telegram-handler.ts` and `discord-handler.ts`.
- **`kind` changed** — move the operation between classes in `handling.ts`; add or remove its
  sample.
- **The tool has a studio** — a control added on the site does not reach it. Update the studio, or
  say in the handoff that it stays a smaller version.
- **An adapter was added to a tool that had none** — remove the id from `surfaces.ts`. If it also
  has a studio, stop and ask: `catalogue.test.ts` requires every studio to be outside MCP.

## Renamed or removed

Change every entry named above, then regenerate. Afterwards this must print nothing but history,
such as a changelog entry:

```bash
grep -rnE "<old-id>|toolforge_<old_id>_" src packages/vscode docs README.md --exclude-dir=node_modules --exclude-dir=dist
```

Saved favourites and recents need no work: the extension drops ids the catalogue no longer has.
After a rename, though, the person's star is lost, so say so.

---

## Regenerate and check

```bash
bun scripts/build-vscode-manifest.ts
bun test packages/vscode src/modules/bots src/modules/mcp
bunx tsc -p packages/vscode --noEmit
```

Read the diff of the generated files. A tool you did not touch appearing there means the
committed files were already stale: keep the regenerated output and mention it.

New text the extension's host shows needs its Bangla in `packages/vscode/l10n/bundle.l10n.bn.json`
(*test*). Tool names and descriptions come from the site's catalogues and need nothing.

**Never run** `scripts/register-telegram.ts`, `scripts/register-discord.ts` or `bun run release`.
They change live bots and publish. Tell the user when one is needed.
