import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Download,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { DELIVERY_STYLE_LABELS } from "../data/voices";
import type { DeliveryStyle, GeneratedClip, PacingPreset, StoryScene } from "../types/narration";
import { formatDuration } from "../utils/wavAudio";

interface SceneCardProps {
  scene: StoryScene;
  index: number;
  totalCount: number;
  pacing: PacingPreset;
  clip?: GeneratedClip;
  isGenerating: boolean;
  isDownloading?: boolean;
  isPlaying: boolean;
  isSequenceActive: boolean;
  onUpdate: (id: string, patch: Partial<StoryScene>) => void;
  onGenerateSingle: (scene: StoryScene) => void;
  onTogglePlay: (sceneId: string) => void;
  onDownloadSingle: (scene: StoryScene, index: number) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onDelete: (id: string) => void;
}

const PAUSE_OPTIONS = [
  { value: 0, label: "بدون وقفة" },
  { value: 400, label: "وقفة قصيرة (0.4ث)" },
  { value: 700, label: "وقفة طبيعية (0.7ث)" },
  { value: 1000, label: "وقفة درامية (1.0ث)" },
  { value: 1400, label: "وقفة عميقة (1.4ث)" },
];

export function SceneCard({
  scene,
  index,
  totalCount,
  pacing,
  clip,
  isGenerating,
  isDownloading = false,
  isPlaying,
  isSequenceActive,
  onUpdate,
  onGenerateSingle,
  onTogglePlay,
  onDownloadSingle,
  onMove,
  onDelete,
}: SceneCardProps) {
  const numLabel = String(index + 1).padStart(2, "0");

  return (
    <article
      className={`rounded-xl border bg-white transition-colors ${
        isPlaying || isSequenceActive
          ? "border-teal-600 ring-1 ring-teal-600/20"
          : "border-slate-200 hover:border-slate-300"
      }`}
    >
      {/* Top metadata & scene direction bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="font-mono text-sm font-semibold text-teal-700 tabular-nums shrink-0">
            {numLabel}
          </span>
          <span aria-hidden="true" className="text-slate-300">
            /
          </span>
          <input
            type="text"
            value={scene.title}
            dir={/[\u0600-\u06FF]/.test(scene.title) ? "rtl" : "ltr"}
            onChange={(e) => onUpdate(scene.id, { title: e.target.value })}
            aria-label={`عنوان المشهد ${numLabel}`}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-teal-600 rounded px-1.5 py-0.5"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          {scene.isQuranic && (
            <span className="inline-flex items-center gap-1.5 font-medium text-teal-800">
              <BookOpen className="h-3.5 w-3.5" />
              <span>
                ضبط قرآني{scene.quranReference ? ` · ${scene.quranReference}` : ""}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
            </span>
          )}

          <select
            value={scene.deliveryStyle}
            onChange={(e) => {
              const nextStyle = e.target.value as DeliveryStyle;
              onUpdate(scene.id, {
                deliveryStyle: nextStyle,
                deliveryCueEn: DELIVERY_STYLE_LABELS[nextStyle].cueEn,
              });
            }}
            aria-label="أسلوب الإلقاء"
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            {Object.entries(DELIVERY_STYLE_LABELS).map(([key, info]) => (
              <option key={key} value={key}>
                {info.label}
              </option>
            ))}
          </select>

          <select
            value={scene.pauseAfterMs}
            onChange={(e) =>
              onUpdate(scene.id, { pauseAfterMs: Number(e.target.value) })
            }
            aria-label="مدة الوقفة بعد المقطع"
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 tabular-nums focus:border-teal-600 focus:outline-none"
          >
            {PAUSE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              onUpdate(scene.id, { isQuranic: !scene.isQuranic })
            }
            title="تفعيل أو إلغاء وضع الضبط القرآني الخاص بهذا المقطع"
            className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              scene.isQuranic
                ? "border-teal-600 bg-teal-50 text-teal-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            آية كريمة
          </button>
        </div>
      </div>

      {/* Vocalized storytelling text (auto RTL/LTR) */}
      <div className="px-5 py-4">
        {(() => {
          const isSceneRtl = !scene.text.trim() || /[\u0600-\u06FF]/.test(scene.text);
          return (
            <textarea
              value={scene.text}
              onChange={(e) => onUpdate(scene.id, { text: e.target.value })}
              rows={Math.max(2, Math.ceil(scene.text.length / (isSceneRtl ? 72 : 84)))}
              dir={isSceneRtl ? "rtl" : "ltr"}
              aria-label={`نص المشهد ${numLabel}`}
              className={`w-full resize-y rounded-lg border border-transparent bg-slate-50/70 px-3.5 py-3 text-slate-900 transition-colors focus:border-teal-600 focus:bg-white focus:outline-none ${
                isSceneRtl
                  ? "font-story text-xl sm:text-2xl leading-[2.05]"
                  : "font-sans text-base sm:text-lg leading-relaxed"
              }`}
            />
          );
        })()}
      </div>

      {/* Audio & scene controls footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {clip ? (
            <>
              <button
                type="button"
                onClick={() => onTogglePlay(scene.id)}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5 fill-current" />
                    <span>إيقاف</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>تشغيل المقطع</span>
                  </>
                )}
              </button>

              <span className="font-mono text-xs text-slate-600 tabular-nums px-1">
                {formatDuration(clip.durationSec)}
              </span>

              <button
                type="button"
                onClick={() => onDownloadSingle(scene, index)}
                disabled={isDownloading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isDownloading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>{isDownloading ? "جارٍ التحويل..." : "تحميل MP3"}</span>
              </button>
            </>
          ) : (
            <span className="text-slate-500 tabular-nums">
              {(() => {
                const words = scene.text.trim().split(/\s+/).filter(Boolean).length;
                const wps = pacing === "slow" ? 1.55 : pacing === "flowing" ? 2.15 : 1.85;
                const estSec = Math.round(words / wps);
                return `تقديريًا ~${estSec} ثانية · ${words} كلمة`;
              })()}
            </span>
          )}

          <button
            type="button"
            onClick={() => onGenerateSingle(scene)}
            disabled={isGenerating || !scene.text.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-2 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-100/70 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>جارٍ التوليد...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{clip ? "إعادة توليد المقطع" : "توليد هذا المقطع"}</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onMove(index, -1)}
            disabled={index === 0}
            aria-label="تحريك لأعلى"
            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMove(index, 1)}
            disabled={index === totalCount - 1}
            aria-label="تحريك لأسفل"
            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(scene.id)}
            disabled={totalCount <= 1}
            aria-label="حذف المقطع"
            className="rounded-md p-2 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}
