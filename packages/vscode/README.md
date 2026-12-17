# ToolForge

About seventy developer and utility tools inside your editor: Base64, hashes, JWT, JSON, SQL,
regex, cron, timestamps, UUIDs, diffs, image and PDF tools, and more. Most run **on your
machine** with no network and no account; each tool says when it needs either.

![The Workbench](docs/screenshots/workbench.webp)

## Use it

| To…                       | Do this                                                                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Transform selected text   | Select it → Command Palette → **ToolForge: _tool_**. The result replaces the selection, opens a new document or is copied (your choice). |
| Process a file            | Right-click it in the Explorer → **ToolForge** → a tool. The result is saved **beside** the original, which is never changed.            |
| Browse and use every tool | Click the **anvil** in the activity bar. Search, star favourites, reopen recent tools.                                                   |
| Give a tool more room     | **Open in Editor Area** (⧉) in the Workbench title bar.                                                                                  |
| Use the online tools      | IP lookup, speed test, domain and subdomain lookups need the internet, nothing else.                                                     |
| Host servers, short links | **Sign in with GitHub** when asked. The token only proves who you are; it needs no permissions.                                          |

Right-click a file in the Explorer and open **ToolForge**. The menu lists only what fits that file:
compress, convert or resize a picture, format JSON or SQL, protect a PDF, and more.

![Right-clicking a picture in the Explorer: the ToolForge menu offers compress, convert, resize and more](docs/screenshots/file-menu.webp)

![A tool in the editor area, run on the selection](docs/screenshots/tool-panel.webp)

| Search every tool                       | Decode a JWT                             |
| --------------------------------------- | ---------------------------------------- |
| ![Search](docs/screenshots/search.webp) | ![JWT decode](docs/screenshots/jwt.webp) |

![An image tool, on your machine](docs/screenshots/image-studio.webp)

## Settings

- `toolforge.output` — what a text result does: ask, replace the selection, new document, or copy.
- `toolforge.serverUrl` — the server the online tools use. User settings only; it must be HTTPS.

## Privacy

Offline tools never leave your machine. An online or sign-in tool sends only the input you
gave it. The panels run under a strict content security policy; only the background-removal
and speed-test tabs may reach the one host each needs.

English and Bangla, following the editor's display language.

[Website](https://toolforge.minhaz.bond) · [Source](https://github.com/Sharif-Minhaz/toolforge) ·
[Report a problem](https://github.com/Sharif-Minhaz/toolforge/issues)
