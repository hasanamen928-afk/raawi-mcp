import type { RefObject } from "react";
import {
  Archive,
  CheckCircle2,
  Download,
  FileAudio,
  Layers,
  Loader2,
  Pause,
  Play,
} from "lucide-react";
import type { SavedNarratorTake, StoryScene } from "../types/narration";
import {
  estimateMp3SizeLabel,
  formatDuration,
  type Mp3Bitrate,
} from "../utils/wavAudio";

interface MasterExportPanelProps {
  scenes: StoryScene[];
  readyCount: number;
  totalDurationSec: number;
  selectedVoiceLabel: string;
  isPlayingMaster: boolean;
  masterAudioUrl: string | null;
  masterAudioRef: RefObject<HTMLAudioElement | null>;
  isConvertingMp3: boolean;
  isZipping: boolean;
  mp3Bitrate: Mp3Bitrate;
  savedTakes: SavedNarratorTake[];
  activeTakeId: string | null;
  onChangeMp3Bitrate: (bitrate: Mp3Bitrate) => void;
  onTogglePlayMaster: () => void;
  onMasterPlay: () => void;
  onMasterPauseOrEnd: () => void;
  onMasterTimeUpdate: () => void;
  onDownloadMerged: () => void;
  onDownloadZip: () => void;
  onLoadTake: (take: SavedNarratorTake) => void;
  onDownloadAllTakesZip: () => void;
}

export function MasterExportPanel({
  scenes,
  readyCount,
  totalDurationSec,
  selectedVoiceLabel,
  isPlayingMaster,
  masterAudioUrl,
  masterAudioRef,
  isConvertingMp3,
  isZipping,
  mp3Bitrate,
  savedTakes,
  activeTakeId,
  onChangeMp3Bitrate,
  onTogglePlayMaster,
  onMasterPlay,
  onMasterPauseOrEnd,
  onMasterTimeUpdate,
  onDownloadMerged,
  onDownloadZip,
  onLoadTake,
  onDownloadAllTakesZip,
}: MasterExportPanelProps) {
  const hasAnyReady = readyCount > 0;
  const allReady = scenes.length > 0 && readyCount === scenes.length;
  const estimatedSize = estimateMp3SizeLabel(totalDurationSec, mp3Bitrate);

  return (
    <div className="space-y-6">
      {/* Master Player & Combined Downloads */}
      <section
        id="export-section"
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              المسار المجمّع والتحميل
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              دمج جميع المقاطع مع الوقفات الدرامية بصوت{" "}
              <span className="font-semibold text-slate-900">
                {selectedVoiceLabel}
              </span>
              .
            </p>
          </div>
          <div className="text-left font-mono text-xs text-slate-600 tabular-nums shrink-0">
            <div>
              {readyCount} / {scenes.length} مقاطع
            </div>
            <div className="mt-0.5 text-slate-400">
              {formatDuration(totalDurationSec)}
            </div>
          </div>
        </div>

        {/* Master Audio Preview */}
        {hasAnyReady ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
              <button
                type="button"
                onClick={onTogglePlayMaster}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white transition-colors hover:bg-slate-800"
                aria-label={isPlayingMaster ? "إيقاف التشغيل المجمّع" : "تشغيل القصة كاملة"}
              >
                {isPlayingMaster ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                  <span>
                    {allReady
                      ? "التعليق الصوتي الكامل جاهز للاستماع والتحميل"
                      : `تم توليد ${readyCount} من ${scenes.length} مقاطع`}
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {formatDuration(totalDurationSec)}
                  </span>
                </div>
                {masterAudioUrl && (
                  <audio
                    ref={masterAudioRef}
                    controls
                    src={masterAudioUrl}
                    onPlay={onMasterPlay}
                    onPause={onMasterPauseOrEnd}
                    onEnded={onMasterPauseOrEnd}
                    onTimeUpdate={onMasterTimeUpdate}
                    className="mt-2 h-8 w-full"
                  />
                )}
              </div>
            </div>

            {/* MP3 Quality & Size Selector */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-600">
                <span>حجم وجودة ملف MP3</span>
                <span className="font-mono text-teal-800 tabular-nums">
                  الحجم التقديري: {estimatedSize}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { kbps: 64, label: "64k أصغر حجم" },
                    { kbps: 96, label: "96k موصى به" },
                    { kbps: 128, label: "128k فائق" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.kbps}
                    type="button"
                    disabled={isConvertingMp3 || isZipping}
                    onClick={() => onChangeMp3Bitrate(opt.kbps)}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      mp3Bitrate === opt.kbps
                        ? "bg-white text-teal-900 shadow-xs ring-1 ring-teal-600/30"
                        : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Primary & Batch MP3 Download Buttons */}
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={onDownloadMerged}
                disabled={isConvertingMp3 || isZipping}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
              >
                {isConvertingMp3 ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>جارٍ ضغط التعليق بصيغة MP3...</span>
                  </>
                ) : (
                  <>
                    <FileAudio className="h-4 w-4" />
                    <span>
                      تحميل التعليق كاملًا (MP3 · {estimatedSize})
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onDownloadZip}
                disabled={isZipping || isConvertingMp3}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
              >
                {isZipping ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>جارٍ ضغط المقاطع إلى MP3...</span>
                  </>
                ) : (
                  <>
                    <Archive className="h-4 w-4" />
                    <span>تحميل كل المقاطع بصيغة MP3 (ملف ZIP)</span>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">
              لم يتم توليد مقاطع صوتية بعد
            </p>
            <p className="mt-1 text-xs text-slate-500">
              اختر صوت الراوي المناسب ثم اضغط «توليد القصة كاملة» لتحصل على ملف صوتي مجمّع وكافة المقاطع في ملف واحد.
            </p>
          </div>
        )}
      </section>

      {/* Saved Narrator Takes Archive */}
      <section
        id="takes-section"
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              النسخ المولّدة بأصوات متعدّدة
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              جرّب أكثر من راوٍ؛ تُحفظ كل نسخة كاملة هنا لتقارن بينها أو تحمّلها جميعًا دفعة واحدة.
            </p>
          </div>
          <Layers className="h-4 w-4 text-slate-400 shrink-0 mt-1" />
        </div>

        {savedTakes.length > 0 ? (
          <div className="mt-4 space-y-3">
            <div className="divide-y divide-slate-100">
              {savedTakes.map((take) => {
                const isActive = take.id === activeTakeId;
                const count = Object.keys(take.clipsBySceneId).length;
                return (
                  <div
                    key={take.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <span>صوت {take.voiceNameAr}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono text-xs font-normal text-slate-500">
                          {take.voiceId}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {count} مقاطع جاهزة
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onLoadTake(take)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? "bg-teal-50 text-teal-800 border border-teal-200"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {isActive ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>مُحمَّلة الآن</span>
                        </>
                      ) : (
                        <span>استعراض</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {savedTakes.length > 1 && (
              <button
                type="button"
                onClick={onDownloadAllTakesZip}
                disabled={isZipping}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-900 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  تحميل كل النسخ بصيغة MP3 ({savedTakes.length} رواة · ZIP شامل)
                </span>
              </button>
            )}
          </div>
        ) : (
          <p className="mt-4 text-xs text-slate-500">
            عند توليد القصة كاملة بأي صوت، ستُحفظ النسخة تلقائيًا هنا للمقارنة أو التحميل الجماعي.
          </p>
        )}
      </section>
    </div>
  );
}
