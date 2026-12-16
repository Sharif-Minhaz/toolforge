import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the privacy policy: breadcrumb, heading, subtitle, date, then sections. */
export default function PrivacyLoading() {
    return (
        <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12" aria-hidden="true">
            <div className="flex flex-col gap-4">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-9 w-72 max-w-full sm:h-10" />
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-3/5" />
                </div>
                <Skeleton className="h-3 w-36" />
            </div>

            <div className="flex flex-col gap-8">
                {Array.from({ length: 5 }, (_, section) => (
                    <div key={section} className="flex flex-col gap-2">
                        <Skeleton className="h-6 w-56" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-4/5" />
                    </div>
                ))}
            </div>
        </div>
    );
}
