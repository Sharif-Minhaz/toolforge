import { Skeleton } from "@/components/ui/skeleton";

/** The workbench while it waits: speed and words, the options row, the text box, the reader. */
export function SpeedReaderWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-6 sm:p-6"
        >
            <div className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                    <Skeleton className="h-14 w-full rounded-xl" />
                    <Skeleton className="h-14 w-full rounded-xl" />
                </div>
                <Skeleton className="h-5 w-24" />
            </div>
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <div className="flex min-w-0 flex-col gap-3">
                    <Skeleton className="h-7 w-full rounded-lg" />
                    <Skeleton className="h-40 w-full rounded-xl lg:h-80" />
                    <Skeleton className="h-3.5 w-48" />
                    <Skeleton className="h-8 w-32 rounded-lg" />
                </div>
                <div className="flex min-w-0 flex-col gap-3">
                    <Skeleton className="h-7 w-24" />
                    <Skeleton className="h-96 w-full rounded-xl" />
                </div>
            </div>
        </div>
    );
}
