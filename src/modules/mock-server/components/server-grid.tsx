"use client";

import {
    IconArrowRight,
    IconLoader2,
    IconPlayerPause,
    IconPlayerPlay,
    IconPlus,
    IconTrash,
} from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { InputLimitMeter, useInputLimit } from "@/modules/tools/components/input-limit-meter";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { StepLabel } from "@/modules/tools/components/workbench-step";

import { createServer, deleteServer, pauseServer } from "../actions/servers";
import { MAX_SERVERS_PER_WORKSPACE, SERVER_NAME_LENGTH } from "../domain/constants";
import { SERVER_KEY_LENGTH, suggestServerKey } from "@/modules/tools/domain/server-key";
import type { ServerFailureReason, ServerSummary } from "../types";
import { MockUrl } from "./mock-url";

type ServerGridProps = {
    workspaceId: string;
    servers: readonly ServerSummary[];
    /** Rendered so the reader can copy a callable address, not built here. */
    base: string;
};

/**
 * The list of a workspace's mock servers, and the form that adds one.
 *
 * The key field is the interesting control. It is optional — blank draws one
 * from the name — and it is what appears in every address anybody shares, so
 * the form shows the resulting URL as it is typed rather than after the server
 * exists. A key that turns out to be taken is a real outcome rather than an
 * exceptional one: two people naming a server `payments` is the ordinary case.
 */
