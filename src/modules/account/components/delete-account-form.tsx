"use client";

import { useId, useState } from "react";

import { deleteOwnAccount } from "../actions/account";
import { SubmitButton } from "./submit-button";

/**
 * Account deletion behind an explicit confirmation.
 *
 * The checkbox is a client-side convenience — the button stays off until it is
 * ticked — and not the safeguard: `deleteOwnAccount` refuses a form posted
 * without `confirm=yes` on its own, so a request that never ran this component
 * deletes nothing either.
 */
export function DeleteAccountForm({
    confirmLabel,
    buttonLabel,
    pendingLabel,
}: {
    confirmLabel: string;
    buttonLabel: string;
    pendingLabel: string;
}) {
    const checkboxId = useId();
    const [confirmed, setConfirmed] = useState(false);

    return (
        <form action={deleteOwnAccount} className="flex flex-col gap-3">
            <label htmlFor={checkboxId} className="flex items-center gap-2 text-[0.875rem]">
                <input
                    id={checkboxId}
                    type="checkbox"
                    name="confirm"
                    value="yes"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                    className="accent-destructive size-4"
                />
                {confirmLabel}
            </label>

            <SubmitButton
                variant="destructive"
                disabled={!confirmed}
                pendingLabel={pendingLabel}
                className="w-fit"
            >
                {buttonLabel}
            </SubmitButton>
        </form>
    );
}
