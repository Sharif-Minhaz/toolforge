"use client";

import {
    IconLayoutSidebarLeftCollapse,
    IconLayoutSidebarLeftExpand,
    IconMenu2,
    IconSearch,
    IconX,
} from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
    type TouchEvent,
} from "react";

import { ToolForgeMark, ToolForgeWordmark } from "@/components/brand/toolforge-mark";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { recordRecentTool } from "@/modules/preferences/components/use-recent-tools";
import { readSidebarCollapsed, writeSidebarCollapsed } from "@/modules/preferences/domain/sidebar";
import { OAUTH_PREFIX } from "@/modules/account/domain/constants";
import { UNLOCK_PREFIX } from "@/modules/short-links/domain/constants";
import { BackToTop } from "./back-to-top";
import { LocaleSwitcher } from "./locale-switcher";
import type { LocalizedTool } from "@/modules/tools/types";
import { RepoLink } from "./repo-link";
import { SidebarNav } from "./sidebar-nav";
import { ThemeToggle } from "./theme-toggle";

/** Matches the CSS transition below so the rail and the content move as one. */
const SHELL_EASING = "transition-[width,padding] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]";
const SWIPE_CLOSE_THRESHOLD = 72;

/** Borderless 40px targets: the bar is 48px tall and belongs to the page under it. */
const MOBILE_BAR_BUTTON =
    "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring grid size-10 shrink-0 place-items-center rounded-xl transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none";

/**
 * Routes that render without the application chrome.
 *
 * `/unlock/<slug>` is not a page of this app — it belongs to whoever created
 * the link, and the visitor arrived by following one. A rail full of tools they
 * never asked for is noise in front of the single thing they came to do, so the
 * gate gets the whole viewport and nothing to wander off into.
 *
 * `/oauth/consent` is the same case: an app sent the visitor here to answer one
 * question, and the answer should not compete with a rail of tools.
 */
const STANDALONE_PREFIXES: readonly string[] = [UNLOCK_PREFIX, OAUTH_PREFIX];

function isStandalonePath(pathname: string): boolean {
    return STANDALONE_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
}

// `<html data-sidebar>` is the store: the boot script seeds it before paint and
// `globals.css` sizes the rail from it, so only the rail's contents wait for
// hydration. The server snapshot is "expanded" because the page is prerendered.
const sidebarListeners = new Set<() => void>();

function subscribeSidebar(listener: () => void): () => void {
    sidebarListeners.add(listener);

    return () => sidebarListeners.delete(listener);
}

function setSidebarCollapsed(next: boolean): void {
    writeSidebarCollapsed(next);
    sidebarListeners.forEach((listener) => listener());
}

const expandedOnServer = () => false;

type ShellFrameProps = {
    tools: readonly LocalizedTool[];
    children: ReactNode;
};

