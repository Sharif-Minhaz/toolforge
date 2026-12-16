import { Skeleton } from "@/components/ui/skeleton";

import { FILTER_IDS } from "../types";

/**
 * The workbench while it waits: the fallback for the request-time half of the
 * page and the matching block in `loading.tsx`. The picture intake on the left;
 * on the right the look grid, the strength slider, the format select and the
 * download press, from `lg` up.
 */
export function ImageFiltersWorkbenchSkeleton() {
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
                    <div className="grid grid-cols-3 gap-2">
                        {FILTER_IDS.map((id) => (
                            <Skeleton key={id} className="aspect-[4/3] w-full rounded-lg" />
                        ))}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-20" />
                        <Skeleton className="h-5 w-full" />
                        <Skeleton className="h-3 w-48" />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-16" />
                        <Skeleton className="h-9 w-full rounded-xl" />
                    </div>
                    <Skeleton className="h-10 w-full rounded-lg" />
                </div>
            </div>

            <Skeleton className="h-3.5 w-full" />
        </div>
    );
}
