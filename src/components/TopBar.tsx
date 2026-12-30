import { Loader2, Play } from "lucide-react";

interface TopBarProps {
  isGeneratingAll: boolean;
  generationProgress: { current: number; total: number } | null;
  onGenerateAll: () => void;
  hasScenes: boolean;
}

export function TopBar({
  isGeneratingAll,
  generationProgress,
  onGenerateAll,
  hasScenes,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3.5 sm:px-8">
        <a
          href="#top"
          className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          راوي
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          <a
            href="#script-section"
            className="hover:text-slate-900 hover:underline underline-offset-8 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            النص والمشاهد
          </a>
          <a
            href="#voices-section"
            className="hover:text-slate-900 hover:underline underline-offset-8 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            أصوات الرواة
          </a>
          <a
            href="#export-section"
            className="hover:text-slate-900 hover:underline underline-offset-8 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            تحميل MP3
          </a>
          <a
            href="#takes-section"
            className="hover:text-slate-900 hover:underline underline-offset-8 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            النسخ المولّدة
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onGenerateAll}
            disabled={isGeneratingAll || !hasScenes}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            {isGeneratingAll ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span className="tabular-nums">
                  {generationProgress
                    ? `جارٍ التوليد (${generationProgress.current}/${generationProgress.total})`
                    : "جارٍ التوليد..."}
                </span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>توليد القصة كاملة</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
