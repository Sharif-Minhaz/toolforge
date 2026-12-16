# Adding a New Tool

Work in this order. Each step has a rule that is easy to violate.

---

## 1. Register it

Add the id to `TOOL_IDS` in `src/modules/tools/types/index.ts`, then the entry in
`src/modules/tools/domain/tool-catalog.ts` with `status: "planned"` until it
ships.

- `href` must be `/tools/<id>` — a test enforces this.
- Pick an `accent` from the five brand hues and an `icon` from `ToolIconName`;
  add a new icon key to both the union and the map in `tool-icon.tsx` if none
  fits.
- `beta: true` marks a shipped tool that is still changing; the sidebar shows a
  flask on its row. Drop it once the tool settles.
- Pick the category a non-developer would look under; prefer an existing one.
  A new **category** needs `TOOL_CATEGORIES` widened, an icon in
  `tools/components/category-icon.ts`, _and_
  `categories.<id>.name`/`.description` in both locales. The page breadcrumb
  reads the category from here — `ToolPageHeader` takes no category prop. See
  [`../architecture.md`](../architecture.md#categories-are-a-literal-union).

## 2. Add copy to both locales

`tools.<id>.name` and `tools.<id>.description` in `en.json` _and_ `bn.json`.
Missing Bangla keys fail the type check. See
[`../internationalization.md`](../internationalization.md).

## 3. Build the domain layer first, with tests

Pure functions, typed errors (see `UuidQuantityError`), explicit constants for
limits. Get `bun test` green **before writing any UI**. See
[`../testing.md`](../testing.md).

If the tool emits a format or reproduces a behaviour something else has to read,
plan the cross-verification now, not after — see
[Verifying against something that is not you](../testing.md#verifying-against-something-that-is-not-you).

## 4. Add Zod schemas

In `validation/`, for options, search params, and any server action payload.

- Search params use `.catch(undefined)` per field, so a malformed link degrades
  to defaults instead of a 500.
- Bound the size of anything passed through as `z.unknown()` — see
  [`../patterns/input-limits.md`](../patterns/input-limits.md).

## 5. Build the page

Server component by default:

- `generateMetadata` from `<tool>.meta` messages, plus `alternates.canonical`,
  `openGraph`, and `twitter`.
- Emit `JsonLd` — `SoftwareApplication`, `BreadcrumbList`, and `FAQPage` when the
  article has an FAQ.
- Open the page with `<ToolPageHeader toolId="<id>" … />` from
  `src/modules/tools/components/tool-page-header.tsx` — breadcrumb, title,
  subtitle, badges, and the "Improve" menu (report a problem, edit on GitHub).
  Never copy the header markup; `tool-page-header.test.ts` fails a page that
  does. If the module directory is not named after the id, add it to
  `MODULE_DIRECTORY_OVERRIDES` in `domain/tool-source.ts`, or the "Edit on
  GitHub" link 404s and `tool-source.test.ts` says so.
- Generate initial results **on the server** and pass them to the client island
  as props. Never generate in `useState` initialisers — server and client produce
  different values and hydration breaks. See
  [`../hydration-and-platform-pitfalls.md`](../hydration-and-platform-pitfalls.md).
- Close the page with `<RelatedTools toolId="<id>" />` from
  `src/modules/tools/components/related-tools.tsx`, below the article. It picks
  its own suggestions — same category first, then popularity — and renders
  nothing rather than a stub heading when there is nothing to suggest.
- Add `loading.tsx` with skeletons that match the real layout block for block,
  opening with `<ToolPageHeaderSkeleton />` and ending with the three
  related-tool cards at the foot. The workbench block is
  its own `<tool>-workbench-skeleton.tsx`, shared with the page's `<Suspense>`
  fallback — see [`../patterns/partial-prerendering.md`](../patterns/partial-prerendering.md).

## 6. Keep the client island small

Lay the workbench out as [`../patterns/workbench-layout.md`](../patterns/workbench-layout.md)
describes: no card header, `1` on the input, `2` on the result, one filled button.

One interactive component per tool holding state; everything static stays a
server component. Long-form content is a server component, never part of the
island.

Give every free-text field a ceiling and a visible countdown — see
[`../patterns/input-limits.md`](../patterns/input-limits.md).

Bring the result into view when a press produces it — see
[`../design-system.md`](../design-system.md#bringing-a-result-into-view).

## 7. Write the article after the tool

Two sections, nothing more: the opening
([`../patterns/article-openings.md`](../patterns/article-openings.md)) and the
FAQ. No table of contents. Controls explain themselves through their labels and
hints in the workbench, not through an article table. The page's `loading.tsx`
renders `ArticleSkeleton` in the article's place.

## 8. Update the repository documentation in the same change

A tool is not shipped until the docs stop describing the repository as it was
before it. See [`documentation.md`](documentation.md) for exactly what to touch.

## 8c. Reflect it in the extension and both bots

Adding, changing, renaming or removing a tool is not finished until the VS Code
extension, the Discord bot and the Telegram bot agree with the site. This is
mandatory (rule 20a in [`CLAUDE.md`](../../CLAUDE.md)).

- **Has an MCP adapter** (step 8b): the registry entry is what feeds all three.
  Regenerate what is generated and run the surfaces' sync tests; a tool missing
  from, or stale in, any surface fails them. **The bots also need a decision:**
  add each new operation to `plain`, `secret` or `network` in
  `src/modules/bots/domain/handling.ts` (does its input or output hold a key,
  does it reach another host?), give a multi-operation tool a default verb in
  `DEFAULT_VERBS` in `operations.ts`, and name an operation that reads a file in
  `FILE_INPUTS`. `bun test src/modules/bots` fails until the first is done.
- **Has no MCP adapter** (browser-only, link-out, excluded): add it once, to the
  matching list in `src/modules/mcp/domain/surfaces.ts`. All three surfaces read
  that file.
- **Renamed or removed:** rename or remove it in all three, including command
  titles, menus, slash-command choices and any saved favourites key. A command
  that points at a deleted tool is a defect.
- **Changed** options, behaviour, name or description: check what each surface
  shows or sends, and update it.

Every hand-written table behind those surfaces, and which ones no test guards, is
listed in
[`.agents/skills/add-tool/references/surfaces.md`](../../.agents/skills/add-tool/references/surfaces.md).

Say plainly in the handoff which surfaces were touched and which tests prove it.
Until a surface has shipped, its half is an open item in
[`docs/plans/vscode-extension-and-bots.md`](../plans/vscode-extension-and-bots.md).

## 9. Verify before calling it done

These four are cheap — always run them:

```bash
bun test
bunx tsc --noEmit
bunx eslint .
bunx prettier --check "src/**/*.{ts,tsx,css,json}"
```

Judge each by its exit code and never filter `tsc`'s output — see
[`verification.md`](verification.md) for the trap that shipped a broken build.

Visual review is the author's job, not an automated one. Hand off this checklist
instead of launching a browser:

- light and dark
- English and Bangla
- 390px and 1440px
- sidebar expanded and collapsed
- at 390px, `document.documentElement.scrollWidth === window.innerWidth`
  (grid children need `min-w-0` or wide content blows out the page)
