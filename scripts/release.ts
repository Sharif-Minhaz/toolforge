/**
 * `bun run release [channel…]` — publish ToolForge everywhere from one command.
 *
 * Nothing is published from this machine. The script checks that what would be published is
 * exactly what is on GitHub's `main`, then starts `.github/workflows/release.yml` there and
 * follows it. Publishing happens in CI because the Visual Studio Marketplace no longer takes a
 * personal token: Azure DevOps retired them on 2026-12-01, and the replacement that needs no
 * Azure subscription is Trusted Publishing, which only a CI job can use.
 *
 * Channels: marketplace, openvsx, telegram, discord, or none for all of them. The Microsoft
 * Store listing is the installed PWA and follows the website's deploy; see release.yml.
 * Needs the GitHub CLI (`gh`), signed in. Setup: docs/plans/vscode-extension-and-bots.md §11.
 */

export const RELEASE_CHANNELS = ["marketplace", "openvsx", "telegram", "discord"] as const;

export type ReleaseChannel = (typeof RELEASE_CHANNELS)[number];

/** The `channels` input for the workflow, or the names that are not channels. */
export function parseChannels(
    args: readonly string[],
):
    | { readonly ok: true; readonly input: string }
    | { readonly ok: false; readonly unknown: string[] } {
    const names = args.flatMap((arg) => arg.split(",")).map((name) => name.trim().toLowerCase());
    const wanted = names.filter((name) => name !== "" && name !== "--all" && name !== "all");

    if (wanted.length === 0) {
        return { ok: true, input: "all" };
    }

    const unknown = wanted.filter(
        (name) => !(RELEASE_CHANNELS as readonly string[]).includes(name),
    );

    return unknown.length > 0
        ? { ok: false, unknown }
        : { ok: true, input: [...new Set(wanted)].join(",") };
}

function fail(message: string): never {
    process.stderr.write(`release: ${message}\n`);
    process.exit(1);
}

function run(command: readonly string[]): string {
    const result = Bun.spawnSync([...command], { stdout: "pipe", stderr: "pipe" });

    if (result.exitCode !== 0) {
        fail(`${command.join(" ")} failed:\n${result.stderr.toString().trim()}`);
    }

    return result.stdout.toString().trim();
}

async function main(): Promise<void> {
    const parsed = parseChannels(process.argv.slice(2));

    if (!parsed.ok) {
        fail(
            `unknown channel ${parsed.unknown.join(", ")}; use ${RELEASE_CHANNELS.join(", ")} or all.`,
        );
    }

    run(["gh", "auth", "status"]);

    if (run(["git", "status", "--porcelain"]) !== "") {
        fail(
            "the working tree has changes. Commit and push them first: CI publishes main, not this folder.",
        );
    }

    run(["git", "fetch", "--quiet", "origin", "main"]);

    const head = run(["git", "rev-parse", "HEAD"]);
    const remote = run(["git", "rev-parse", "origin/main"]);

    if (head !== remote) {
        fail(
            `HEAD (${head.slice(0, 7)}) is not origin/main (${remote.slice(0, 7)}). Push, or check out main.`,
        );
    }

    const extension = (await Bun.file("packages/vscode/package.json").json()) as {
        version: string;
    };

    process.stdout.write(
        `Releasing ${head.slice(0, 7)} — extension ${extension.version} — to: ${parsed.input}\n` +
            "A version already on a marketplace is skipped there; bump packages/vscode/package.json to ship a new one.\n",
    );

    run([
        "gh",
        "workflow",
        "run",
        "release.yml",
        "--ref",
        "main",
        "-f",
        `channels=${parsed.input}`,
    ]);

    // The run appears a moment after it is requested; its id is what `watch` follows.
    let runId = "";

    for (let attempt = 0; attempt < 10 && runId === ""; attempt += 1) {
        await Bun.sleep(3_000);
        runId = run([
            "gh",
            "run",
            "list",
            "--workflow",
            "release.yml",
            "--branch",
            "main",
            "--event",
            "workflow_dispatch",
            "--limit",
            "1",
            "--json",
            "databaseId,headSha",
            "--jq",
            `.[] | select(.headSha == "${head}") | .databaseId`,
        ]);
    }

    if (runId === "") {
        fail("the run was requested but did not appear; see the Actions tab.");
    }

    const watched = Bun.spawnSync(["gh", "run", "watch", runId, "--exit-status"], {
        stdout: "inherit",
        stderr: "inherit",
    });

    process.exit(watched.exitCode ?? 1);
}

if (import.meta.main) {
    await main();
}
