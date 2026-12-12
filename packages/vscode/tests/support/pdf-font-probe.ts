/**
 * Runs one PDF conversion in a process of its own and prints whether it worked.
 *
 * The PDF engine keeps a font in its virtual file system for the life of the
 * process, so a test that loads Bengali in the shared test process would turn
 * another file's "this pack is absent" test green or red depending on order.
 * `pdf-fonts.test.ts` starts this script instead, from a directory that is not
 * the repository, with the font directory either set or not.
 *
 * Usage: bun pdf-font-probe.ts <bengali|code|english> [fontDirectory]
 */
import { pdfConverterConvertTool, setPdfFontDirectory } from "@/modules/mcp/tools/pdf-converter";

const SOURCES = {
    bengali: "# শিরোনাম\n\nবাংলা লেখা এখানে।",
    code: "```ts\nconst x = 1;\n```",
    english: "# Hi",
} as const;

const [kind, directory] = process.argv.slice(2);

if (kind !== "bengali" && kind !== "code" && kind !== "english") {
    process.stdout.write("usage");
    process.exit(2);
}

if (directory) setPdfFontDirectory(directory);

const outcome = await pdfConverterConvertTool.run({ filename: "a.md", content: SOURCES[kind] });

process.stdout.write(outcome.ok ? "ok" : "refused");
