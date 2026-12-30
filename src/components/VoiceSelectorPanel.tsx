import { Loader2, Lock, Pause, Volume2 } from "lucide-react";
import { NARRATOR_VOICES, PACING_OPTIONS } from "../data/voices";
import type { NarratorVoiceProfile, PacingPreset, VoiceId } from "../types/narration";

interface VoiceSelectorPanelProps {
  selectedVoiceId: VoiceId;
  onSelectVoice: (voiceId: VoiceId) => void;
  pacing: PacingPreset;
  onSelectPacing: (pacing: PacingPreset) => void;
  previewingVoiceId: VoiceId | null;
  playingPreviewId: VoiceId | null;
  onPreviewVoice: (voice: NarratorVoiceProfile) => void;
}

export function VoiceSelectorPanel({
  selectedVoiceId,
  onSelectVoice,
  pacing,
  onSelectPacing,
  previewingVoiceId,
  playingPreviewId,
  onPreviewVoice,
}: VoiceSelectorPanelProps) {
  return (
    <section
      id="voices-section"
      className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            اختيار صوت الراوي الموحّد
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            يُطبَّق الصوت المختار على جميع المقاطع لتخرج القصة كاملةً بنبرة راوٍ واحد متّسق.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 whitespace-nowrap shrink-0">
          <Lock className="h-3.5 w-3.5" />
          <span>توحيد الراوي مفعّل</span>
        </span>
      </div>

      {/* Voice list */}
      <div className="mt-4 divide-y divide-slate-100">
        {NARRATOR_VOICES.map((voice) => {
          const isSelected = voice.id === selectedVoiceId;
          const isPreviewLoading = previewingVoiceId === voice.id;
          const isPreviewPlaying = playingPreviewId === voice.id;

          return (
            <div
              key={voice.id}
              className={`group flex items-center justify-between gap-4 py-3.5 px-3 -mx-3 rounded-lg transition-colors ${
                isSelected
                  ? "bg-teal-50/70"
                  : "hover:bg-slate-50"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectVoice(voice.id)}
                className="flex min-w-0 flex-1 items-start gap-3 text-right focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 rounded"
              >
                <div
                  className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    isSelected
                      ? "border-teal-700 bg-teal-700"
                      : "border-slate-300 bg-white"
                  }`}
                >
                  {isSelected && (
                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {voice.arabicName}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="text-xs font-medium text-slate-700">
                      {voice.roleLabel}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      {voice.id}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {voice.timbre} — {voice.bestFor}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onPreviewVoice(voice)}
                disabled={isPreviewLoading}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isPreviewPlaying
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {isPreviewLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>تحضير...</span>
                  </>
                ) : isPreviewPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5 fill-current" />
                    <span>إيقاف</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>استماع</span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* Narration Pacing Selector */}
      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            إيقاع وسرعة السرد
          </span>
          <span className="text-xs text-slate-500">
            {PACING_OPTIONS.find((p) => p.id === pacing)?.hint}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1">
          {PACING_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onSelectPacing(option.id)}
              className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                pacing === option.id
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
