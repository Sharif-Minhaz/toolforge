import { IconBrandGoogle } from "@tabler/icons-react";

import { startSignIn } from "../actions/session";
import { SubmitButton } from "./submit-button";

/**
 * The one way in. A form posting to a Server Action, so the button works before
 * any script has loaded and the destination travels in a hidden field that
 * `safeNextPath` reduces to a known page on the way through.
 */
export function GoogleSignInForm({
    next,
    label,
    pendingLabel,
}: {
    next: string;
    label: string;
    pendingLabel: string;
}) {
    return (
        <form action={startSignIn}>
            <input type="hidden" name="next" value={next} />
            <SubmitButton pendingLabel={pendingLabel} className="w-full sm:w-auto">
                <IconBrandGoogle aria-hidden="true" />
                {label}
            </SubmitButton>
        </form>
    );
}
