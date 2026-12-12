import { getTranslations } from "next-intl/server";

import type { AccountNotice } from "../domain/consent";

/**
 * What went wrong on the way back from a form, in words.
 *
 * `role="alert"` so a screen reader announces it on arrival, since the page was
 * reloaded by a redirect and nothing else tells the reader something happened.
 */
export async function AccountNoticeBanner({ notice }: { notice: AccountNotice }) {
    const t = await getTranslations("account.notices");

    return (
        <p
            role="alert"
            className="bg-destructive/10 text-destructive rounded-xl px-4 py-3 text-[0.8125rem] leading-relaxed"
        >
            {t(notice)}
        </p>
    );
}
