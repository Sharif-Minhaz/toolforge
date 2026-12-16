import { Skeleton } from "@/components/ui/skeleton";

/**
 * The workbench while it waits: the picture intake on the left; on the right the
 * colour count and format row, the proportional strip, the swatch grid and the
 * CSS block, from `lg` up.
 */
export function ColorExtractorWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6"
        >
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-3">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="min-h-36 w-full rounded-xl sm:min-h-64" />
                    <Skeleton className="h-8 w-full rounded-lg" />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <Skeleton className="h-4 w-20" />
                    <div className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-3.5 w-16" />
                            <Skeleton className="h-5 w-full" />
                        </div>
                        <Skeleton className="h-8 w-40 rounded-xl" />
                    </div>
                    <Skeleton className="h-14 w-full rounded-lg" />
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                        {Array.from({ length: 8 }, (_, index) => (
                            <Skeleton key={index} className="h-[5.75rem] w-full rounded-xl" />
                        ))}
                    </div>
                    <Skeleton className="h-40 w-full rounded-xl" />
                </div>
            </div>

            <Skeleton className="h-3.5 w-full" />
        </div>
    );
}
