import { IconArrowUpRight } from "@tabler/icons-react";
import { getTranslations } from "next-intl/server";
import Image from "next/image";

import { staggerDelay } from "@/components/motion/motion-tokens";
import { Reveal } from "@/components/motion/reveal";
import { cn } from "@/lib/utils";
import { KEYCAP_ICON } from "@/modules/tools/components/tool-accent";

import {
    DISCORD_INSTALL_URL,
    MICROSOFT_STORE_URL,
    TELEGRAM_BOT_URL,
    VSCODE_MARKETPLACE_URL,
} from "../domain/channels";
import { InstallChannelAction } from "./install-channel-action";

const CARD =
    "group/channel bg-background/70 ring-border/70 relative flex h-full flex-col gap-2.5 sm:gap-4 overflow-hidden rounded-2xl p-3.5 sm:p-5 ring-1 ring-inset";

/*
 * The logos are each platform's own mark, in its own colours, from
 * `gilbarbara/logos` (CC0); the web app's is the icon it installs with.
 */

/** The five places ToolForge runs besides this tab. */
export async function Channels() {
    const t = await getTranslations("overview.channels");

    const channels = [
        {
            key: "pwa",
            href: null,
            name: t("pwa.name"),
            platform: t("pwa.platform"),
            description: t("pwa.description"),
            action: null,
            logo: "/icon-192.png",
        },
        {
            key: "store",
            href: MICROSOFT_STORE_URL,
            name: t("store.name"),
            platform: t("store.platform"),
            description: t("store.description"),
            action: t("store.action"),
            logo: "/brands/microsoft.svg",
        },
        {
            key: "vscode",
            href: VSCODE_MARKETPLACE_URL,
            name: t("vscode.name"),
            platform: t("vscode.platform"),
            description: t("vscode.description"),
            action: t("vscode.action"),
            logo: "/brands/vscode.svg",
        },
        {
            key: "telegram",
            href: TELEGRAM_BOT_URL,
            name: t("telegram.name"),
            platform: t("telegram.platform"),
            description: t("telegram.description"),
            action: t("telegram.action"),
            logo: "/brands/telegram.svg",
        },
        {
            key: "discord",
            href: DISCORD_INSTALL_URL,
            name: t("discord.name"),
            platform: t("discord.platform"),
            description: t("discord.description"),
            action: t("discord.action"),
            logo: "/brands/discord.svg",
        },
    ];

    return (
        <section
            aria-labelledby="channels-title"
            className="bg-card/60 ring-border/70 relative isolate overflow-hidden rounded-3xl ring-1 ring-inset"
        >
            {/* Still, and from `md` only: a blurred layer is costly on a phone. */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 -z-10 hidden md:block"
            >
                <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(90%_80%_at_100%_0%,#000,transparent_70%)] [--grid-size:2.5rem]" />
                <div className="absolute -top-28 -right-20 size-80 rounded-full bg-[radial-gradient(circle,var(--brand-violet),transparent_65%)] opacity-15 blur-3xl" />
                <div className="absolute -bottom-32 -left-20 size-80 rounded-full bg-[radial-gradient(circle,var(--brand-cyan),transparent_65%)] opacity-12 blur-3xl" />
            </div>

            <div className="flex flex-col gap-4 px-3 py-5 sm:gap-7 sm:px-10 sm:py-11">
                <Reveal className="flex flex-col gap-2">
                    <h2
                        id="channels-title"
                        className="text-xl font-semibold tracking-tight sm:text-3xl"
                    >
                        {t("title")}
                    </h2>
                    <p className="text-muted-foreground text-sm leading-6 sm:text-[0.9375rem] sm:leading-7">
                        {t("description")}
                    </p>
                </Reveal>

                <ul className="grid gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-6">
                    {channels.map((channel, index) => {
                        const body = (
                            <>
                                <span className="flex items-center gap-3.5">
                                    <span
                                        className={cn(
                                            KEYCAP_ICON,
                                            "size-10 shrink-0 transition-transform duration-200 group-hover/channel:-translate-y-0.5 sm:size-12",
                                        )}
                                    >
                                        {/* The name is beside it, so the mark is decoration. */}
                                        <Image
                                            src={channel.logo}
                                            alt=""
                                            width={28}
                                            height={28}
                                            className="size-6 object-contain sm:size-7"
                                        />
                                    </span>
                                    <span className="flex min-w-0 flex-col gap-0.5">
                                        <span className="text-base font-semibold tracking-tight">
                                            {channel.name}
                                        </span>
                                        <span className="text-muted-foreground text-[0.6875rem] font-semibold tracking-[0.09em] uppercase">
                                            {channel.platform}
                                        </span>
                                    </span>
                                </span>
                                <span className="text-muted-foreground text-[0.8125rem] leading-relaxed">
                                    {channel.description}
                                </span>
                            </>
                        );

                        return (
                            <Reveal
                                key={channel.key}
                                as="li"
                                delay={staggerDelay(index)}
                                // Two wide cards over three, and no orphan in two columns.
                                className={cn(
                                    "h-full",
                                    index < 2 ? "lg:col-span-3" : "lg:col-span-2",
                                    index === channels.length - 1 && "sm:max-lg:col-span-2",
                                )}
                            >
                                {channel.href === null ? (
                                    <div className={CARD}>
                                        {body}
                                        <div className="mt-auto">
                                            <InstallChannelAction />
                                        </div>
                                    </div>
                                ) : (
                                    <a
                                        href={channel.href}
                                        target="_blank"
                                        rel="noreferrer noopener"
                                        className={cn(
                                            CARD,
                                            "hover:ring-primary/45 focus-visible:ring-ring transition duration-200 focus-visible:ring-2 focus-visible:outline-none",
                                        )}
                                    >
                                        {body}
                                        <span className="text-primary mt-auto inline-flex h-9 items-center gap-1.5 text-sm font-medium">
                                            {channel.action}
                                            <IconArrowUpRight
                                                className="size-4 transition-transform duration-200 group-hover/channel:translate-x-0.5 group-hover/channel:-translate-y-0.5"
                                                stroke={1.9}
                                                aria-hidden="true"
                                            />
                                        </span>
                                    </a>
                                )}
                            </Reveal>
                        );
                    })}
                </ul>
            </div>
        </section>
    );
}
