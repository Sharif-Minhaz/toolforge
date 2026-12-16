import { Skeleton } from "@/components/ui/skeleton";

/** The workbench while it waits: the mode switch and ink, the name and faces, the result tray. */
export function SignatureGeneratorWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-6 sm:p-6"
        >
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
                <Skeleton className="h-12 w-full rounded-xl sm:max-w-xs" />
                <Skeleton className="h-14 w-72 max-w-full rounded-lg" />
            </div>
            <div className="grid items-start gap-5 lg:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-4">
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-7 w-28" />
                        <Skeleton className="h-10 w-full rounded-lg" />
                    </div>
                    <Skeleton className="h-5 w-24" />
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {Array.from({ length: 12 }, (_, index) => (
                            <Skeleton key={index} className="h-21 w-full rounded-lg" />
                        ))}
                    </div>
                </div>
                <div className="flex min-w-0 flex-col gap-3">
                    <Skeleton className="h-7 w-24" />
                    <Skeleton className="h-48 w-full rounded-lg" />
                    <Skeleton className="h-14 w-full rounded-xl" />
                    <Skeleton className="h-9 w-64 max-w-full rounded-lg" />
                </div>
            </div>
        </div>
    );
}
