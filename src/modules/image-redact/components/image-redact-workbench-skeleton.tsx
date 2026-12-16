import { Skeleton } from "@/components/ui/skeleton";

/**
 * The workbench while it waits: the intake on the left; on the right the add
 * and undo row, the selected-area panel, the areas list, the save-as select and
 * the download press, from `lg` up.
 */
export function ImageRedactWorkbenchSkeleton() {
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
                    <Skeleton className="h-16 w-full rounded-xl" />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <Skeleton className="h-4 w-16" />
                    <div className="flex items-center gap-2">
                        <Skeleton className="h-8 w-28 rounded-lg" />
                        <Skeleton className="size-8 rounded-lg" />
                        <Skeleton className="size-8 rounded-lg" />
                    </div>
                    <Skeleton className="h-24 w-full rounded-xl" />
                    <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-5 w-28" />
                        <Skeleton className="h-9 w-full rounded-lg" />
                        <Skeleton className="h-9 w-full rounded-lg" />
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
