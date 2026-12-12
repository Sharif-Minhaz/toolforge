# ToolForge for VS Code

ToolForge's developer and utility tools, inside the editor. Run a tool on your
selection, on a file you right-click, or from the ToolForge panel in the activity bar.

Most tools run **on your machine**, with no network and no account. A few need
the internet, and a few need you to sign in; each tool says which.

## What you can do

- **Run a tool on the selection** from the Command Palette — Base64, hashes, JWT,
  JSON, SQL, regex, cron, timestamps, UUIDs, diffs and about fifty more. Choose
  whether the result replaces the selection, opens in a new document or is copied.
- **Right-click a file → ToolForge** for tools that suit it: a text file offers the
  text tools, a picture offers compress, convert, resize and the rest. **The result
  is written beside the original; the original is never changed.**
- **The Workbench** in the sidebar (or an editor tab): search, favourites, recent
  tools, and each tool's own panel — including the ones that need a page, such as the
  image tools, Protect PDF, the Dead Pixel & Screen Tester (full screen), keyboard
  and mouse testers, background and watermark removal, and the PDF converter.
- **Online tools** — What Is My IP, the Internet Speed Test, domain, subdomain and
  IP lookups.
- **Sign in with GitHub** (the editor's own sign-in) for the tools that run on the
  ToolForge server: hosted JSON, GraphQL and mock servers, and short links. Your
  GitHub token only proves who you are; it needs no permissions.

English and Bangla, following the editor's display language.

## Privacy

Offline tools never leave your machine. A tool marked online or sign-in sends the
input you gave it to ToolForge to answer it, and nothing else about your editor.
The webview is locked to a strict content security policy, and only the tools that
need it can reach the two hosts they need (model files and the speed test).

## Settings

- `toolforge.output` — what a text result does: ask each time, replace the
  selection, open a new document, or copy.
- `toolforge.serverUrl` — the ToolForge server online tools talk to.

## Links

[Website](https://toolforge.minhaz.bond) ·
[Source](https://github.com/Sharif-Minhaz/toolforge) ·
[Report a problem](https://github.com/Sharif-Minhaz/toolforge/issues)
