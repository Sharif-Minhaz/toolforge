import { Skeleton } from "@/components/ui/skeleton";

/**
 * The workbench while it waits: the picture intake on the left; on the right
 * the grid presets, the columns and rows fields, the output switch and the
 * download press, from `lg` up.
 */
export function ImageSplitterWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6"
        >
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="flex min-w-0 flex-col gap-3">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="min-h-36 w-full rounded-xl sm:min-h-64" />
                    <Skeleton className="h-8 w-full rounded-lg" />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <Skeleton className="h-4 w-16" />
                    <div className="flex flex-wrap gap-2">
                        {Array.from({ length: 5 }, (_, index) => (
                            <Skeleton key={index} className="h-8 w-14 rounded-lg" />
                        ))}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        {Array.from({ length: 2 }, (_, index) => (
                            <div key={index} className="flex flex-col gap-1.5">
                                <Skeleton className="h-3.5 w-16" />
                                <Skeleton className="h-9 w-full rounded-lg" />
                            </div>
                        ))}
                    </div>
                    <Skeleton className="h-3 w-56" />
                    <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-16" />
                        <Skeleton className="h-8 w-full rounded-xl" />
                    </div>
                    <Skeleton className="h-5 w-24" />
                    <Skeleton className="h-10 w-full rounded-lg" />
                </div>
            </div>

            <Skeleton className="h-3.5 w-full" />
        </div>
    );
}
