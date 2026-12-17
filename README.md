<div align="center">

<img src="public/brand-mark.webp" width="88" height="88" alt="ToolForge" />

# ToolForge

**Developer utilities, forged for speed.**

Free developer and everyday tools in one place. Most run entirely in your browser,
so what you paste never leaves your machine.

**[Open ToolForge →](https://toolforge.minhaz.bond)**

[![License: MIT](https://img.shields.io/badge/License-MIT-8b5cf6.svg)](LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000.svg?logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Bun](https://img.shields.io/badge/Bun-runtime-fbf0df.svg?logo=bun&logoColor=black)](https://bun.sh)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-06b6d4.svg)](CONTRIBUTING.md)

</div>

Most online tools ask you to paste a token, an API response or a customer record into someone
else's server. ToolForge does the work in your browser wherever that is possible. It is free, needs
no account, speaks English and Bangla, and installs as an app whose browser
tools work offline.

![The ToolForge home page](docs/screenshots/home.webp)

| Format and validate JSON                      | Compare two texts                           |
| --------------------------------------------- | ------------------------------------------- |
| ![JSON formatter](docs/screenshots/json.webp) | ![Diff checker](docs/screenshots/diff.webp) |

## Tools

| Category                 | Tools                                                                                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Developer**            | UUID, Base64, JSON, URL encoder, URL parser, cURL ↔ Fetch, Docker Run ↔ Compose, Markdown, HTML ↔ Markdown, SQL, Color, Cron, Timestamp, BSON / TOON, Hex editor, Mock server\*, JSON server\*, GraphQL server\*               |
| **Passwords & Security** | JWT, Hash, AES, RSA keys, RSA encrypt / decrypt, Password, Secret key                                                                                                                                                          |
| **Images & PDF**         | Document to PDF, Protect PDF, Compressor, Converter, Resizer & cropper, Filters, Color extractor, Splitter, Combiner, Blur & redact, Screenshot editor, Fisheye, Signature, Handwriting, Favicon, Blur placeholder, Photo EXIF |
| **Text**                 | Regex, Random text, Slug, Text case, Sorter, Equation to LaTeX, Diff, Morse code, Extract information, Bijoy ↔ Unicode, Speed reader                                                                                           |
| **Calculators**          | Chmod, Number to words, Land measurement, Age & Bangla date, Zakat                                                                                                                                                             |
| **Internet & Network**   | QR code, URL shortener\*, DNS & domain inspector\*, Port scanner\*, Subdomain lookup\*, IP & route globe\*, What is my IP\*, Speed test\*, Link preview\*                                                                      |
| **AI**                   | Background remover, Image to text (OCR), Watermark remover\*, Text to speech\*, Image to 3D\*                                                                                                                                  |
| **Device Tests**         | Keyboard, Mouse, Screen, Refresh rate, Webcam, Microphone                                                                                                                                                                      |

\* Needs a server to do its job. A few others have one optional online feature, such as importing a
picture from a link. Details for every tool are in [Tool notes](docs/tool-notes.md).

## Use it elsewhere

| Where             | How                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| **VS Code**       | [Install the extension](https://marketplace.visualstudio.com/items?itemName=toolforge.toolforge-vscode) |
| **Telegram**      | [Open the bot](https://t.me/toolforge_dev_bot) and send `/tools`                                        |
| **Discord**       | [Add the bot](https://discord.com/oauth2/authorize?client_id=1581272954895863831) and type `/`          |
| **Windows**       | [Microsoft Store](https://apps.microsoft.com/detail/9N5FWNC4B0CS)                                       |
| **AI assistants** | Connect over MCP, as below                                                                              |

```bash
claude mcp add --transport http toolforge https://toolforge.minhaz.bond/api/mcp
```

Setup for Claude, ChatGPT, Cursor and others is on the [MCP page](https://toolforge.minhaz.bond/mcp).
Over MCP and in the bots, tools run on the server, so your input does leave your machine.

## Getting started

You need [Bun](https://bun.sh/docs/installation) (the only supported package manager), Node.js 20+
and a free [Supabase](https://supabase.com) project.

```bash
git clone https://github.com/Sharif-Minhaz/toolforge.git
cd toolforge
bun install
cp example.env .env.local   # fill in the two Supabase values
bun run db:generate
bun run dev
```

Open [http://localhost:3000](http://localhost:3000). Restart `bun run dev` whenever you run
`db:generate` again, or it keeps using the old database client.

### Environment variables

Only the two Supabase variables are required. Leave the rest blank and the features that need them
turn themselves off; everything else keeps working. [`example.env`](example.env) explains each one.

| Variables                                                          | Needed for                                                                       |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Running the app at all**                                                       |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SERVICE_DOMAIN`               | Canonical links; serving hosted APIs and short links on subdomains               |
| `DATABASE_URL`, `DIRECT_URL`                                       | Short links, hosted servers and every rate limit; `DIRECT_URL` is for migrations |
| `NEXT_PUBLIC_TURNSTILE_KEY`, `TURNSTILE_SECRET`                    | AI tools, short links, hosted servers, port scanner, domain inspector            |
| `*_IP_SALT`                                                        | Rate limits, one per feature. A feature without its salt refuses to run          |
| `WATERMARK_REMOVER_*`, `MATH_KATEX_*`, `IMAGE_TO_3D_*`             | The AI model behind each of those tools                                          |
| `PEXELS_API_KEY`, `NEXT_PUBLIC_BASEMAPS_API_KEY`                   | Stock backgrounds; map tiles                                                     |
| `MCP_IP_SALT`, `MCP_ACCESS_TOKEN`                                  | The MCP server                                                                   |
| `TELEGRAM_*`, `DISCORD_*`, `CRON_SECRET`                           | The chat bots                                                                    |
| `SUPABASE_SECRET_KEY`                                              | Letting people delete their account                                              |
| `NEXT_PUBLIC_MEASUREMENT_ID`                                       | Google Analytics, loaded only after consent                                      |

## Scripts

| Command                | What it does                                                                |
| ---------------------- | --------------------------------------------------------------------------- |
| `bun run dev`          | Dev server on port 3000                                                     |
| `bun run build`        | Generate Prisma, build Next.js, then build the service-worker manifest      |
| `bun run start`        | Serve the production build                                                  |
| `bun test`             | Unit tests (domain layer)                                                   |
| `bun run typecheck`    | `tsc --noEmit`                                                              |
| `bun run lint`         | ESLint                                                                      |
| `bun run format`       | Prettier, writing in place                                                  |
| `bun run format:check` | Prettier, check only                                                        |
| `bun run db:generate`  | Regenerate the Prisma client into `src/generated`                           |
| `bun run db:migrate`   | Create and apply a migration (needs `DIRECT_URL`)                           |
| `bun run db:deploy`    | Apply pending migrations without creating one                               |
| `bun run db:push`      | Push the schema without a migration file                                    |
| `bun run db:studio`    | Prisma Studio                                                               |
| `bun run release`      | Publish the extension and bot commands; may bump, commit and push a version |

## Project layout

Next.js 16, React 19, TypeScript, Tailwind CSS v4, shadcn/ui on Base UI, Prisma with PostgreSQL,
Supabase and next-intl.

```
src/app/             routes
src/modules/<tool>/  one folder per tool: domain logic, UI, tests
src/messages/        English and Bangla text
packages/vscode/     the VS Code extension
docs/                the engineering handbook
```

More in [Architecture](docs/architecture.md).

## Contributing

Contributions are welcome, and a new tool is the best place to start. Read
[CONTRIBUTING.md](CONTRIBUTING.md) first. Before opening a pull request, run:

```bash
bun test
bunx tsc --noEmit
bunx eslint .
bunx prettier --check "src/**/*.{ts,tsx,css,json}"
```

| Read                                           | For                              |
| ---------------------------------------------- | -------------------------------- |
| [CONTRIBUTING.md](CONTRIBUTING.md)             | Workflow, commits, adding a tool |
| [docs/](docs/README.md)                        | How things work, and why         |
| [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md) | Rules for AI coding agents       |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)       | How we treat each other          |

## License

[MIT](LICENSE) © Sharif Minhaz
