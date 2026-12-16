"use client";

import {
    IconCheck,
    IconClipboard,
    IconLoader2,
    IconLock,
    IconLockOpen,
    IconShieldLock,
    IconX,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { OptionSwitch } from "@/modules/tools/components/option-controls";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { ToolNotes } from "@/modules/tools/components/tool-notes";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { RESULT_TRAY, StepLabel } from "@/modules/tools/components/workbench-step";
import { copyText } from "@/modules/tools/domain/clipboard";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import {
    AES128_PASSWORD_CHARACTERS,
    AES256_PASSWORD_BYTES,
    ALL_ALLOWED,
    MAX_PDF_BYTES,
    RESTRICTABLE,
} from "../domain/constants";
import { buildOutputFilename } from "../domain/filenames";
import { checkPassword } from "../domain/password";
import { inspectPdf, protectPdf } from "../domain/protect";
import {
    PERMISSION_KEYS,
    PROTECT_ALGORITHMS,
    type EncryptionInfo,
    type PermissionKey,
    type Permissions,
    type ProtectAlgorithm,
    type ProtectFailureReason,
    type ProtectSuccess,
} from "../types";
import { PasswordField } from "./password-field";

type Loaded = {
    readonly name: string;
    readonly size: number;
    readonly bytes: Uint8Array;
    /** `null` while the file is encrypted and has not been opened yet. */
    readonly info: EncryptionInfo | null;
    /** The password that opened it, kept so the new protection can replace the old. */
    readonly openedWith: string | null;
};

type Result = ProtectSuccess & { readonly filename: string; readonly ownerChosen: boolean };

/** Lets a status message paint before a long synchronous stretch of work begins. */
function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export function ProtectPdfWorkbench() {
    const t = useTranslations("protectPdf.workbench");
    const tAlgorithms = useTranslations("protectPdf.algorithms");
    const tPermissions = useTranslations("protectPdf.permissions");
    const tErrors = useTranslations("protectPdf.errors");
    const tToast = useTranslations("protectPdf.toast");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const hintId = useId();
    const algorithmLabelId = useId();

    const [file, setFile] = useState<Loaded | null>(null);
    const [reading, setReading] = useState<string | null>(null);
    const [currentPassword, setCurrentPassword] = useState("");
    const [unlocking, setUnlocking] = useState(false);
    const [unlockError, setUnlockError] = useState<ProtectFailureReason | null>(null);

    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [algorithm, setAlgorithm] = useState<ProtectAlgorithm>("aes256");
    const [restrict, setRestrict] = useState(false);
    const [permissions, setPermissions] = useState<Permissions>(ALL_ALLOWED);
    const [ownerPassword, setOwnerPassword] = useState("");

    const [working, setWorking] = useState(false);
    const [problem, setProblem] = useState<ProtectFailureReason | null>(null);
    const [result, setResult] = useState<Result | null>(null);

    const { ref: resultRef, scrollToResult } = useResultScroll<HTMLDivElement>();
    const dropzoneBusy = useRef(false);
    const currentPasswordRef = useRef<HTMLInputElement>(null);
    const newPasswordRef = useRef<HTMLInputElement>(null);

    const busy = reading !== null || working || unlocking;
    const locked = file !== null && file.info === null;
    const alreadyProtected = file?.info?.encrypted === true || locked;

    function describeFailure(reason: ProtectFailureReason): string {
        switch (reason) {
            case "password_too_long":
                return tErrors(`passwordTooLong.${algorithm}`, {
                    max: format.number(
                        algorithm === "aes256" ? AES256_PASSWORD_BYTES : AES128_PASSWORD_CHARACTERS,
                    ),
                });
            case "too_large":
                return tErrors("too_large", { limit: byteLabel(MAX_PDF_BYTES) });
            default:
                return tErrors(reason);
        }
    }

    function resetOutcome() {
        setResult(null);
        setProblem(null);
    }

    async function handleFiles(files: readonly File[]) {
        const picked = files[0];

        if (picked === undefined || dropzoneBusy.current) {
            return;
        }

        resetOutcome();
        setUnlockError(null);
        setCurrentPassword("");

        if (picked.size === 0) {
            setProblem("unreadable");

            return;
        }

        if (picked.size > MAX_PDF_BYTES) {
            setProblem("too_large");

            return;
        }

        dropzoneBusy.current = true;
        setReading(picked.name);

        // Where the reader types next: the password that opens the file when it
        // is already locked, the new one otherwise.
        let next: RefObject<HTMLInputElement | null> | null = null;

        try {
            const bytes = new Uint8Array(await picked.arrayBuffer());
            const inspected = await inspectPdf(bytes, null);

            if (inspected.ok) {
                setFile({
                    name: picked.name,
                    size: picked.size,
                    bytes,
                    info: inspected.info,
                    openedWith: null,
                });
                next = newPasswordRef;

                return;
            }

            if (inspected.reason === "password_required") {
                setFile({
                    name: picked.name,
                    size: picked.size,
                    bytes,
                    info: null,
                    openedWith: null,
                });
                next = currentPasswordRef;

                return;
            }

            setProblem(inspected.reason);
        } catch (caught) {
            logEvent("error", "protect_pdf.read_failed", { error: describeError(caught) });
            setProblem("unreadable");
        } finally {
            dropzoneBusy.current = false;
            // Committed at once rather than batched: the fields sit in a
            // fieldset disabled while the file is read, and a disabled input
            // cannot take focus.
            flushSync(() => setReading(null));
            next?.current?.focus();
        }
    }

    async function handleUnlock() {
        if (file === null || unlocking || currentPassword.length === 0) {
            return;
        }

        setUnlocking(true);
        setUnlockError(null);

        // Unlocked, the reader goes on to the new password; refused, back to
        // the one they mistyped — the field lost focus when it was disabled.
        let next: RefObject<HTMLInputElement | null> = currentPasswordRef;

        try {
            const inspected = await inspectPdf(file.bytes, currentPassword);

            if (inspected.ok) {
                setFile({ ...file, info: inspected.info, openedWith: currentPassword });
                next = newPasswordRef;

                return;
            }

            setUnlockError(inspected.reason);
        } finally {
            flushSync(() => setUnlocking(false));
            next.current?.focus();
        }
    }

    function patchPermission(key: PermissionKey, allowed: boolean) {
        setPermissions((current) => ({
            ...current,
            [key]: allowed,
            // High-quality printing is a refinement of printing, not a separate right.
            ...(key === "print" && !allowed ? { printHighQuality: false } : {}),
        }));
        resetOutcome();
    }

    // What the form says about itself, derived on every render so it cannot lag.
    const passwordRefusal = password.length === 0 ? null : checkPassword(password, algorithm);
    const confirmMismatch = confirm.length > 0 && confirm !== password;
    const ownerRefusal =
        !restrict || ownerPassword.length === 0
            ? null
            : ownerPassword === password
              ? "owner_same_as_user"
              : checkPassword(ownerPassword, algorithm);

    const ready =
        file !== null &&
        file.info !== null &&
        password.length > 0 &&
        passwordRefusal === null &&
        confirm === password &&
        ownerRefusal === null;

    async function handleProtect() {
        if (!ready || file === null || working) {
            return;
        }

        resetOutcome();
        setWorking(true);

        try {
            await nextFrame();

            const outcome = await protectPdf(
                file.bytes,
                {
                    currentPassword: file.openedWith,
                    password,
                    algorithm,
                    restrict,
                    permissions: restrict ? permissions : ALL_ALLOWED,
                    ownerPassword: restrict && ownerPassword.length > 0 ? ownerPassword : null,
                },
                (length) => crypto.getRandomValues(new Uint8Array(length)),
            );

            if (!outcome.ok) {
                setProblem(outcome.reason);
                toast.error(tToast("failed"));

                return;
            }

            const filename = buildOutputFilename(file.name);

            saveBlob({
                filename,
                blob: new Blob([outcome.bytes as BlobPart], { type: "application/pdf" }),
            });
            setResult({
                ...outcome,
                filename,
                // Only an owner password the tool chose is news to the reader.
                ownerChosen: outcome.restricted && ownerPassword.length === 0,
            });
            toast.success(tToast("saved", { filename }));
            scrollToResult();
        } catch (caught) {
            logEvent("error", "protect_pdf.protect_threw", { error: describeError(caught) });
            setProblem("engine_failed");
            toast.error(tToast("failed"));
        } finally {
            setWorking(false);
        }
    }

    async function handleCopyOwner() {
        if (result === null) {
            return;
        }

        const copied = await copyText(result.ownerPassword);

        if (copied.ok) {
            toast.success(tToast("ownerCopied"));
        } else {
            toast.error(tToast("copyFailed"));
        }
    }

    const status: { tone: StatusTone; message: string } = (() => {
        if (problem !== null) {
            return { tone: "error", message: describeFailure(problem) };
        }

        if (reading !== null) {
            return { tone: "pending", message: t("reading", { name: reading }) };
        }

        if (working) {
            return { tone: "pending", message: t("statusWorking") };
        }

        if (result !== null) {
            return { tone: "success", message: t("statusSaved", { filename: result.filename }) };
        }

        if (file === null) {
            return { tone: "idle", message: t("statusIdle") };
        }

        if (locked) {
            return { tone: "warning", message: t("statusNeedsPassword") };
        }

        return { tone: "idle", message: t("statusReady") };
    })();

    const info = file?.info ?? null;
    const encrypted = info !== null && info.encrypted;
    const limit = algorithm === "aes256" ? AES256_PASSWORD_BYTES : AES128_PASSWORD_CHARACTERS;
    const used =
        algorithm === "aes256" ? new TextEncoder().encode(password).length : [...password].length;

    return (
        <Card className="[--card-spacing:--spacing(3)] sm:[--card-spacing:--spacing(6)]">
            <CardContent className="flex flex-col gap-4 sm:gap-6">
                <div className="flex min-w-0 flex-col gap-3">
                    <StepLabel step={1} htmlFor={inputId}>
                        {t("pdfLabel")}
                    </StepLabel>

                    {file === null ? (
                        <ImageDropzone
                            inputId={inputId}
                            title={
                                reading === null ? t("dropTitle") : t("reading", { name: reading })
                            }
                            hint={t("dropHint", { limit: byteLabel(MAX_PDF_BYTES) })}
                            accept=".pdf,application/pdf"
                            disabled={busy}
                            describedById={hintId}
                            icon={reading === null ? IconLock : IconLoader2}
                            onFiles={(files) => void handleFiles(files)}
                            className="min-h-40"
                        />
                    ) : (
                        <div className="bg-card/60 ring-border/70 flex min-w-0 flex-col gap-3 rounded-xl p-4 ring-1 ring-inset">
                            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
                                <p className="flex min-w-0 items-baseline gap-2">
                                    <span className="min-w-0 truncate text-[0.9375rem] font-semibold">
                                        {file.name}
                                    </span>
                                    <span className="text-muted-foreground shrink-0 text-[0.8125rem] tabular-nums">
                                        {byteLabel(file.size)}
                                    </span>
                                </p>
                                <span
                                    className={cn(
                                        "shrink-0 rounded-md px-2 py-1 font-mono text-[0.6875rem] font-semibold tracking-wide uppercase ring-1 ring-inset",
                                        alreadyProtected
                                            ? "text-brand-amber ring-brand-amber/50"
                                            : "text-muted-foreground ring-border",
                                    )}
                                >
                                    {encrypted
                                        ? t("protectedWith", {
                                              algorithm: tAlgorithms(info.algorithm),
                                          })
                                        : locked
                                          ? t("protectedWith", { algorithm: "…" })
                                          : t("notEncrypted")}
                                </span>
                            </div>

                            {encrypted && (
                                <div className="flex min-w-0 flex-col gap-1.5">
                                    <span className="text-muted-foreground text-[0.6875rem]">
                                        {t("allowedHeading")}
                                    </span>
                                    <ul className="flex flex-wrap gap-1.5">
                                        {PERMISSION_KEYS.map((key) => {
                                            const allowed = info.permissions[key];

                                            return (
                                                <li
                                                    key={key}
                                                    className={cn(
                                                        "ring-border/70 inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[0.625rem] font-medium tracking-wide uppercase ring-1 ring-inset",
                                                        allowed
                                                            ? "text-[var(--color-success)]"
                                                            : "text-destructive",
                                                    )}
                                                >
                                                    {allowed ? (
                                                        <IconCheck
                                                            className="size-3"
                                                            stroke={2.4}
                                                            aria-hidden="true"
                                                        />
                                                    ) : (
                                                        <IconX
                                                            className="size-3"
                                                            stroke={2.4}
                                                            aria-hidden="true"
                                                        />
                                                    )}
                                                    {tPermissions(key)}
                                                    <span className="sr-only">
                                                        {allowed ? t("allowed") : t("notAllowed")}
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                            )}

                            <ImageDropzone
                                inputId={inputId}
                                title={t("chooseAnother")}
                                hint={t("dropHint", { limit: byteLabel(MAX_PDF_BYTES) })}
                                accept=".pdf,application/pdf"
                                disabled={busy}
                                compact
                                describedById={hintId}
                                icon={IconLock}
                                onFiles={(files) => {
                                    setFile(null);
                                    void handleFiles(files);
                                }}
                            />
                        </div>
                    )}
                </div>

                {file !== null && (
                    <div className="flex min-w-0 flex-col gap-5">
                        <StepLabel step={2}>
                            {alreadyProtected ? t("newTitleProtected") : t("newTitlePlain")}
                        </StepLabel>

                        {locked && (
                            <div className="bg-muted/30 ring-border/70 flex min-w-0 flex-col gap-3 rounded-xl p-4 ring-1 ring-inset">
                                <h3 className="flex items-center gap-2 text-[0.875rem] font-medium">
                                    <IconLockOpen
                                        className="size-4"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                    {t("currentTitle")}
                                </h3>
                                <PasswordField
                                    inputRef={currentPasswordRef}
                                    label={t("currentLabel")}
                                    value={currentPassword}
                                    onChange={(next) => {
                                        setCurrentPassword(next);
                                        setUnlockError(null);
                                    }}
                                    autoComplete="current-password"
                                    disabled={busy}
                                    error={
                                        unlockError === null ? null : describeFailure(unlockError)
                                    }
                                    hint={t("currentHint")}
                                    onEnter={() => void handleUnlock()}
                                />
                                <div>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        disabled={busy || currentPassword.length === 0}
                                        onClick={() => void handleUnlock()}
                                        className="h-9 px-4"
                                    >
                                        {unlocking ? (
                                            <IconLoader2
                                                className="size-4 animate-spin"
                                                aria-hidden="true"
                                            />
                                        ) : (
                                            <IconLockOpen
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                        )}
                                        {unlocking ? t("unlocking") : t("unlock")}
                                    </Button>
                                </div>
                            </div>
                        )}

                        {file.openedWith !== null && (
                            <p className="text-muted-foreground text-[0.75rem]">{t("unlocked")}</p>
                        )}

                        <fieldset
                            disabled={locked || busy}
                            className={cn(
                                "flex min-w-0 flex-col gap-5 transition-opacity duration-200",
                                locked && "opacity-55",
                            )}
                        >
                            <div className="grid gap-4 sm:grid-cols-2">
                                <PasswordField
                                    inputRef={newPasswordRef}
                                    label={t("passwordLabel")}
                                    value={password}
                                    onChange={(next) => {
                                        setPassword(next);
                                        resetOutcome();
                                    }}
                                    autoComplete="new-password"
                                    error={
                                        passwordRefusal === null
                                            ? null
                                            : describeFailure(passwordRefusal)
                                    }
                                    hint={
                                        password.length > 0
                                            ? t(
                                                  algorithm === "aes256"
                                                      ? "countBytes"
                                                      : "countCharacters",
                                                  {
                                                      used: format.number(used),
                                                      max: format.number(limit),
                                                  },
                                              )
                                            : undefined
                                    }
                                />
                                <PasswordField
                                    label={t("confirmLabel")}
                                    value={confirm}
                                    onChange={(next) => {
                                        setConfirm(next);
                                        resetOutcome();
                                    }}
                                    autoComplete="new-password"
                                    error={confirmMismatch ? tErrors("mismatch") : null}
                                />
                            </div>

                            <div className="flex min-w-0 flex-col gap-1.5">
                                <span
                                    id={algorithmLabelId}
                                    className="text-muted-foreground text-xs leading-[1.3]"
                                >
                                    {t("encryptionLabel")}
                                </span>
                                <SegmentedControl<ProtectAlgorithm>
                                    labelId={algorithmLabelId}
                                    layoutId="protect-pdf-algorithm"
                                    value={algorithm}
                                    onChange={(next) => {
                                        setAlgorithm(next);
                                        resetOutcome();
                                    }}
                                    options={PROTECT_ALGORITHMS.map((value) => ({
                                        value,
                                        label: value === "aes256" ? t("encAes256") : t("encAes128"),
                                    }))}
                                />
                                <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                                    {algorithm === "aes256"
                                        ? t("encryptionHint256")
                                        : t("encryptionHint128")}
                                </p>
                            </div>

                            <OptionSwitch
                                label={t("restrictLabel")}
                                hint={t("restrictHint")}
                                checked={restrict}
                                onCheckedChange={(next) => {
                                    setRestrict(next);
                                    resetOutcome();
                                }}
                            />

                            {restrict && (
                                <div className="bg-muted/30 ring-border/70 flex min-w-0 flex-col gap-4 rounded-xl p-4 ring-1 ring-inset">
                                    <div className="grid gap-3 sm:grid-cols-2">
                                        {RESTRICTABLE.map((key) => (
                                            <OptionSwitch
                                                key={key}
                                                label={tPermissions(key)}
                                                hint=""
                                                checked={permissions[key]}
                                                disabled={
                                                    key === "printHighQuality" && !permissions.print
                                                }
                                                onCheckedChange={(allowed) =>
                                                    patchPermission(key, allowed)
                                                }
                                            />
                                        ))}
                                        <OptionSwitch
                                            label={tPermissions("accessibility")}
                                            hint={t("accessibilityLocked")}
                                            checked
                                            disabled
                                            onCheckedChange={() => undefined}
                                        />
                                    </div>

                                    <PasswordField
                                        label={t("ownerLabel")}
                                        value={ownerPassword}
                                        onChange={(next) => {
                                            setOwnerPassword(next);
                                            resetOutcome();
                                        }}
                                        autoComplete="new-password"
                                        placeholder={t("ownerPlaceholder")}
                                        error={
                                            ownerRefusal === null
                                                ? null
                                                : describeFailure(ownerRefusal)
                                        }
                                        hint={t("ownerHint")}
                                    />
                                </div>
                            )}
                        </fieldset>

                        <div ref={resultRef} className={cn(RESULT_TRAY, "scroll-mt-24")}>
                            <Button
                                type="button"
                                disabled={!ready || busy}
                                onClick={() => void handleProtect()}
                                className="h-11 w-full text-[0.9375rem]"
                            >
                                {working ? (
                                    <IconLoader2
                                        className="size-4 animate-spin"
                                        aria-hidden="true"
                                    />
                                ) : (
                                    <IconShieldLock
                                        className="size-4"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                )}
                                {working ? t("protecting") : t("protect")}
                            </Button>

                            {result !== null && (
                                <div className="bg-card ring-border/70 flex min-w-0 flex-col gap-2 rounded-lg p-3 ring-1 ring-inset">
                                    <p className="text-[0.875rem] font-medium">
                                        {t("resultTitle", { filename: result.filename })}
                                    </p>
                                    <p className="text-muted-foreground text-[0.75rem]">
                                        {t("resultDetail", {
                                            algorithm: tAlgorithms(result.algorithm),
                                        })}
                                    </p>

                                    {result.ownerChosen && (
                                        <div className="flex min-w-0 flex-col gap-1.5 pt-1">
                                            <span className="text-muted-foreground text-xs">
                                                {t("ownerShown")}
                                            </span>
                                            <div className="flex min-w-0 items-center gap-2">
                                                <code className="bg-muted min-w-0 flex-1 rounded-md px-2.5 py-2 font-mono text-[0.8125rem] break-all">
                                                    {result.ownerPassword}
                                                </code>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => void handleCopyOwner()}
                                                >
                                                    <IconClipboard
                                                        className="size-3.5"
                                                        stroke={1.8}
                                                        aria-hidden="true"
                                                    />
                                                    {t("copyOwner")}
                                                </Button>
                                            </div>
                                            <p className="text-destructive text-[0.6875rem] leading-[1.4]">
                                                {t("ownerWarning")}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            <StatusStrip id={hintId} tone={status.tone} message={status.message} />
                        </div>
                    </div>
                )}

                {file === null && (
                    <StatusStrip id={hintId} tone={status.tone} message={status.message} />
                )}

                <ToolNotes
                    notes={[
                        {
                            key: "local",
                            icon: IconLock,
                            title: t("noteLocalTitle"),
                            body: t("noteLocalBody"),
                        },
                        {
                            key: "keep",
                            icon: IconShieldLock,
                            title: t("noteKeepTitle"),
                            body: t("noteKeepBody"),
                        },
                        {
                            key: "check",
                            icon: IconCheck,
                            title: t("noteCheckTitle"),
                            body: t("noteCheckBody"),
                        },
                    ]}
                />

                <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                    {t("previewNote")}
                </p>
            </CardContent>
        </Card>
    );
}
