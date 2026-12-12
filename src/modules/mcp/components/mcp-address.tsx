"use client";

import { IconLink } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useIsHydrated } from "@/hooks/use-is-hydrated";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { CopyIconSwap } from "@/modules/tools/components/copy-button";
import { copyText } from "@/modules/tools/domain/clipboard";

/**
 * The origin to build addresses from: the canonical one until hydration, then
 * whatever host the reader actually opened.
 *
 * The first render must match the server's, so it uses the canonical site URL;
 * the swap a tick later is what makes the address right on a preview deployment
 * or localhost — the rule from *Platform APIs That Read the Host*. Shared by
 * the address field and the prompt builder so the two can never disagree.
 */
export function useMcpOrigin(canonicalOrigin: string): string {
    const hydrated = useIsHydrated();

    return hydrated ? window.location.origin : canonicalOrigin;
}

/**
 * An address somebody has to get exactly right, drawn so it reads as one.
 *
 * The scheme and host are dimmed and the path — the only part that tells the two
 * endpoints apart — is bold and coloured, so `/api/mcp` and `/api/mcp/account`
 * cannot be mistaken for each other at a glance. The field scrolls sideways
 * rather than truncating, because a truncated address is one a reader copies by
 * eye and gets wrong, and it selects whole with one click for the same reason.
 * The copy button sits inside the same frame so it reads as part of the field.
 */
export function McpAddress({
    path,
    canonicalOrigin,
    label,
}: {
    path: string;
    canonicalOrigin: string;
    label: string;
}) {
    const t = useTranslations("mcp.endpoints");
    const origin = useMcpOrigin(canonicalOrigin);
    const [copied, setCopied] = useState(false);

    const address = `${origin}${path}`;
    const scheme = origin.slice(0, origin.indexOf("//") + 2);
    const host = origin.slice(scheme.length);

    async function copy() {
        const result = await copyText(address);

        if (result.ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2_000);

            return;
        }

        logEvent("error", "mcp.address_copy_failed", { error: describeError(result.reason) });
        toast.error(t("copyFailed"));
    }

    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-muted-foreground text-xs font-medium">{label}</span>

            <div className="border-border/70 bg-muted/40 focus-within:ring-ring/50 flex min-w-0 items-center gap-1 rounded-xl border p-1 pl-3 focus-within:ring-3">
                <IconLink
                    className="text-muted-foreground size-4 shrink-0"
                    stroke={1.8}
                    aria-hidden="true"
                />

                <code
                    // Focusable so a keyboard user can scroll a long address and
                    // select it; `select-all` makes one click take the lot.
                    tabIndex={0}
                    aria-label={address}
                    className="min-w-0 flex-1 overflow-x-auto px-1.5 py-2 font-mono text-[0.8125rem] leading-none whitespace-nowrap select-all focus-visible:outline-none sm:text-sm"
                >
                    <span className="text-muted-foreground">{scheme}</span>
                    <span className="text-foreground">{host}</span>
                    <span className="text-primary font-semibold">{path}</span>
                </code>

                <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="shrink-0 gap-1.5"
                    onClick={copy}
                >
                    <CopyIconSwap copied={copied} />
                    {copied ? t("copied") : t("copy")}
                </Button>
            </div>
        </div>
    );
}
