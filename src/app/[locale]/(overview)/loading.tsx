import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the overview layout so the page does not jump when content lands. */
export default function OverviewLoading() {
    return (
        <div className="flex flex-col gap-7 sm:gap-12 lg:gap-16" aria-hidden="true">
            <section className="bg-card/60 ring-border/70 rounded-3xl px-4 pt-5 pb-24 ring-1 ring-inset sm:px-10 sm:py-14 lg:py-16">
                <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-center lg:gap-12">
                    <div className="flex min-w-0 flex-col gap-3.5 sm:gap-6">
                        <Skeleton className="h-6 w-56 rounded-full" />
                        <div className="flex flex-col gap-3">
                            <Skeleton className="h-7 w-full max-w-lg sm:h-11" />
                            <Skeleton className="h-7 w-4/5 max-w-md sm:h-11" />
                        </div>
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-4 w-full max-w-xl" />
                            <Skeleton className="h-4 w-11/12 max-w-lg" />
                        </div>
                        <div className="flex gap-2.5">
                            <Skeleton className="h-10 w-48 rounded-lg" />
                            <Skeleton className="size-10 rounded-lg sm:w-36" />
                        </div>
                    </div>
                    <Skeleton className="hidden h-36 w-full rounded-2xl sm:block" />
                </div>
            </section>

            <ul className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
                {Array.from({ length: 4 }, (_, index) => (
                    <li key={index}>
                        <Skeleton className="h-18 w-full rounded-2xl sm:h-28" />
                    </li>
                ))}
            </ul>

            <div className="flex flex-col gap-4">
                <Skeleton className="h-6 w-40" />
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: 3 }, (_, index) => (
                        <li key={index}>
                            <Skeleton className="h-24 w-full rounded-2xl" />
                        </li>
                    ))}
                </ul>
            </div>

            <div className="flex flex-col gap-4">
                <Skeleton className="h-9 w-56" />
                <Skeleton className="h-4 w-64 max-w-full" />
                <ul className="grid gap-2 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
                    {Array.from({ length: 6 }, (_, index) => (
                        <li key={index}>
                            <Skeleton className="h-22 w-full rounded-2xl sm:h-54" />
                        </li>
                    ))}
                </ul>
            </div>

            <section className="bg-card/60 ring-border/70 flex flex-col gap-4 rounded-3xl px-3 py-5 ring-1 ring-inset sm:gap-7 sm:px-10 sm:py-11">
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-64 max-w-full" />
                    <Skeleton className="h-5 w-full max-w-md" />
                </div>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                    {["lg:col-span-3", "lg:col-span-3", "lg:col-span-2", "lg:col-span-2"].map(
                        (span, index) => (
                            <li key={index} className={span}>
                                <Skeleton className="h-44 w-full rounded-2xl" />
                            </li>
                        ),
                    )}
                    <li className="sm:max-lg:col-span-2 lg:col-span-2">
                        <Skeleton className="h-44 w-full rounded-2xl" />
                    </li>
                </ul>
            </section>
        </div>
    );
}