export function ShellFrame({ tools, children }: ShellFrameProps) {
    const t = useTranslations("nav");
    const tCommon = useTranslations("common");

    const collapsed = useSyncExternalStore(
        subscribeSidebar,
        readSidebarCollapsed,
        expandedOnServer,
    );
    const [mobileOpen, setMobileOpen] = useState(false);
    // Which control opened the drawer: the search button lands in its field,
    // the menu button leaves the phone's keyboard down.
    const [mobileSearch, setMobileSearch] = useState(false);
    const searchRef = useRef<HTMLInputElement>(null);
    const focusSearchOnExpand = useRef(false);

    // The rail state lives on `<html>` rather than in the chrome below, so
    // stepping through a standalone route and back does not quietly expand a
    // rail the reader had collapsed.
    const pathname = usePathname();
    const standalone = isStandalonePath(pathname);

    const setCollapsedState = useCallback((next: boolean) => setSidebarCollapsed(next), []);

    const requestSearchFocus = useCallback(() => {
        if (!collapsed) {
            searchRef.current?.focus();

            return;
        }

        // The input only exists once the rail is expanded, so the focus is
        // deferred to the effect below rather than fired from here.
        focusSearchOnExpand.current = true;
        setCollapsedState(false);
    }, [collapsed, setCollapsedState]);

    function openMobileNav(search: boolean) {
        setMobileSearch(search);
        setMobileOpen(true);
    }

    useEffect(() => {
        if (collapsed || !focusSearchOnExpand.current) {
            return;
        }

        focusSearchOnExpand.current = false;
        searchRef.current?.focus();
    }, [collapsed]);

    // Recorded here rather than in `SidebarNav`, which mounts twice (rail and
    // drawer); a visit from the overview grid or a shared link counts too.
    useEffect(() => {
        const visited = tools.find(
            (tool) =>
                tool.href === pathname && tool.isSection !== true && tool.status === "available",
        );

        if (visited) {
            recordRecentTool(visited.id);
        }
    }, [pathname, tools]);

    useEffect(() => {
        // No rail and no search box to reach, so the browser keeps its own
        // Ctrl+B. Hijacking a shortcut on a page that shows none of our chrome
        // would be taking something and giving nothing back.
        if (standalone) {
            return;
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (!event.metaKey && !event.ctrlKey) {
                return;
            }

            const key = event.key.toLowerCase();

            if (key === "k") {
                event.preventDefault();
                requestSearchFocus();
            } else if (key === "b") {
                event.preventDefault();
                setCollapsedState(!collapsed);
            }
        }

        window.addEventListener("keydown", handleKeyDown);

        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [collapsed, requestSearchFocus, setCollapsedState, standalone]);

    if (standalone) {
        return (
            <div className="relative isolate">
                <main
                    id="main-content"
                    className="flex min-h-dvh w-full flex-col items-center justify-center px-4 py-10 sm:px-6"
                >
                    {children}
                </main>
            </div>
        );
    }

    return (
        <div className="group/shell relative isolate min-h-dvh" data-collapsed={collapsed}>
            <a
                href="#main-content"
                className="bg-primary text-primary-foreground sr-only rounded-lg px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-100"
            >
                {tCommon("skipToContent")}
            </a>

            {/* ------------------------------------------------ desktop rail */}
            <aside
                className={cn(
                    "fixed inset-y-0 left-0 z-40 hidden w-[calc(var(--sidebar-w)+1.5rem)] p-3 lg:block",
                    SHELL_EASING,
                )}
            >
                <div className="bg-sidebar ring-sidebar-border flex h-full flex-col overflow-hidden rounded-2xl ring-1">
                    <div
                        className={cn(
                            "flex gap-2 px-3 pt-3 pb-1",
                            collapsed ? "flex-col items-center gap-1.5" : "items-center",
                        )}
                    >
                        {/* The mark is decorative and the wordmark disappears in
                            the collapsed rail, so the name lives on the link. */}
                        <Link
                            href="/"
                            aria-label={t("home")}
                            className={cn(
                                "focus-visible:ring-ring flex min-w-0 items-center gap-2 rounded-lg outline-none focus-visible:ring-2",
                                !collapsed && "flex-1",
                            )}
                        >
                            <ToolForgeMark />
                            {!collapsed && (
                                <span className="min-w-0 truncate">
                                    <ToolForgeWordmark />
                                </span>
                            )}
                        </Link>
                        {/* Stays visible in both states — a hover-only control would
                            strand keyboard and touch users in the collapsed rail. */}
                        <button
                            type="button"
                            onClick={() => setCollapsedState(!collapsed)}
                            aria-label={collapsed ? t("expand") : t("collapse")}
                            aria-expanded={!collapsed}
                            className="text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-ring grid size-7 shrink-0 place-items-center rounded-lg transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none"
                        >
                            {collapsed ? (
                                <IconLayoutSidebarLeftExpand
                                    className="size-4"
                                    stroke={1.8}
                                    aria-hidden="true"
                                />
                            ) : (
                                <IconLayoutSidebarLeftCollapse
                                    className="size-4"
                                    stroke={1.8}
                                    aria-hidden="true"
                                />
                            )}
                        </button>
                    </div>

                    <SidebarNav
                        tools={tools}
                        collapsed={collapsed}
                        layoutIdPrefix="desktop"
                        searchRef={searchRef}
                        onSearchFocusRequest={requestSearchFocus}
                    />

                    <div className="border-sidebar-border flex items-center justify-between gap-2 border-t px-3 py-2.5 group-data-[collapsed=true]/shell:flex-col group-data-[collapsed=true]/shell:gap-1.5">
                        <ThemeToggle
                            layoutIdPrefix="desktop"
                            className="group-data-[collapsed=true]/shell:flex-col"
                        />
                        <div className="flex items-center gap-1.5 group-data-[collapsed=true]/shell:flex-col">
                            <RepoLink />
                            <LocaleSwitcher />
                        </div>
                    </div>
                </div>
            </aside>

            {/* ------------------------------------------------- mobile chrome */}
            {/* Solid, not blurred: a backdrop filter on a sticky bar repaints every scroll frame on a phone. */}
            <header className="border-border/70 bg-background sticky top-0 z-30 flex h-12 items-center gap-1.5 border-b px-2 sm:px-5 lg:hidden">
                <button
                    type="button"
                    onClick={() => openMobileNav(false)}
                    aria-label={t("openMenu")}
                    className={MOBILE_BAR_BUTTON}
                >
                    <IconMenu2 className="size-5" stroke={1.8} aria-hidden="true" />
                </button>
                <Link
                    href="/"
                    aria-label={t("home")}
                    className="focus-visible:ring-ring flex min-w-0 items-center gap-2 rounded-lg outline-none focus-visible:ring-2"
                >
                    <ToolForgeMark className="size-7" />
                    <ToolForgeWordmark />
                </Link>
                {/* Finding another tool is what this bar is for; the theme
                    switch lives in the drawer. */}
                <button
                    type="button"
                    onClick={() => openMobileNav(true)}
                    aria-label={t("searchLabel")}
                    className={cn(MOBILE_BAR_BUTTON, "ml-auto")}
                >
                    <IconSearch className="size-5" stroke={1.8} aria-hidden="true" />
                </button>
            </header>

            <MobileNavDrawer
                open={mobileOpen}
                onOpenChange={setMobileOpen}
                focusSearch={mobileSearch}
                tools={tools}
            />

            {/* -------------------------------------------------------- content */}
            <div className={cn("lg:pl-[calc(var(--sidebar-w)+1.5rem)]", SHELL_EASING)}>
                <main
                    id="main-content"
                    // Focusable from script only, so BackToTop can return focus here.
                    tabIndex={-1}
                    className="mx-auto w-full max-w-296 px-3 pt-3 pb-20 outline-none sm:px-6 sm:pt-6 sm:pb-24 lg:px-10 lg:pt-10"
                >
                    {children}
                </main>
            </div>

            <BackToTop />
        </div>
    );
}

type MobileNavDrawerProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Opened from the search button, so the caret goes to the field. */
    focusSearch: boolean;
    tools: readonly LocalizedTool[];
};

