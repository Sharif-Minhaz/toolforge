import { Skeleton } from "@/components/ui/skeleton";
import { ArticleSkeleton } from "@/modules/tools/components/article-skeleton";
import { ToolPageHeaderSkeleton } from "@/modules/tools/components/tool-page-header-skeleton";

/** Mirrors the remover layout: header, workbench card, then the article. */
export default function WatermarkRemoverLoading() {
    return (
        <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12" aria-hidden="true">
            <ToolPageHeaderSkeleton badgeCount={5} />

            <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6">
                <Skeleton className="h-8 w-full rounded-lg" />

                <div className="flex flex-col gap-2">
                    <Skeleton className="h-32 w-full rounded-xl" />
                    <Skeleton className="h-3.5 w-64 max-w-full" />
                </div>

                <Skeleton className="h-16 w-full max-w-82 rounded-lg" />

                <div className="flex flex-wrap items-center gap-2">
                    <Skeleton className="h-9 w-36 rounded-lg" />
                    <Skeleton className="h-9 w-24 rounded-lg" />
                </div>

                <Skeleton className="h-3 w-full max-w-lg" />
            </div>

            <ArticleSkeleton />

            <div className="border-border/70 flex flex-col gap-4 border-t pt-5 sm:pt-8">
                <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-6 w-40" />
                    <Skeleton className="h-4 w-72 max-w-full" />
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }, (_, index) => (
                        <Skeleton key={index} className="h-20 w-full rounded-2xl sm:h-40" />
                    ))}
                </div>
            </div>
        </div>
    );
}
