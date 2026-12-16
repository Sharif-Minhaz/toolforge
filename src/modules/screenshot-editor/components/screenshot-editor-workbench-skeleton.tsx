import { Skeleton } from "@/components/ui/skeleton";

import { BACKDROPS } from "../types";

/** The workbench while it waits: the intake on the left; marks, frame and download on the right. */
export function ScreenshotEditorWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6"
        >
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="flex min-w-0 flex-col gap-3">
                    <Skeleton className="h-5 w-24" />
                    <Skeleton className="min-h-36 w-full rounded-xl sm:min-h-64" />
                    <Skeleton className="h-8 w-full rounded-lg" />
                    <Skeleton className="h-9 w-full rounded-lg" />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <Skeleton className="h-5 w-20" />
                    <Skeleton className="h-56 w-full rounded-xl" />
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-5 w-32" />
                    <div className="grid grid-cols-5 gap-2">
                        {BACKDROPS.map((backdrop) => (
                            <Skeleton key={backdrop} className="h-9 w-full rounded-lg" />
                        ))}
                    </div>
                    <Skeleton className="h-14 w-full rounded-lg" />
                    <Skeleton className="h-14 w-full rounded-lg" />
                    <div className="grid grid-cols-2 gap-2">
                        <Skeleton className="h-10 w-full rounded-lg" />
                        <Skeleton className="h-10 w-full rounded-lg" />
                    </div>
                </div>
            </div>
        </div>
    );
}
