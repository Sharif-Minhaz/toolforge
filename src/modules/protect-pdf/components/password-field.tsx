"use client";

import { IconEye, IconEyeOff } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId, useState, type ReactNode, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** A password is a short identity field: one character past this is a paste accident, so the keystroke is refused. */
const PASSWORD_INPUT_CAP = 256;

type PasswordFieldProps = {
    readonly label: string;
    readonly value: string;
    readonly onChange: (value: string) => void;
    /** `new-password` for a password being chosen, `current-password` for one being typed to unlock. */
    readonly autoComplete: "new-password" | "current-password";
    readonly placeholder?: string;
    readonly disabled?: boolean;
    /** The complaint about this field, shown beside it. */
    readonly error?: string | null;
    /** What the field is for, and how long it may be. */
    readonly hint?: ReactNode;
    readonly onEnter?: () => void;
    /** For the owner to move focus here — after a PDF is read, or unlocked. */
    readonly inputRef?: Ref<HTMLInputElement>;
};

/**
 * A password input with a show/hide eye.
 *
 * The eye is a real toggle button, not decoration: `aria-pressed` and a label
 * that says what pressing it does. The field is never auto-corrected, auto-
 * capitalised or spell-checked — a password is typed exactly, and a browser
 * "fixing" it would write a different one into the file.
 */
export function PasswordField({
    label,
    value,
    onChange,
    autoComplete,
    placeholder,
    disabled = false,
    error = null,
    hint,
    onEnter,
    inputRef,
}: PasswordFieldProps) {
    const t = useTranslations("protectPdf.workbench");
    const inputId = useId();
    const messageId = useId();
    const [visible, setVisible] = useState(false);

    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={inputId} className="text-muted-foreground text-xs">
                <span className="leading-[1.3]">{label}</span>
            </Label>

            <div className="flex min-w-0 items-center gap-2">
                <Input
                    ref={inputRef}
                    id={inputId}
                    type={visible ? "text" : "password"}
                    value={value}
                    maxLength={PASSWORD_INPUT_CAP}
                    placeholder={placeholder}
                    disabled={disabled}
                    autoComplete={autoComplete}
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={error === null ? undefined : true}
                    aria-describedby={error !== null || hint !== undefined ? messageId : undefined}
                    onChange={(event) => onChange(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" && onEnter !== undefined) {
                            event.preventDefault();
                            onEnter();
                        }
                    }}
                    className="h-10 min-w-0 flex-1 font-mono"
                />
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-pressed={visible}
                    aria-label={visible ? t("hide") : t("show")}
                    disabled={disabled}
                    onClick={() => setVisible((current) => !current)}
                    className="size-10 shrink-0"
                >
                    {visible ? (
                        <IconEyeOff className="size-4" stroke={1.8} aria-hidden="true" />
                    ) : (
                        <IconEye className="size-4" stroke={1.8} aria-hidden="true" />
                    )}
                </Button>
            </div>

            {(error !== null || hint !== undefined) && (
                <p
                    id={messageId}
                    className={
                        error === null
                            ? "text-muted-foreground text-[0.6875rem] leading-[1.4]"
                            : "text-destructive text-[0.6875rem] leading-[1.4]"
                    }
                >
                    {error ?? hint}
                </p>
            )}
        </div>
    );
}
