import { Skeleton } from "@/components/ui/skeleton";

/** The workbench while it waits: the photo and the text on one side, the page on the other. */
export function HandwritingWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 grid items-start gap-5 rounded-xl p-3 ring-1 ring-inset sm:p-6 lg:grid-cols-2"
        >
            <div className="flex min-w-0 flex-col gap-6">
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-7 w-48 max-w-full" />
                    <Skeleton className="h-36 w-full rounded-xl" />
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-20 w-full rounded-lg" />
                    <Skeleton className="h-9 w-72 max-w-full rounded-lg" />
                </div>
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-7 w-32" />
                    <Skeleton className="h-44 w-full rounded-lg" />
                    <Skeleton className="h-8 w-full rounded-lg" />
                </div>
            </div>
            <div className="flex min-w-0 flex-col gap-3 sm:p-4">
                <div className="flex justify-between gap-2">
                    <Skeleton className="h-7 w-32" />
                    <Skeleton className="h-7 w-28" />
                </div>
                <Skeleton className="h-14 w-full rounded-lg" />
                <Skeleton className="h-64 w-full rounded-lg" />
                <Skeleton className="h-9 w-56 max-w-full rounded-lg" />
                <Skeleton className="h-16 w-full rounded-xl" />
            </div>
        </div>
    );
}