function MobileNavDrawer({ open, onOpenChange, focusSearch, tools }: MobileNavDrawerProps) {
    const t = useTranslations("nav");
    const searchRef = useRef<HTMLInputElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    const dragStart = useRef<{ x: number; y: number } | null>(null);
    const [dragOffset, setDragOffset] = useState(0);

    function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
        const touch = event.touches[0];
        dragStart.current = { x: touch.clientX, y: touch.clientY };
    }

    function handleTouchMove(event: TouchEvent<HTMLDivElement>) {
        if (!dragStart.current) {
            return;
        }

        const touch = event.touches[0];
        const deltaX = touch.clientX - dragStart.current.x;
        const deltaY = touch.clientY - dragStart.current.y;

        // Only take over once the gesture is clearly horizontal and leftward,
        // so vertical scrolling inside the list keeps working.
        if (deltaX < 0 && Math.abs(deltaX) > Math.abs(deltaY)) {
            setDragOffset(deltaX);
        }
    }

    function handleTouchEnd() {
        if (dragOffset < -SWIPE_CLOSE_THRESHOLD) {
            onOpenChange(false);
        }

        dragStart.current = null;
        setDragOffset(0);
    }

    return (
        <Sheet
            open={open}
            onOpenChange={(next) => {
                setDragOffset(0);
                onOpenChange(next);
            }}
        >
            <SheetContent
                side="left"
                showCloseButton={false}
                initialFocus={focusSearch ? searchRef : closeRef}
                className="bg-sidebar border-r-0 p-0 data-[side=left]:w-76 data-[side=left]:max-w-full data-[side=left]:sm:max-w-76"
            >
                <SheetTitle className="sr-only">{t("menuTitle")}</SheetTitle>
                <SheetDescription className="sr-only">{t("menuDescription")}</SheetDescription>

                <div
                    className="group/shell relative flex h-full flex-col"
                    data-collapsed={false}
                    // Rows in `SidebarNav` read this for finger-sized heights.
                    data-touch=""
                    style={{
                        transform: `translateX(${dragOffset}px)`,
                        transition:
                            dragOffset === 0
                                ? "transform 220ms cubic-bezier(0.32,0.72,0,1)"
                                : "none",
                    }}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onTouchCancel={handleTouchEnd}
                >
                    <div className="flex h-12 shrink-0 items-center gap-2 pr-1.5 pl-3">
                        <ToolForgeMark className="size-7" />
                        <ToolForgeWordmark />
                        {/* At 320px the drawer covers all but a sliver of the
                            page, so tapping outside is not a way out. */}
                        <button
                            ref={closeRef}
                            type="button"
                            onClick={() => onOpenChange(false)}
                            aria-label={t("closeMenu")}
                            className={cn(MOBILE_BAR_BUTTON, "ml-auto")}
                        >
                            <IconX className="size-5" stroke={1.8} aria-hidden="true" />
                        </button>
                    </div>

                    <SidebarNav
                        tools={tools}
                        collapsed={false}
                        layoutIdPrefix="mobile"
                        searchRef={searchRef}
                        onNavigate={() => onOpenChange(false)}
                    />

                    <div className="border-sidebar-border flex items-center justify-between gap-2 border-t px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                        <ThemeToggle
                            layoutIdPrefix="mobile-drawer"
                            className="[&_[role=radio]]:size-8"
                        />
                        <div className="flex items-center gap-1.5">
                            <RepoLink />
                            <LocaleSwitcher />
                        </div>
                    </div>

                    <span
                        aria-hidden="true"
                        className="bg-border/80 absolute inset-y-0 right-0 my-auto h-16 w-1 rounded-full"
                    />
                </div>
            </SheetContent>
        </Sheet>
    );
}
