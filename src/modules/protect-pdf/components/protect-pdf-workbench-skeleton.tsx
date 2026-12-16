import { Skeleton } from "@/components/ui/skeleton";

/**
 * The card while it waits: the fallback for the page and the matching block in
 * `loading.tsx`. The drop zone for the PDF, and below it the shape the form
 * takes once a file is chosen — two password fields, the cipher switch, the
 * restriction switch, the Protect press — followed by the three notes.
 */
export function ProtectPdfWorkbenchSkeleton() {
    return (
        <div
            aria-hidden="true"
            className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-6 sm:p-6"
        >
            <div className="flex flex-col gap-3">
                <Skeleton className="h-5 w-16" />
                <Skeleton className="h-40 w-full rounded-xl" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
                {Array.from({ length: 2 }, (_, index) => (
                    <div key={index} className="flex flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-24" />
                        <Skeleton className="h-10 w-full rounded-lg" />
                    </div>
                ))}
            </div>

            <div className="flex flex-col gap-1.5">
                <Skeleton className="h-3.5 w-20" />
                <Skeleton className="h-10 w-full rounded-xl" />
            </div>

            <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-56" />
                <Skeleton className="h-5 w-9 rounded-full" />
            </div>

            <Skeleton className="h-11 w-full rounded-lg" />

            <div className="grid gap-2.5 md:grid-cols-2">
                {Array.from({ length: 3 }, (_, index) => (
                    <Skeleton key={index} className="h-20 w-full rounded-xl" />
                ))}
            </div>
        </div>
    );
}
