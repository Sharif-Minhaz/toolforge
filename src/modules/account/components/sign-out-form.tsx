import { signOut } from "../actions/session";

/** A link-shaped button, because what it does is leave, not act. */
export function SignOutForm({ next, label }: { next: string; label: string }) {
    return (
        <form action={signOut} className="inline">
            <input type="hidden" name="next" value={next} />
            <button
                type="submit"
                className="text-primary hover:text-primary/80 focus-visible:ring-ring rounded text-[0.8125rem] font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
                {label}
            </button>
        </form>
    );
}
