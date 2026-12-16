import { Skeleton } from "@/components/ui/skeleton";
import { ArticleSkeleton } from "@/modules/tools/components/article-skeleton";

/**
 * Matches `page.tsx` block for block: header, badge row, the create/import card
 * with its document editor, the server grid, then the article. A skeleton that
 * does not agree with what replaces it reads as a layout shift rather than as
 * loading — which is why this file changes whenever that page reorders.
 *
 * The recovery-key panel has no skeleton: it only ever appears in response to a
 * press, never on first paint.
 */
export default function GraphqlServerStudioLoading() {
    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 sm:gap-8 sm:px-6 sm:py-8 lg:py-12">
            <div className="flex flex-col gap-1.5 sm:gap-3">
                <div className="flex items-center justify-between gap-3">
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-7 w-24 rounded-lg" />
                </div>
                <Skeleton className="h-8 w-full max-w-md" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full max-w-lg" />
                <div className="mt-1 hidden flex-wrap gap-2 sm:flex">
                    <Skeleton className="h-6 w-28 rounded-lg" />
                    <Skeleton className="h-6 w-32 rounded-lg" />
                    <Skeleton className="h-6 w-24 rounded-lg" />
                </div>
            </div>

            <div className="flex flex-col gap-6">
                {/* The create card: tabs, the name, the folded options, then the editor. */}
                <Skeleton className="h-[30rem] w-full rounded-2xl" />

                <div>
                    <Skeleton className="h-3 w-32" />
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <Skeleton className="h-48 rounded-2xl" />
                        <Skeleton className="h-48 rounded-2xl" />
                    </div>
                </div>
            </div>

            <ArticleSkeleton />
        </div>
    );
}
