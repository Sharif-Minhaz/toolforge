import { Skeleton } from "@/components/ui/skeleton";

/**
 * Mirrors the consent card: an icon, a heading, a few lines, then two buttons.
 * One file for the `<Suspense>` fallback and for `loading.tsx`, so the two
 * cannot drift.
 */
export function ConsentSkeleton() {
    return (
        <div
            className="bg-card ring-border/70 flex w-full max-w-md flex-col gap-4 rounded-2xl p-4 ring-1 ring-inset sm:gap-5 sm:p-7"
            aria-hidden="true"
        >
            <div className="flex flex-col gap-2">
                <Skeleton className="size-9 rounded-xl" />
                <Skeleton className="h-6 w-64 max-w-full" />
                <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-2/3" />
                </div>
            </div>

            <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
            </div>

            <div className="flex gap-2">
                <Skeleton className="h-9 w-24 rounded-lg" />
                <Skeleton className="h-9 w-24 rounded-lg" />
            </div>
        </div>
    );
}
