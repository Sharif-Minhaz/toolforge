import { Skeleton } from "@/components/ui/skeleton";
import { ArticleSkeleton } from "@/modules/tools/components/article-skeleton";
import { ToolPageHeaderSkeleton } from "@/modules/tools/components/tool-page-header-skeleton";

/** Mirrors the page: header, the workbench card block for block, then the article. */
export default function TextToSpeechLoading() {
    return (
        <div className="flex flex-col gap-5 sm:gap-10 lg:gap-12" aria-hidden="true">
            <ToolPageHeaderSkeleton titleClassName="w-72" badgeCount={5} />

            <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:p-6">
                {/* The tabs. */}
                <Skeleton className="h-8 w-full rounded-lg" />

                {/* Step label and meter on the left, Pauses and Clear on the right. */}
                <div className="flex items-center justify-between gap-2 max-sm:flex-col max-sm:items-start">
                    <Skeleton className="h-5 w-32" />
                    <div className="flex gap-2">
                        <Skeleton className="h-8 w-24 rounded-full" />
                        <Skeleton className="h-8 w-20 rounded-full" />
                    </div>
                </div>

                <Skeleton className="h-64 w-full rounded-2xl sm:h-80" />
                <Skeleton className="h-3.5 w-64 max-w-full" />

                {/* The result tray: language, voice, settings, then Generate. */}
                <div className="bg-muted/40 ring-border flex flex-col gap-3 rounded-xl p-3 ring-1 ring-inset sm:p-4">
                    <Skeleton className="h-5 w-36" />
                    <div className="flex items-end gap-3">
                        <div className="grid flex-1 gap-3 sm:grid-cols-2">
                            <Skeleton className="h-10 w-full rounded-full" />
                            <Skeleton className="h-10 w-full rounded-full" />
                        </div>
                        <Skeleton className="size-10 shrink-0 rounded-full" />
                    </div>
                    <Skeleton className="h-16 w-full max-w-82 rounded-lg" />
                    <Skeleton className="h-12 w-full rounded-full" />
                </div>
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
