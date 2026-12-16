import { Skeleton } from "@/components/ui/skeleton";

/**
 * The workbench while it waits: the fallback for the request-time half of
 * the page, and the matching block in `loading.tsx`. The expression, its
 * fields and the presets, the folded options, then the runs tray.
 */
export function CronWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-6 sm:p-6"
        >
            <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-5 w-28" />
                    <Skeleton className="h-12 w-full rounded-xl" />
                    <Skeleton className="h-3.5 w-56" />
                </div>

                <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                    {Array.from({ length: 5 }, (_, index) => (
                        <Skeleton key={index} className="h-20 w-full rounded-xl" />
                    ))}
                </div>

                <div className="flex flex-wrap gap-1">
                    {Array.from({ length: 8 }, (_, index) => (
                        <Skeleton key={index} className="h-7 w-24 rounded-lg" />
                    ))}
                </div>
            </div>

            <Skeleton className="h-5 w-24" />

            <div className="bg-muted/40 ring-border flex flex-col gap-3 rounded-xl p-3 ring-1 ring-inset sm:p-4">
                <div className="flex min-h-7 items-center justify-between gap-2">
                    <Skeleton className="h-5 w-28" />
                    <Skeleton className="h-7 w-32 rounded-lg" />
                </div>

                <Skeleton className="h-16 w-full rounded-lg" />

                <div className="flex flex-col gap-1.5">
                    {Array.from({ length: 5 }, (_, index) => (
                        <Skeleton key={index} className="h-14 w-full rounded-xl" />
                    ))}
                </div>
            </div>
        </div>
    );
}
