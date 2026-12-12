# VS Code extension: UI mockups

Drawn to review the layout in [§6.0 of the plan](../vscode-extension-and-bots.md#60-extension-ui)
before any code exists. They are **illustrations, not screenshots** of a running
extension: nothing here has been built, and the fonts, icons and spacing are
close to VS Code's Dark Modern and Light Modern themes but not identical.

| File                                                     | Shows                                                                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [01-home.png](01-home.png)                               | The sidebar: Workbench home (search, favourites, recent) above the Tools tree. Tier shown beside each tool: `local`, `sign-in`, `opens site ↗`.        |
| [02-workbench-tool-view.png](02-workbench-tool-view.png) | One tool open in the Workbench (Base64): options, input with the length meter, live output, and the output actions. The editor selection is the input. |
| [03-network-tool-states.png](03-network-tool-states.png) | A network tool in its three states: not signed in, signed in but offline, signed in and online. Includes the status-bar item and the tree marker.      |
| [04-editor-area-regex.png](04-editor-area-regex.png)     | "Open in editor area": the same tool moved to a full-width panel tab, for wide tools (regex, hex editor, curl, docker-compose).                        |
| [05-command-palette.png](05-command-palette.png)         | The command palette flow: `ToolForge: …` commands that act on the current selection.                                                                   |
| [06-editor-context-menu.png](06-editor-context-menu.png) | Right-click on a selection: a ToolForge submenu with only the tools that fit what is selected.                                                         |
| [07-home-light-theme.png](07-home-light-theme.png)       | The home view in a light theme. The panel takes its colours from the theme, so there is no ToolForge palette inside it.                                |

## Assumptions made while drawing

These are choices, not decisions. Change any of them in the plan.

1. **One activity-bar icon** with two views in one container: Workbench on top,
   Tools below. Each can be collapsed (image 04 collapses Workbench).
2. **The tree is grouped by the site's eight categories**, with the real
   category names, a count on each, and the tier as the description.
3. **Network tools sit in their site category** (DNS & Domain Inspector under
   Internet & Network), not in a separate "Network" group, so a tool is found
   where it is on the website. Their `sign-in` tag is what marks them.
4. **A status-bar item** shows the extension's state: `local`, `signed out`,
   `offline`, or the GitHub username. It is the one always-visible place for
   the signed-in and connection state.
5. **The `needs internet` marker appears after a failed network call** and
   clears on the next success. Nothing probes the network at start-up, per the
   no-internet rules in Phase 1 and 2.
6. **The sign-in prompt is an inline note with a button in the tool view**, not
   a modal, so it never blocks local tools.
7. **The activity-bar glyph is a plain anvil I drew** for the mockups. The real
   one needs a monochrome SVG made from the brand mark.
8. **Output actions** are Copy (primary), Insert at cursor, Replace selection,
   Open in editor, Clear. Binary results would show Save instead.
9. **Rate-limit headroom** ("56 of 60 calls left this minute") appears under a
   network result, taken from the response headers.
10. **The editor-area panel keeps the sidebar's controls**, just wider, with a
    "Move to sidebar" button mirroring "Open in editor".
11. English only. A Bengali variant would use the same layout; VS Code has no
    official Bengali display language, so it would only appear where one is
    installed.

## Not drawn yet

- Hex editor and diff (diff uses VS Code's own diff editor, so there is nothing
  of ours to draw).
- The first-run welcome, the empty-search state, and error states for local
  tools (an invalid input shows under the input, per rule 29).
- High-contrast theme.
