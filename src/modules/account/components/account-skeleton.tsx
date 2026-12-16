import { Skeleton } from "@/components/ui/skeleton";

/** The account page's body — the apps list and the delete section — without its header. */
export function AccountBodySkeleton() {
    return (
        <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12" aria-hidden="true">
            <section className="flex flex-col gap-3">
                <Skeleton className="h-6 w-40" />
                <Skeleton className="h-16 w-full rounded-xl" />
                <Skeleton className="h-16 w-full rounded-xl" />
            </section>

            <section className="flex flex-col gap-3">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-9 w-40 rounded-lg" />
            </section>
        </div>
    );
}

/** Heading, then the body: what `loading.tsx` shows before the page's own shell exists. */
export function AccountPageSkeleton() {
    return (
        <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12">
            <header className="flex flex-col gap-4" aria-hidden="true">
                <Skeleton className="h-3 w-32" />
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-8 w-72 max-w-full sm:h-10" />
                    <Skeleton className="h-5 w-full" />
                </div>
            </header>

            <AccountBodySkeleton />
        </div>
    );
}
