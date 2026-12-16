# Documentation Is Part of the Change

Code and the documents describing it ship together. Documentation drift is a
defect in the change that caused it, never a follow-up ticket — a reader landing
on the README should never be told a shipped tool is still planned, or be given a
variable list that does not start the app.

---

## When a new tool ships

Flipping a catalog entry to `status: "available"` obliges all of:

- **`README.md`** — add the tool's short name to its category's row in the
  **Tools** table, with `\*` if it needs a server. The name only; see
  [Keep the README short](#keep-the-readme-short).
- **`example.env`** — every variable the tool reads, with a comment saying what
  it is for and what happens when it is blank.
- **`README.md` environment table** — the same variables in a few words: which
  feature needs them. The detail stays in `example.env`.
- **[`docs/architecture.md`](../architecture.md#configuration-files)** — a config
  file or setting whose reason is not obvious from its name.
- **`CONTRIBUTING.md`** — only when the tool changes how contributors work: a new
  shared component worth reusing, a new directory in the module layout, a new
  verification step.
- **`docs/`** — when the tool establishes a pattern the next one should follow
  (`docs/patterns/`) or cost a defect the next author would otherwise repeat
  (`docs/case-studies/`). Add the row to the tables in
  [`docs/README.md`](../README.md) and, when the module gets a design note, to
  the module table in [`docs/architecture.md`](../architecture.md).
- **`CLAUDE.md`** — only when the tool adds or changes a **rule**. Rules live
  there; reasoning lives in `docs/`. If you find yourself writing a paragraph in
  `CLAUDE.md`, it belongs in `docs/` with a one-line rule pointing at it.

## When anything else changes

- A new script in `package.json` → the **Scripts** table.
- A new environment variable → `example.env` and the environment table, together.
- A new kind of directory under `src/` → the folder structure in
  [`docs/architecture.md`](../architecture.md).
- A dependency that changes how the project is run or built → **Getting
  started**.
- A new file under `docs/` → a row in the map and the by-subsystem table in
  [`docs/README.md`](../README.md).

## Keep the README short

It is for a person deciding whether to use ToolForge or how to run it. It once
reached 800 lines, one true paragraph at a time, until nobody could read it.

- A tool gets its name in one table cell. No description, no design note.
- How a tool works goes in its case study. [`tool-notes.md`](../tool-notes.md)
  holds the notes that came out of the README; do not add to it.
- No counts of tools or MCP operations. They go stale and the site shows them.
- If an addition needs more than a line, link to a page in `docs/`.

## The rule

Before calling any change done, re-read the sections of `README.md` and `docs/`
it touches and ask whether they are still true. If a table, list, or count has
gone stale, it is part of this change, not the next one.

## Where knowledge goes

```
The change taught something. Where does it go?

Is it a rule the next author must not break?
├─ Yes → one line in CLAUDE.md + its reasoning in the matching docs/ file.
└─ No.
   Would a second tool copy this shape?
   ├─ Yes → docs/patterns/<shape>.md
   └─ No.
      Is it a defect specific to one subsystem?
      ├─ Yes → docs/case-studies/<module>.md
      └─ No  → a comment at the line, and nothing in docs/.
```

Never state the same reasoning in two files. The second one gets a link.
