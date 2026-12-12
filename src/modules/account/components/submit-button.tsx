"use client";

import { IconLoader2 } from "@tabler/icons-react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

/**
 * A submit button that reports its form as working.
 *
 * A Server Action that redirects off-site can take a second or two, and a button
 * that does not change in that time reads as a click that did nothing — and gets
 * pressed again. `useFormStatus` is what lets this be a leaf island: the form
 * around it stays a server-rendered element.
 */
export function SubmitButton({
    children,
    pendingLabel,
    variant = "default",
    disabled = false,
    className,
    name,
    value,
}: {
    children: React.ReactNode;
    pendingLabel: string;
    variant?: "default" | "outline" | "destructive" | "ghost";
    disabled?: boolean;
    className?: string;
    /** With `value`, lets one form carry two answers; only the pressed button spins. */
    name?: string;
    value?: string;
}) {
    const { pending, data } = useFormStatus();
    const pressed = pending && (name === undefined || data?.get(name) === value);

    return (
        <Button
            type="submit"
            variant={variant}
            name={name}
            value={value}
            disabled={disabled || pending}
            aria-busy={pressed}
            className={className}
        >
            {pressed ? (
                <>
                    <IconLoader2 className="animate-spin" aria-hidden="true" />
                    {pendingLabel}
                </>
            ) : (
                children
            )}
        </Button>
    );
}
