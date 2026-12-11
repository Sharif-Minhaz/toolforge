import { IconArrowLeft } from "@tabler/icons-react";
import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { FONT_VARIABLES } from "@/components/layout/fonts";
import { cn } from "@/lib/utils";
import bn from "@/messages/bn.json";
import en from "@/messages/en.json";
import { THEME_BOOT_SCRIPT } from "@/modules/preferences/domain/theme";
import "./globals.css";

/**
 * The 404 for every URL no route matches, sent with a real 404 status.
 *
 * Unmatched URLs used to land in `[locale]/[...missing]`, whose `notFound()`
 * arrives after the streamed shell has committed a 200 — a soft 404 for every
 * mistyped address, and a 200 HTML page for any program probing a path it
 * reads by status. Here the router decides before anything renders, which is
 * the only point at which a 404 can still be sent.
 *
 * The cost is the shell: this document bypasses every layout, so there is no
 * sidebar and no providers. And since it is decided before the request is
 * read, it cannot know the reader's language cookie — so it says it in both,
 * straight from the two catalogues rather than in copied strings.
 *
 * `noindex` is injected by Next for a 404, so no robots metadata is set here.
 */

export const metadata: Metadata = {
    title: `404 · ${en.notFound.title}`,
};

export default function GlobalNotFound() {
    return (
        <html lang="en" suppressHydrationWarning className={`${FONT_VARIABLES} h-full antialiased`}>
            <body className="bg-background text-foreground min-h-full" suppressHydrationWarning>
                {/* First in `<body>`, for the reason the locale layout gives. */}
                <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
                <main className="flex min-h-dvh flex-col items-center justify-center gap-8 px-6 py-16 text-center">
                    <p className="text-primary font-mono text-sm font-medium tabular-nums">404</p>
                    <div className="flex max-w-md flex-col gap-3">
                        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                            {en.notFound.title}
                        </h1>
                        <p className="text-muted-foreground text-[0.9375rem] leading-7">
                            {en.notFound.description}
                        </p>
                    </div>
                    <div lang="bn" className="flex max-w-md flex-col gap-3">
                        <p className="text-xl font-semibold tracking-tight sm:text-2xl">
                            {bn.notFound.title}
                        </p>
                        <p className="text-muted-foreground text-[0.9375rem] leading-7">
                            {bn.notFound.description}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                        <Link href="/" className={cn(buttonVariants(), "h-10 px-4")}>
                            <IconArrowLeft className="size-4" stroke={1.9} aria-hidden="true" />
                            {en.notFound.cta}
                        </Link>
                        <Link
                            href="/"
                            lang="bn"
                            className={cn(buttonVariants({ variant: "outline" }), "h-10 px-4")}
                        >
                            {bn.notFound.cta}
                        </Link>
                    </div>
                </main>
            </body>
        </html>
    );
}
