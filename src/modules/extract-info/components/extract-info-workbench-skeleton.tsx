import { Skeleton } from "@/components/ui/skeleton";

/**
 * The card while it waits: the fallback for the request-time half of the page,
 * and the matching block in `loading.tsx`. The text box, the document drop row
 * and the switch on the left; the download buttons and three result cards in
 * the tray on the right, from `lg` up.
 */
export function ExtractInfoWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-6 sm:p-6"
        >
            <div className="grid gap-4 lg:grid-cols-2">
                <div className="flex flex-col gap-3">
                    <div className="flex min-h-7 items-center justify-between gap-2 max-sm:flex-col max-sm:items-start">
                        <Skeleton className="h-5 w-32" />
                        <div className="flex gap-1.5">
                            <Skeleton className="h-7 w-20 rounded-lg" />
                            <Skeleton className="size-7 rounded-lg" />
                        </div>
                    </div>
                    <Skeleton className="h-48 w-full rounded-xl" />
                    <Skeleton className="h-3.5 w-56" />
                    <Skeleton className="h-14 w-full rounded-xl" />
                    <div className="flex items-center justify-between gap-3">
                        <Skeleton className="h-5 w-44" />
                        <Skeleton className="h-5 w-9 rounded-full" />
                    </div>
                </div>

                <div className="bg-muted/40 ring-border flex flex-col gap-3 rounded-xl p-3 ring-1 ring-inset sm:p-4">
                    <div className="flex min-h-7 items-center justify-between gap-2 max-sm:flex-col max-sm:items-start">
                        <Skeleton className="h-5 w-20" />
                        <div className="flex gap-1.5">
                            <Skeleton className="h-7 w-16 rounded-lg" />
                            <Skeleton className="h-7 w-16 rounded-lg" />
                        </div>
                    </div>
                    {Array.from({ length: 3 }, (_, index) => (
                        <Skeleton key={index} className="h-28 w-full rounded-xl" />
                    ))}
                    <Skeleton className="h-3.5 w-52" />
                </div>
            </div>
        </div>
    );
}