export function ServerGrid({ workspaceId, servers, base }: ServerGridProps) {
    const t = useTranslations("mockServer.servers");
    const tErrors = useTranslations("mockServer.serverErrors");
    const tToast = useTranslations("mockServer.toast");
    const router = useRouter();

    const nameId = useId();
    const keyId = useId();

    const [rows, setRows] = useState<readonly ServerSummary[]>(servers);
    const [name, setName] = useState("");
    const [key, setKey] = useState("");

    // Both cap at `maxLength`; `checkServerName` and `checkServerKey` still
    // own what a usable name and key are.
    const nameLimit = useInputLimit(name.length, SERVER_NAME_LENGTH.max);
    const keyLimit = useInputLimit(key.length, SERVER_KEY_LENGTH.max);
    const [failure, setFailure] = useState<ServerFailureReason | null>(null);
    const [armed, setArmed] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const hasRoom = rows.length < MAX_SERVERS_PER_WORKSPACE;
    // Shown live so the address is never a surprise after the fact.
    const previewKey = key.trim() === "" ? suggestServerKey(name) : key.trim();

    function submit() {
        if (!hasRoom || pending || name.trim() === "") {
            return;
        }

        setFailure(null);

        startTransition(async () => {
            const result = await createServer({ workspaceId, name, key });

            if (!result.ok) {
                setFailure(result.reason);

                return;
            }

            setRows((held) => [...held, result.server]);
            setName("");
            setKey("");
            toast.success(tToast("serverCreated"));
            router.refresh();
        });
    }

    function togglePause(serverId: string, isPaused: boolean) {
        setFailure(null);

        startTransition(async () => {
            const result = await pauseServer({ serverId, isPaused });

            if (!result.ok) {
                setFailure(result.reason);

                return;
            }

            setRows((held) =>
                held.map((row) => (row.id === serverId ? { ...row, isPaused } : row)),
            );
            toast.success(isPaused ? t("pausedToast") : t("resumedToast"));
            router.refresh();
        });
    }

    function remove(serverId: string) {
        startTransition(async () => {
            const result = await deleteServer({ serverId });

            if (!result.ok) {
                setFailure(result.reason);
                setArmed(null);

                return;
            }

            setRows((held) => held.filter((row) => row.id !== serverId));
            setArmed(null);
            toast.success(tToast("serverDeleted"));
            router.refresh();
        });
    }

    const status: { tone: StatusTone; message: string } | null =
        failure !== null
            ? { tone: "error", message: tErrors(failure) }
            : !hasRoom
              ? { tone: "warning", message: t("limitHint", { max: MAX_SERVERS_PER_WORKSPACE }) }
              : null;

    return (
        <div className="flex flex-col gap-6">
            <section
                aria-labelledby="create-server-heading"
                className="border-border/70 bg-card rounded-2xl border p-3.5 shadow-xs sm:p-5"
            >
                <h2
                    id="create-server-heading"
                    className="text-foreground text-sm leading-[1.3] font-semibold"
                >
                    {t("createTitle")}
                </h2>
                <p className="text-muted-foreground mt-1 max-w-[60ch] text-xs leading-relaxed">
                    {t("createDescription")}
                </p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <StepLabel step={1} htmlFor={nameId}>
                                {t("nameLabel")}
                            </StepLabel>
                            <InputLimitMeter reading={nameLimit} />
                        </div>
                        <Input
                            id={nameId}
                            maxLength={SERVER_NAME_LENGTH.max}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            placeholder={t("namePlaceholder")}
                            disabled={!hasRoom}
                            autoComplete="off"
                        />
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            {/* Step height, so both inputs start on the same line. */}
                            <Label htmlFor={keyId} className="min-h-5 text-xs">
                                {t("keyLabel")}
                            </Label>
                            <InputLimitMeter reading={keyLimit} />
                        </div>
                        <Input
                            id={keyId}
                            maxLength={SERVER_KEY_LENGTH.max}
                            value={key}
                            onChange={(event) => setKey(event.target.value)}
                            placeholder={t("keyPlaceholder")}
                            disabled={!hasRoom}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                        />
                    </div>
                </div>

                {previewKey !== "" ? (
                    <p className="text-muted-foreground mt-3 text-xs">
                        {t("addressPreview")}{" "}
                        <code className="text-foreground font-mono">
                            {base}/{previewKey}/…
                        </code>
                    </p>
                ) : null}

                <div className="mt-4 flex flex-wrap items-center gap-3">
                    <Button
                        type="button"
                        disabled={!hasRoom || pending || name.trim() === ""}
                        onClick={submit}
                        className="gap-1.5"
                    >
                        {pending ? (
                            <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                            <IconPlus className="size-4" aria-hidden="true" />
                        )}
                        {t("createAction")}
                    </Button>

                    {status !== null ? (
                        <StatusStrip tone={status.tone} message={status.message} />
                    ) : null}
                </div>
            </section>

            <section aria-labelledby="servers-heading">
                <h2 id="servers-heading" className="text-muted-foreground text-xs font-medium">
                    {t("heading")}
                </h2>

                {rows.length === 0 ? (
                    <p className="border-border/70 text-muted-foreground mt-3 rounded-2xl border border-dashed p-4 text-center text-xs leading-relaxed sm:p-6">
                        {t("empty")}
                        <span className="text-muted-foreground/70 mt-1 block">
                            {t("emptyHint")}
                        </span>
                    </p>
                ) : (
                    <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                        {rows.map((server) => (
                            <li
                                key={server.id}
                                className={cn(
                                    "flex flex-col gap-3 rounded-2xl border p-4 shadow-xs transition-colors",
                                    // A paused server is not a styling variant,
                                    // it is a different state of the thing the
                                    // card describes — so it changes the frame
                                    // and not just a badge. The address below is
                                    // deliberately left legible: it is still the
                                    // address, and it is what somebody checks
                                    // when their calls start failing.
                                    server.isPaused
                                        ? "border-brand-amber/45 bg-brand-amber/6"
                                        : "border-border/70 bg-card",
                                )}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <h3 className="text-foreground truncate text-sm leading-[1.3] font-semibold">
                                            {server.name}
                                        </h3>
                                        <p className="text-muted-foreground mt-0.5 text-xs leading-[1.4]">
                                            {t("endpointCount", { count: server.endpointCount })}
                                        </p>
                                    </div>
                                    <span
                                        className={cn(
                                            "flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[0.625rem] leading-[1.3] font-medium",
                                            server.isPaused
                                                ? "bg-brand-amber/12 text-brand-amber"
                                                : "bg-brand-emerald/12 text-brand-emerald",
                                        )}
                                    >
                                        {server.isPaused ? (
                                            <IconPlayerPause
                                                className="size-3"
                                                stroke={2}
                                                aria-hidden="true"
                                            />
                                        ) : (
                                            <span
                                                className="bg-brand-emerald size-1.5 rounded-full"
                                                aria-hidden="true"
                                            />
                                        )}
                                        {server.isPaused ? t("paused") : t("live")}
                                    </span>
                                </div>

                                <MockUrl base={base} serverKey={server.key} />

                                {server.isPaused ? (
                                    <p className="text-brand-amber text-[0.6875rem] leading-normal">
                                        {t("pausedShort")}
                                    </p>
                                ) : null}

                                {armed === server.id ? (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-destructive w-full text-xs leading-relaxed">
                                            {t("deleteConfirm", { name: server.name })}
                                        </p>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="destructive"
                                            disabled={pending}
                                            onClick={() => remove(server.id)}
                                        >
                                            {pending ? (
                                                <IconLoader2
                                                    className="size-4 animate-spin"
                                                    aria-hidden="true"
                                                />
                                            ) : null}
                                            {t("deleteAction")}
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            disabled={pending}
                                            onClick={() => setArmed(null)}
                                        >
                                            {t("cancel")}
                                        </Button>
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Link
                                            href={`/mock/${workspaceId}/servers/${server.id}`}
                                            className={cn(
                                                buttonVariants({ size: "sm", variant: "outline" }),
                                                "gap-1.5",
                                            )}
                                        >
                                            {t("open")}
                                            <IconArrowRight className="size-4" aria-hidden="true" />
                                        </Link>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="gap-1.5"
                                            disabled={pending}
                                            onClick={() => togglePause(server.id, !server.isPaused)}
                                        >
                                            {server.isPaused ? (
                                                <IconPlayerPlay
                                                    className="size-3.5"
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                <IconPlayerPause
                                                    className="size-3.5"
                                                    aria-hidden="true"
                                                />
                                            )}
                                            {server.isPaused ? t("resume") : t("pause")}
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            className="text-destructive hover:text-destructive ml-auto gap-1.5"
                                            disabled={pending}
                                            onClick={() => setArmed(server.id)}
                                        >
                                            <IconTrash className="size-3.5" aria-hidden="true" />
                                            {t("delete")}
                                        </Button>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}
