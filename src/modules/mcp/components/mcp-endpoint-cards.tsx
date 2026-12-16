"use client";

import { IconSparkles } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { CopyIconSwap } from "@/modules/tools/components/copy-button";
import { copyText } from "@/modules/tools/domain/clipboard";

import { buildAgentPrompt, type AgentPromptMode } from "../domain/agent-prompt";
import { MCP_ACCOUNT_ENDPOINT_PATH, MCP_ENDPOINT_PATH } from "../domain/constants";
import { McpAddress, useMcpOrigin } from "./mcp-address";

const ENDPOINTS: readonly { mode: AgentPromptMode; path: string }[] = [
    { mode: "offline", path: MCP_ENDPOINT_PATH },
    { mode: "account", path: MCP_ACCOUNT_ENDPOINT_PATH },
];

/**
 * The two addresses, one above the other, each with what it gives you and a
 * button that writes the instructions for an agent.
 *
 * Together because they are one decision, not two topics: a reader who sees
 * only the open address never learns the other exists, and that is precisely how
 * the networked tools went unused. The signed-in card is marked as the
 * recommended one, because it is a superset and costs one sign-in.
 *
 * The counts come from the registry on the server and are passed in, so the
 * cards cannot claim a number the endpoint does not publish.
 */
export function McpEndpointCards({
    canonicalOrigin,
    offlineCount,
    totalCount,
}: {
    canonicalOrigin: string;
    offlineCount: number;
    totalCount: number;
}) {
    const t = useTranslations("mcp.endpoints");
    const origin = useMcpOrigin(canonicalOrigin);

    const counts: Record<AgentPromptMode, number> = {
        offline: offlineCount,
        account: totalCount,
    };

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-4">
                {ENDPOINTS.map(({ mode, path }) => (
                    <EndpointCard
                        key={mode}
                        mode={mode}
                        path={path}
                        origin={origin}
                        canonicalOrigin={canonicalOrigin}
                        count={counts[mode]}
                        recommended={mode === "account"}
                    />
                ))}
            </div>

            <p className="text-muted-foreground text-[0.8125rem] leading-6">{t("choose")}</p>
        </div>
    );
}

function EndpointCard({
    mode,
    path,
    origin,
    canonicalOrigin,
    count,
    recommended,
}: {
    mode: AgentPromptMode;
    path: string;
    origin: string;
    canonicalOrigin: string;
    count: number;
    recommended: boolean;
}) {
    const t = useTranslations("mcp.endpoints");
    const [copied, setCopied] = useState(false);

    const prompt = buildAgentPrompt({ mode, url: `${origin}${path}`, toolCount: count });

    async function copyPrompt() {
        const result = await copyText(prompt);

        if (result.ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2_000);

            return;
        }

        logEvent("error", "mcp.prompt_copy_failed", { error: describeError(result.reason) });
        toast.error(t("copyFailed"));
    }

    return (
        <section
            aria-labelledby={`mcp-endpoint-${mode}`}
            className={cn(
                "bg-card flex min-w-0 flex-col gap-4 rounded-2xl p-3.5 ring-1 ring-inset sm:p-5",
                recommended ? "ring-primary/45" : "ring-border/70",
            )}
        >
            <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                    <h3 id={`mcp-endpoint-${mode}`} className="text-base font-semibold">
                        {t(`${mode}.name`)}
                    </h3>
                    <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium">
                        {t(`${mode}.badge`)}
                    </span>
                    {recommended ? (
                        <span className="bg-primary/12 text-primary rounded-full px-2 py-0.5 text-xs font-medium">
                            {t("recommended")}
                        </span>
                    ) : null}
                </div>
                <p className="text-muted-foreground text-[0.875rem] leading-6">
                    {t(`${mode}.body`, { count })}
                </p>
            </div>

            <McpAddress path={path} canonicalOrigin={canonicalOrigin} label={t("address")} />

            <div className="flex flex-col gap-2">
                <Button type="button" className="w-full gap-2 sm:w-fit" onClick={copyPrompt}>
                    {copied ? <CopyIconSwap copied /> : <IconSparkles aria-hidden="true" />}
                    {copied ? t("prompt.copied") : t("prompt.button")}
                </Button>
                <p className="text-muted-foreground text-xs leading-5">{t("prompt.hint")}</p>

                {/* Native disclosure: readable before it is pasted. A prompt is
                    text a stranger's agent will act on, so the reader should see
                    exactly what it says, and not have to take it on trust. */}
                <details className="group text-xs">
                    <summary className="text-primary focus-visible:ring-ring w-fit cursor-pointer rounded font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none">
                        {t("prompt.preview")}
                    </summary>
                    <pre
                        tabIndex={0}
                        className="border-border/70 bg-muted/40 focus-visible:ring-ring/50 mt-2 max-h-72 overflow-auto rounded-xl border p-3 font-mono text-[0.75rem] leading-5 whitespace-pre-wrap focus-visible:ring-2 focus-visible:outline-none"
                    >
                        {prompt}
                    </pre>
                </details>
            </div>
        </section>
    );
}
