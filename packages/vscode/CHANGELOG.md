# Changelog

## Unreleased

- Five new tools in the list, each opening its page: Speed Reader, Signature Generator, Handwriting
  Generator, Fisheye Filter and Screenshot Editor.
- The README shows the right-click **ToolForge** menu on a file.

## 0.1.3

- Document to PDF now takes PNG and JPEG pictures.

## 0.1.2

- A shorter README with a usage table and screenshots.
- The activity bar icon is the brand mark's anvil as a solid silhouette, readable in light and dark themes.
- `toolforge.serverUrl` can no longer be set by a workspace, and must be HTTPS (or HTTP to
  localhost); anything else falls back to the real server, so a cloned repository cannot send your
  sign-in or keys elsewhere.
- A server answer that omits the list of keys to keep no longer clears your stored keys.
- File names in notifications can no longer form clickable command links.
- The background-remover and speed-test tabs can no longer reach your sign-in, keys, clipboard or
  the network tools; another tool picked from them opens in its own tab.
- Saving several files into a folder no longer overwrites a file already there; it gets `-2`.
- A regular expression that backtracks catastrophically stops after two seconds with "timed out"
  instead of freezing the editor.

## 0.1.1

The listing uses the full-colour ToolForge mark, the same as the site.

## 0.1.0

First release: offline tools on the selection and on files, the Workbench, the
online tools, GitHub sign-in with hosted servers and short links, English and Bangla.
