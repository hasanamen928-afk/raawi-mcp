import { useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  ImagePlus,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type {
  CameraMotion,
  ColorGradePreset,
  ShotTransition,
  ShotVisualType,
  StoryScene,
  VideoShot,
} from "../types/narration";
import {
  CAMERA_MOTION_LABELS,
  COLOR_GRADE_LABELS,
  SHOT_TRANSITION_LABELS,
  SHOT_VISUAL_LABELS,
} from "../utils/shotDirector";

interface ShotEditorPanelProps {
  scene: StoryScene;
  shot: VideoShot;
  shotIndex: number;
  totalShotsInScene: number;
  shotDurationSec: number;
  onUpdateShot: (sceneId: string, shotId: string, patch: Partial<VideoShot>) => void;
  onAddShot: (sceneId: string, afterShotId: string) => void;
  onDuplicateShot: (sceneId: string, shotId: string) => void;
  onMoveShot: (sceneId: string, shotId: string, direction: -1 | 1) => void;
  onDeleteShot: (sceneId: string, shotId: string) => void;
}

export function ShotEditorPanel({
  scene,
  shot,
  shotIndex,
  totalShotsInScene,
  shotDurationSec,
  onUpdateShot,
  onAddShot,
  onDuplicateShot,
  onMoveShot,
  onDeleteShot,
}: ShotEditorPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  function handleUploadImage(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onUpdateShot(scene.id, shot.id, { customImageDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-teal-800 truncate">
            {scene.title}
          </div>
          <h3 className="text-sm font-bold text-slate-900">
            تحرير اللقطة {shotIndex + 1} من {totalShotsInScene}{" "}
            <span className="font-mono text-xs font-normal text-slate-500 tabular-nums">
              ({shotDurationSec.toFixed(1)}ث)
            </span>
          </h3>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onMoveShot(scene.id, shot.id, -1)}
            disabled={shotIndex === 0}
            title="تقديم اللقطة"
            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMoveShot(scene.id, shot.id, 1)}
            disabled={shotIndex === totalShotsInScene - 1}
            title="تأخير اللقطة"
            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDuplicateShot(scene.id, shot.id)}
            title="تكرار اللقطة"
            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onAddShot(scene.id, shot.id)}
            title="إضافة لقطة جديدة بعدها"
            className="rounded-md border border-teal-200 bg-teal-50 p-1.5 text-teal-800 hover:bg-teal-100"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteShot(scene.id, shot.id)}
            disabled={totalShotsInScene <= 1}
            title="حذف اللقطة"
            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <label className="block text-xs">
        <span className="font-medium text-slate-700">
          العبارة الصوتية المتزامنة مع هذه اللقطة
        </span>
        <textarea
          rows={2}
          dir={!shot.beatText?.trim() || /[\u0600-\u06FF]/.test(shot.beatText) ? "rtl" : "ltr"}
          value={shot.beatText ?? ""}
          onChange={(e) =>
            onUpdateShot(scene.id, shot.id, { beatText: e.target.value })
          }
          placeholder="النص المنطوق المرافق لهذه اللقطة في الترجمة والمزامنة..."
          className="mt-1 w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs leading-relaxed text-slate-800 focus:border-teal-600 focus:outline-none"
        />
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-xs">
          <span className="font-medium text-slate-700">نوع المشهد البصري المتحرك</span>
          <select
            value={shot.visualType}
            onChange={(e) => {
              const vt = e.target.value as ShotVisualType;
              onUpdateShot(scene.id, shot.id, {
                visualType: vt,
                title: `لقطة ${shotIndex + 1} · ${SHOT_VISUAL_LABELS[vt].short}`,
              });
            }}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            {Object.entries(SHOT_VISUAL_LABELS).map(([key, info]) => (
              <option key={key} value={key}>
                {info.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-700">حركة الكاميرا</span>
          <select
            value={shot.cameraMotion}
            onChange={(e) =>
              onUpdateShot(scene.id, shot.id, {
                cameraMotion: e.target.value as CameraMotion,
              })
            }
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            {Object.entries(CAMERA_MOTION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-700">مؤثر الانتقال عند الدخول</span>
          <select
            value={shot.transitionIn}
            onChange={(e) =>
              onUpdateShot(scene.id, shot.id, {
                transitionIn: e.target.value as ShotTransition,
              })
            }
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            {Object.entries(SHOT_TRANSITION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-700">التلوين السينمائي (Color Grade)</span>
          <select
            value={shot.colorGrade}
            onChange={(e) =>
              onUpdateShot(scene.id, shot.id, {
                colorGrade: e.target.value as ColorGradePreset,
              })
            }
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            {Object.entries(COLOR_GRADE_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block text-xs sm:col-span-2">
          <span className="font-medium text-slate-700">
            عنوان توضيحي متحرك على الشاشة (اختياري)
          </span>
          <input
            type="text"
            value={shot.overlayTitle ?? ""}
            onChange={(e) =>
              onUpdateShot(scene.id, shot.id, { overlayTitle: e.target.value })
            }
            placeholder="مثال: ضغط الجاذبية المضاعف..."
            dir={!shot.overlayTitle?.trim() || /[\u0600-\u06FF]/.test(shot.overlayTitle) ? "rtl" : "ltr"}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-700">
            الوزن الزمني ({shot.durationWeight})
          </span>
          <input
            type="range"
            min={1}
            max={30}
            step={0.5}
            value={shot.durationWeight}
            onChange={(e) =>
              onUpdateShot(scene.id, shot.id, {
                durationWeight: Number(e.target.value),
              })
            }
            className="mt-2.5 w-full cursor-pointer accent-teal-700"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          onChange={(e) => {
            handleUploadImage(e.target.files?.[0]);
            e.target.value = "";
          }}
          className="hidden"
        />

        {shot.customImageDataUrl ? (
          <button
            type="button"
            onClick={() =>
              onUpdateShot(scene.id, shot.id, { customImageDataUrl: undefined })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 whitespace-nowrap shrink-0"
          >
            <X className="h-3.5 w-3.5" />
            <span>إزالة صورة هذه اللقطة</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            <ImagePlus className="h-3.5 w-3.5 text-teal-700" />
            <span>رفع صورة خاصة بهذه اللقطة</span>
          </button>
        )}

        <span className="text-[11px] text-slate-500">
          تُطبق حركة الكاميرا والتلوين تلقائيًا على الصورة أو المشهد المتحرك.
        </span>
      </div>
    </div>
  );
}
