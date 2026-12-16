import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type ToolPageHeaderSkeletonProps = {
    /** Width of the title bar — roughly the tool's own title. */
    titleClassName?: string;
    /** Width of each badge bar. */
    badgeClassName?: string;
    badgeCount?: number;
};

/**
 * {@link ToolPageHeader} while the route loads, block for block: breadcrumb
 * with the "Improve" button beside it, title, two subtitle lines, the badges.
 * Below `sm` only the title row and the subtitle, as the header itself does.
 */
export function ToolPageHeaderSkeleton({
    titleClassName = "w-80",
    badgeClassName = "w-28",
    badgeCount = 3,
}: ToolPageHeaderSkeletonProps) {
    return (
        <div className="relative flex flex-col gap-1.5 sm:gap-4">
            <div className="flex items-center justify-between gap-3 max-sm:absolute max-sm:top-0 max-sm:right-0">
                <Skeleton className="h-4 w-36 max-sm:hidden" />
                <Skeleton className="size-8 rounded-lg sm:h-7 sm:w-24" />
            </div>
            <Skeleton
                className={cn("my-1 h-6 max-w-[75%] sm:my-0 sm:h-10 sm:max-w-full", titleClassName)}
            />
            <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/5" />
            </div>
            <div className="hidden gap-1.5 sm:flex">
                {Array.from({ length: badgeCount }, (_, index) => (
                    <Skeleton key={index} className={cn("h-4", badgeClassName)} />
                ))}
            </div>
        </div>
    );
}
