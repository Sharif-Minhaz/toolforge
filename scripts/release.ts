/**
 * `bun run release [channel…]` — publish ToolForge everywhere from one command.
 *
 * When every marketplace asked for already has the extension's version, there would be nothing to
 * publish, so the script first raises the patch number, files the changelog's `## Unreleased`
 * notes under it, and commits and pushes that to `main`. A minor or major version is bumped by hand.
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

import { z } from "zod";

const EXTENSION_ID = "toolforge.toolforge-vscode";
const MANIFEST = "packages/vscode/package.json";
const CHANGELOG = "packages/vscode/CHANGELOG.md";
const LOOKUP_TIMEOUT_MS = 20_000;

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

/** Each marketplace's published versions; only the ones this run would publish to. */
export type PublishedVersions = readonly ReadonlySet<string>[];

/**
 * The version to move to, or `null` to release the one in the manifest. One marketplace still
 * missing it is enough to keep it: that is a run that half failed, and publishing the same
 * version again finishes it.
 */
export function versionToBumpTo(current: string, published: PublishedVersions): string | null {
    if (published.length === 0 || !published.every((versions) => versions.has(current))) {
        return null;
    }

    const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);

    if (parts === null) {
        throw new Error(`"${current}" is not a major.minor.patch version`);
    }

    let patch = Number(parts[3]);
    let next: string;

    do {
        patch += 1;
        next = `${parts[1]}.${parts[2]}.${patch}`;
    } while (published.some((versions) => versions.has(next)));

    return next;
}

/** The manifest with its version replaced and every other byte kept. */
export function withVersion(manifest: string, current: string, next: string): string {
    const line = `"version": "${current}"`;

    if (manifest.split(line).length !== 2) {
        throw new Error(`expected ${line} exactly once in ${MANIFEST}`);
    }

    return manifest.replace(line, `"version": "${next}"`);
}

const UNRELEASED = /^## Unreleased[ \t]*$/im;

/** `## Unreleased` becomes the version; with no such notes, a plain entry is added on top. */
export function withChangelogEntry(changelog: string, version: string): string {
    if (changelog.split(/\r?\n/).includes(`## ${version}`)) {
        return changelog;
    }

    if (UNRELEASED.test(changelog)) {
        return changelog.replace(UNRELEASED, `## ${version}`);
    }

    const entry = `## ${version}\n\n- Fixes and improvements.\n\n`;
    const first = changelog.search(/^## /m);

    return first === -1
        ? `${changelog.trimEnd()}\n\n${entry.trimEnd()}\n`
        : changelog.slice(0, first) + entry + changelog.slice(first);
}

const marketplaceSchema = z.object({
    results: z
        .array(
            z.object({
                extensions: z.array(
                    z.object({ versions: z.array(z.object({ version: z.string() })) }),
                ),
            }),
        )
        .min(1),
});

const openVsxSchema = z.object({ versions: z.record(z.string(), z.string()) });

async function marketplaceVersions(): Promise<ReadonlySet<string>> {
    const response = await fetch(
        "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery",
        {
            method: "POST",
            headers: {
                accept: "application/json;api-version=7.2-preview.1",
                "content-type": "application/json",
            },
            // Filter 7 is the full extension name; flag 1 asks for every version.
            body: JSON.stringify({
                filters: [{ criteria: [{ filterType: 7, value: EXTENSION_ID }] }],
                flags: 1,
            }),
            signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
        },
    );

    if (!response.ok) {
        throw new Error(`answered ${response.status}`);
    }

    const { results } = marketplaceSchema.parse(await response.json());

    return new Set(
        results
            .flatMap((result) => result.extensions)
            .flatMap((extension) => extension.versions.map(({ version }) => version)),
    );
}

async function openVsxVersions(): Promise<ReadonlySet<string>> {
    const response = await fetch(
        `https://open-vsx.org/api/${EXTENSION_ID.replace(".", "/")}/versions?size=100`,
        { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) },
    );

    // Never published there, which is an answer rather than a failure.
    if (response.status === 404) {
        return new Set();
    }

    if (!response.ok) {
        throw new Error(`answered ${response.status}`);
    }

    return new Set(Object.keys(openVsxSchema.parse(await response.json()).versions));
}

const MARKETPLACES = [
    { channel: "marketplace", label: "Visual Studio Marketplace", versions: marketplaceVersions },
    { channel: "openvsx", label: "Open VSX", versions: openVsxVersions },
] as const;

/** Refuses when a marketplace cannot be asked: a guess would either skip or burn a version. */
async function publishedVersions(input: string): Promise<PublishedVersions> {
    const wanted = input.split(",");

    return Promise.all(
        MARKETPLACES.filter(
            ({ channel }) => wanted.includes("all") || wanted.includes(channel),
        ).map(({ label, versions }) =>
            versions().catch((caught: unknown) =>
                fail(
                    `could not ask ${label} which versions it has (${caught instanceof Error ? caught.message : String(caught)}). Nothing was changed; try again.`,
                ),
            ),
        ),
    );
}

/** Writes, commits and pushes the new version. Called only on a clean, up-to-date tree. */
async function pushVersion(current: string, next: string): Promise<void> {
    if (run(["git", "rev-parse", "--abbrev-ref", "HEAD"]) !== "main") {
        fail(
            `${current} is already published and ${next} has to be pushed to main. Check out main.`,
        );
    }

    const manifest = withVersion(await Bun.file(MANIFEST).text(), current, next);
    const changelog = withChangelogEntry(await Bun.file(CHANGELOG).text(), next);

    await Bun.write(MANIFEST, manifest);
    await Bun.write(CHANGELOG, changelog);

    run(["git", "commit", "-m", `chore(vscode): release ${next}`, "--", MANIFEST, CHANGELOG]);
    // A refused push leaves the commit here; the next run says to push it.
    run(["git", "push", "origin", "HEAD:refs/heads/main"]);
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

    let head = run(["git", "rev-parse", "HEAD"]);
    const remote = run(["git", "rev-parse", "origin/main"]);

    if (head !== remote) {
        fail(
            `HEAD (${head.slice(0, 7)}) is not origin/main (${remote.slice(0, 7)}). Push, or check out main.`,
        );
    }

    const manifest = z.object({ version: z.string() }).parse(await Bun.file(MANIFEST).json());
    let version = manifest.version;
    const next = versionToBumpTo(version, await publishedVersions(parsed.input));

    if (next !== null) {
        process.stdout.write(`${version} is already published. Pushing ${next} to main first.\n`);
        await pushVersion(version, next);
        head = run(["git", "rev-parse", "HEAD"]);
        version = next;
    }

    process.stdout.write(
        `Releasing ${head.slice(0, 7)} — extension ${version} — to: ${parsed.input}\n`,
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
