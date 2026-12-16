import { Skeleton } from "@/components/ui/skeleton";

/**
 * The converter card while it waits: the fallback for the request-time half of
 * the page, and the matching block in `loading.tsx`. The direction switch and
 * its hint on top, then input beside result from `lg` up, then the player:
 * its toolbar, the lamp, and the lamp's hint.
 */
export function MorseWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-6 sm:p-6"
        >
            <div className="flex flex-col gap-2">
                <Skeleton className="h-3.5 w-14" />
                <div className="flex flex-col gap-2 sm:flex-row">
                    <Skeleton className="h-12 w-full flex-1 rounded-xl" />
                    <Skeleton className="h-10 w-24 rounded-lg" />
                </div>
                <Skeleton className="h-3.5 w-full max-w-lg" />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                <div className="flex flex-col gap-3">
                    <div className="flex min-h-7 items-center justify-between gap-2 max-sm:flex-col max-sm:items-start">
                        <Skeleton className="h-5 w-16" />
                        <div className="flex gap-1.5">
                            <Skeleton className="h-7 w-20 rounded-lg" />
                            <Skeleton className="size-7 rounded-lg" />
                        </div>
                    </div>
                    <Skeleton className="h-40 w-full rounded-xl" />
                    <Skeleton className="h-3.5 w-56" />
                </div>

                <div className="bg-muted/40 ring-border flex flex-col gap-3 rounded-xl p-3 ring-1 ring-inset sm:p-4">
                    <div className="flex min-h-7 items-center justify-between gap-2 max-sm:flex-col max-sm:items-start">
                        <Skeleton className="h-5 w-16" />
                        <div className="flex gap-1.5">
                            <Skeleton className="h-7 w-20 rounded-lg" />
                            <Skeleton className="h-7 w-24 rounded-lg" />
                        </div>
                    </div>
                    <Skeleton className="h-40 w-full rounded-lg" />
                    <Skeleton className="h-3.5 w-52" />
                </div>
            </div>

            <div className="flex flex-col gap-3">
                <Skeleton className="h-5 w-28" />
                <div className="flex flex-wrap gap-2">
                    <Skeleton className="h-9 w-20 rounded-lg" />
                    <Skeleton className="h-9 w-20 rounded-lg" />
                    <Skeleton className="h-9 w-24 rounded-lg" />
                    <Skeleton className="h-9 w-20 rounded-lg" />
                    <Skeleton className="h-9 w-20 rounded-lg" />
                    <Skeleton className="h-9 w-24 rounded-lg" />
                    <Skeleton className="h-9 w-32 rounded-lg" />
                    <Skeleton className="h-9 w-28 rounded-lg" />
                    <Skeleton className="h-9 w-36 rounded-lg" />
                </div>
                <Skeleton className="h-3.5 w-full max-w-md" />
                <Skeleton className="h-44 w-full rounded-xl sm:h-52" />
                <Skeleton className="h-3.5 w-full max-w-xl" />
            </div>
        </div>
    );
}
