import { Skeleton } from "@/components/ui/skeleton";
import { ShortenerWorkbenchSkeleton } from "@/modules/shortener/components/shortener-workbench-skeleton";
import { ArticleSkeleton } from "@/modules/tools/components/article-skeleton";
import { ToolPageHeaderSkeleton } from "@/modules/tools/components/tool-page-header-skeleton";

/**
 * Mirrors the shortener layout: header, the create card with its three
 * switches, the recent-links card, then the article.
 */
export default function ShortenerLoading() {
    return (
        <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12" aria-hidden="true">
            <ToolPageHeaderSkeleton titleClassName="w-72" />

            <ShortenerWorkbenchSkeleton />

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
