"use client";

import { IconLoader2, IconSparkles } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { TurnstileWidget } from "@/modules/tools/components/turnstile-widget";
import { AI_TURNSTILE_ACTION } from "../domain/constants";

type AiReadButtonProps = {
    readonly siteKey: string;
    readonly disabled: boolean;
    readonly busy: boolean;
    /** Resolves when the token is spent, whatever came of it. */
    readonly onRead: (token: string) => Promise<void>;
};

/**
 * The second way to fill an empty transcript: the writing goes to a vision model.
 * The check under it belongs to this button alone, so it is only fetched from
 * Cloudflare once there is a photo it could be pressed for.
 */
export function AiReadButton({ siteKey, disabled, busy, onRead }: AiReadButtonProps) {
    const t = useTranslations("handwritingGenerator.photo");
    const hintId = useId();
    const [token, setToken] = useState<string | null>(null);
    const [checkFailed, setCheckFailed] = useState(false);
    const [resetSignal, setResetSignal] = useState(0);

    async function handlePress() {
        if (token === null) {
            return;
        }

        const spent = token;

        setToken(null);

        try {
            await onRead(spent);
        } finally {
            // A token works once, so every attempt draws a fresh one.
            setResetSignal((current) => current + 1);
        }
    }

    return (
        <div className="flex min-w-0 flex-col items-start gap-2">
            <Button
                type="button"
                variant="outline"
                disabled={disabled || busy || token === null}
                aria-describedby={hintId}
                onClick={() => void handlePress()}
                className="h-9 px-3.5"
            >
                {busy ? (
                    <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                    <IconSparkles className="size-4" stroke={1.8} aria-hidden="true" />
                )}
                {t("aiRead")}
            </Button>
            <p id={hintId} className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                {t(checkFailed ? "aiCheckFailed" : "aiHint")}
            </p>
            {/* Holds the widget's height, so nothing jumps when its script arrives. */}
            <div className="min-h-16 w-full max-w-82 min-w-0">
                <TurnstileWidget
                    siteKey={siteKey}
                    action={AI_TURNSTILE_ACTION}
                    resetSignal={resetSignal}
                    onVerify={(verified) => {
                        setCheckFailed(false);
                        setToken(verified);
                    }}
                    onExpire={() => setToken(null)}
                    onError={() => {
                        setCheckFailed(true);
                        setToken(null);
                    }}
                />
            </div>
        </div>
    );
}
