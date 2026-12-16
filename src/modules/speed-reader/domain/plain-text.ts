import { Marked, type Token } from "marked";

import { decodeEntities } from "@/modules/tools/domain/html-entities";

/** Markdown's own blocks with nothing to read aloud in the head: code, rules, raw HTML. */
const SKIPPED = new Set(["code", "hr", "html", "def", "space"]);

function inline(tokens: readonly Token[]): string {
    return tokens
        .map((token): string => {
            switch (token.type) {
                case "br":
                    return "\n";
                case "html":
                    return "";
                case "image":
                    return token.text;
                default:
                    return "tokens" in token && token.tokens !== undefined
                        ? inline(token.tokens)
                        : "text" in token
                          ? decodeEntities(String(token.text))
                          : "";
            }
        })
        .join("");
}

function blocks(tokens: readonly Token[]): string[] {
    return tokens.flatMap((token): string[] => {
        if (SKIPPED.has(token.type)) {
            return [];
        }

        if (token.type === "list") {
            return token.items.flatMap((item: { tokens: Token[] }) => blocks(item.tokens));
        }

        if (token.type === "blockquote") {
            return blocks(token.tokens ?? []);
        }

        if (token.type === "table") {
            return [token.header, ...token.rows].map((row: readonly { tokens: Token[] }[]) =>
                row.map((cell) => inline(cell.tokens)).join(", "),
            );
        }

        const text = inline([token]).trim();

        return text === "" ? [] : [text];
    });
}

/**
 * A Markdown document as the prose in it: link text without addresses, headings
 * and list items as paragraphs of their own, code blocks left out.
 */
export function markdownToText(markdown: string): string {
    // Front matter is settings for a site generator, not something to read.
    const body = markdown.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, "");

    return blocks(new Marked({ gfm: true }).lexer(body)).join("\n\n");
}
