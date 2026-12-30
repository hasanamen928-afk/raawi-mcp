import { useEffect, useMemo, useRef, useState } from "react";
import {
  Captions,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Loader2,
  Music,
  Pause,
  Play,
  Sliders,
  Square,
  Video,
  Wand2,
} from "lucide-react";
import type {
  GeneratedClip,
  MusicMood,
  PacingPreset,
  ShotDensity,
  StoryScene,
  SubtitleStyle,
  VideoEditConfig,
  VideoQualityPreset,
  VideoShot,
} from "../types/narration";
import {
  type LivePreviewSynth,
  startLiveMusicPreview,
} from "../utils/audioMixer";
import {
  CAMERA_MOTION_LABELS,
  DEFAULT_VIDEO_EDIT_CONFIG,
  MUSIC_MOOD_LABELS,
  SHOT_DENSITY_LABELS,
  SHOT_TRANSITION_LABELS,
  SHOT_VISUAL_LABELS,
  SUBTITLE_STYLE_LABELS,
  VIDEO_QUALITY_LABELS,
  recommendMusicMood,
} from "../utils/shotDirector";
import {
  buildVideoTimeline,
  drawDocumentaryFrame,
  estimateVideoSizeMb,
  formatFileSizeMb,
  getVideoDimensions,
  renderCompleteVideo,
  type RenderedVideoResult,
} from "../utils/videoComposer";
import {
  formatDuration,
  mergeTimelineAudioToWav,
  triggerBlobDownload,
} from "../utils/wavAudio";
import { ShotEditorPanel } from "./ShotEditorPanel";
import { VideoTimelineCanvas } from "./VideoTimelineCanvas";

interface VideoStudioPanelProps {
  scenes: StoryScene[];
  activeVoiceClips: Record<string, GeneratedClip>;
  readyCount: number;
  storyTitle: string;
  pacing: PacingPreset;
  masterAudioUrl: string | null;
  onStopOtherAudio: () => void;
  onUpdateSceneShots: (sceneId: string, shots: VideoShot[]) => void;
  onAutoDirectAllShots: (density: ShotDensity) => void;
}

type InspectorTab = "shot" | "audio" | "style";

export function VideoStudioPanel({
  scenes,
  activeVoiceClips,
  readyCount,
  storyTitle,
  pacing,
  masterAudioUrl,
  onStopOtherAudio,
  onUpdateSceneShots,
  onAutoDirectAllShots,
}: VideoStudioPanelProps) {
  const [config, setConfig] = useState<VideoEditConfig>(() => ({
    ...DEFAULT_VIDEO_EDIT_CONFIG,
    musicMood: recommendMusicMood(storyTitle, scenes),
  }));
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("shot");
  const [previewTimeSec, setPreviewTimeSec] = useState<number>(0);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState<boolean>(false);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);

  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [renderProgress, setRenderProgress] = useState<{
    ratio: number;
    label: string;
  }>({ ratio: 0, label: "" });
  const [renderedVideo, setRenderedVideo] = useState<RenderedVideoResult | null>(
    null,
  );
  const [videoError, setVideoError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const liveMusicRef = useRef<LivePreviewSynth | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const loadedImagesRef = useRef<Record<string, HTMLImageElement>>({});

  // Auto-update recommended music mood when switching stories
  useEffect(() => {
    setConfig((prev) => ({
      ...prev,
      musicMood: recommendMusicMood(storyTitle, scenes),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyTitle]);

  const timeline = useMemo(
    () =>
      buildVideoTimeline(
        scenes,
        activeVoiceClips,
        storyTitle,
        pacing,
        config.aspectRatio,
      ),
    [activeVoiceClips, config.aspectRatio, pacing, scenes, storyTitle],
  );

  const syncedPreviewAudioUrl = useMemo(() => {
    if (readyCount === 0 || timeline.segments.length === 0) return null;
    const wavBytes = mergeTimelineAudioToWav(
      timeline.segments.map((seg) => ({
        sceneId: seg.scene.id,
        startSec: seg.startSec,
        endSec: seg.endSec,
      })),
      timeline.totalDurationSec,
      activeVoiceClips,
    );
    if (!wavBytes) return masterAudioUrl;
    const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: "audio/wav" });
    return URL.createObjectURL(blob);
  }, [activeVoiceClips, masterAudioUrl, readyCount, timeline]);

  useEffect(() => {
    return () => {
      if (syncedPreviewAudioUrl && syncedPreviewAudioUrl !== masterAudioUrl) {
        URL.revokeObjectURL(syncedPreviewAudioUrl);
      }
    };
  }, [masterAudioUrl, syncedPreviewAudioUrl]);

  // Keep selectedShotId valid when scenes/shots update
  useEffect(() => {
    if (timeline.allShots.length === 0) {
      setSelectedShotId(null);
      return;
    }
    const stillExists = timeline.allShots.some((s) => s.shot.id === selectedShotId);
    if (!stillExists) {
      setSelectedShotId(timeline.allShots[0].shot.id);
    }
  }, [selectedShotId, timeline.allShots]);

  // Preload custom scene/shot images for instant canvas preview
  useEffect(() => {
    const nextMap: Record<string, HTMLImageElement> = {};
    const loadImg = (key: string, dataUrl?: string) => {
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        loadedImagesRef.current[key] = img;
      };
      img.src = dataUrl;
      nextMap[key] = img;
    };
    scenes.forEach((s) => {
      loadImg(s.id, s.customImageDataUrl);
      (s.shots ?? []).forEach((sh) => loadImg(sh.id, sh.customImageDataUrl));
    });
    loadedImagesRef.current = nextMap;
  }, [scenes]);

  useEffect(() => {
    return () => {
      if (renderedVideo?.url) {
        URL.revokeObjectURL(renderedVideo.url);
      }
    };
  }, [renderedVideo]);

  useEffect(() => {
    setPreviewTimeSec((prev) =>
      Math.min(prev, Math.max(0, timeline.totalDurationSec)),
    );
  }, [timeline.totalDurationSec]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      liveMusicRef.current?.stop();
      liveMusicRef.current = null;
      abortControllerRef.current?.abort();
    };
  }, []);

  // Draw current preview frame (always uses crisp 1280x720 or 720x1280 preview buffer for smooth 60fps UI)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width, height } = getVideoDimensions(config.aspectRatio, "720p");
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    drawDocumentaryFrame(ctx, {
      width,
      height,
      timeSec: previewTimeSec,
      timeline,
      storyTitle,
      config,
      loadedImages: loadedImagesRef.current,
    });
  }, [config, previewTimeSec, storyTitle, timeline]);

  // Update live preview synth when mood/volume changes mid-playback
  useEffect(() => {
    if (liveMusicRef.current) {
      liveMusicRef.current.update(config.musicMood, config.musicVolume);
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.volume = Math.min(1, config.narrationVolume);
    }
  }, [config.musicMood, config.musicVolume, config.narrationVolume]);

  // Live playback loop (narration audio + ambient music synth + animated canvas)
  useEffect(() => {
    if (!isPreviewPlaying) return;

    let rafId = 0;
    let lastWall = performance.now();

    if (readyCount > 0 && syncedPreviewAudioUrl) {
      const audio = new Audio(syncedPreviewAudioUrl);
      audio.volume = Math.min(1, config.narrationVolume);
      const targetStartSec = Math.min(
        previewTimeSec,
        Math.max(0, timeline.totalDurationSec - 0.1),
      );
      if (targetStartSec > 0.05) {
        audio.addEventListener(
          "loadedmetadata",
          () => {
            audio.currentTime = targetStartSec;
          },
          { once: true },
        );
      }
      previewAudioRef.current = audio;
      audio.onended = () => {
        setIsPreviewPlaying(false);
        setPreviewTimeSec(0);
      };
      void audio.play().catch(() => {
        setIsPreviewPlaying(false);
      });
    }

    liveMusicRef.current = startLiveMusicPreview(
      config.musicMood,
      config.musicVolume,
    );

    const tick = (now: number) => {
      const audioEl = previewAudioRef.current;
      if (
        readyCount > 0 &&
        audioEl &&
        !audioEl.paused &&
        !audioEl.seeking &&
        audioEl.readyState >= 1
      ) {
        setPreviewTimeSec(audioEl.currentTime);
        rafId = requestAnimationFrame(tick);
        return;
      }

      const dt = (now - lastWall) / 1000;
      lastWall = now;
      setPreviewTimeSec((prev) => {
        const next = prev + dt;
        if (next >= timeline.totalDurationSec) {
          setIsPreviewPlaying(false);
          return 0;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      liveMusicRef.current?.stop();
      liveMusicRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreviewPlaying, syncedPreviewAudioUrl, readyCount]);

  function handleTogglePreview() {
    setVideoError(null);
    if (isPreviewPlaying) {
      setIsPreviewPlaying(false);
      return;
    }
    onStopOtherAudio();
    if (previewTimeSec >= timeline.totalDurationSec - 0.2) {
      setPreviewTimeSec(0);
    }
    setIsPreviewPlaying(true);
  }

  function handleScrub(nextSec: number) {
    setPreviewTimeSec(nextSec);
    if (previewAudioRef.current) {
      previewAudioRef.current.currentTime = nextSec;
    }
  }

  function handleJumpToShot(shotId: string, startSec: number) {
    setSelectedShotId(shotId);
    handleScrub(startSec + 0.02);
  }

  function handleStepShot(direction: -1 | 1) {
    if (timeline.allShots.length === 0) return;
    const currentIdx = timeline.allShots.findIndex(
      (s) => previewTimeSec >= s.startSec && previewTimeSec <= s.endSec,
    );
    const baseIdx = currentIdx >= 0 ? currentIdx : 0;
    const targetIdx = Math.max(
      0,
      Math.min(timeline.allShots.length - 1, baseIdx + direction),
    );
    const target = timeline.allShots[targetIdx];
    handleJumpToShot(target.shot.id, target.startSec);
  }

  // Shot editing handlers
  function handleUpdateShot(
    sceneId: string,
    shotId: string,
    patch: Partial<VideoShot>,
  ) {
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const currentShots =
      scene.shots ??
      timeline.segments.find((seg) => seg.scene.id === sceneId)?.shots.map((x) => x.shot) ??
      [];
    onUpdateSceneShots(
      sceneId,
      currentShots.map((sh) => (sh.id === shotId ? { ...sh, ...patch } : sh)),
    );
  }

  function handleAddShot(sceneId: string, afterShotId: string) {
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const currentShots =
      scene.shots ??
      timeline.segments.find((seg) => seg.scene.id === sceneId)?.shots.map((x) => x.shot) ??
      [];
    const idx = currentShots.findIndex((s) => s.id === afterShotId);
    const newShot: VideoShot = {
      id: `${sceneId}-shot-${Date.now().toString(36)}`,
      title: `لقطة ${currentShots.length + 1} · طاقة`,
      beatText: "",
      visualType: "abstract-pulse",
      cameraMotion: "zoom-in",
      transitionIn: "whip-pan",
      colorGrade: "cinematic-teal",
      durationWeight: 8,
      overlayTitle: "",
    };
    const next = [...currentShots];
    next.splice(idx >= 0 ? idx + 1 : next.length, 0, newShot);
    onUpdateSceneShots(sceneId, next);
    setSelectedShotId(newShot.id);
  }

  function handleDuplicateShot(sceneId: string, shotId: string) {
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const currentShots =
      scene.shots ??
      timeline.segments.find((seg) => seg.scene.id === sceneId)?.shots.map((x) => x.shot) ??
      [];
    const idx = currentShots.findIndex((s) => s.id === shotId);
    if (idx < 0) return;
    const copy: VideoShot = {
      ...currentShots[idx],
      id: `${sceneId}-shot-${Date.now().toString(36)}`,
      title: `${currentShots[idx].title} (نسخة)`,
    };
    const next = [...currentShots];
    next.splice(idx + 1, 0, copy);
    onUpdateSceneShots(sceneId, next);
    setSelectedShotId(copy.id);
  }

  function handleMoveShot(sceneId: string, shotId: string, direction: -1 | 1) {
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const currentShots =
      scene.shots ??
      timeline.segments.find((seg) => seg.scene.id === sceneId)?.shots.map((x) => x.shot) ??
      [];
    const idx = currentShots.findIndex((s) => s.id === shotId);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= currentShots.length) return;
    const next = [...currentShots];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    onUpdateSceneShots(sceneId, next);
  }

  function handleDeleteShot(sceneId: string, shotId: string) {
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const currentShots =
      scene.shots ??
      timeline.segments.find((seg) => seg.scene.id === sceneId)?.shots.map((x) => x.shot) ??
      [];
    if (currentShots.length <= 1) return;
    onUpdateSceneShots(
      sceneId,
      currentShots.filter((s) => s.id !== shotId),
    );
  }

  async function handleRenderFullVideo() {
    if (isRendering || timeline.segments.length === 0) return;
    setVideoError(null);
    setIsPreviewPlaying(false);
    onStopOtherAudio();

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsRendering(true);
    setRenderProgress({
      ratio: 0,
      label: timeline.allShots[0]
        ? `${timeline.allShots[0].scene.title} — ${timeline.allShots[0].shot.title}`
        : "",
    });

    try {
      const result = await renderCompleteVideo({
        scenes,
        clipsBySceneId: activeVoiceClips,
        storyTitle,
        pacing,
        config,
        signal: controller.signal,
        onProgress: (ratio, label) => {
          setRenderProgress({ ratio, label });
        },
      });
      setRenderedVideo((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return result;
      });
    } catch (err) {
      if (err instanceof Error && err.message === "تم إلغاء إنشاء الفيديو.") {
        return;
      }
      setVideoError(
        err instanceof Error
          ? err.message
          : "حدث خطأ أثناء تجميع وتصدير الفيديو الكامل.",
      );
    } finally {
      setIsRendering(false);
      abortControllerRef.current = null;
    }
  }

  function handleDownloadVideo() {
    if (!renderedVideo) return;
    const safeTitle = storyTitle
      .replace(/[\\/:*?"<>|]/g, "-")
      .slice(0, 48)
      .trim();
    triggerBlobDownload(
      renderedVideo.blob,
      `${safeTitle || "فيديو-وثائقي"}-${config.resolution}.${renderedVideo.fileExt}`,
    );
  }

  const activePlayheadShot =
    timeline.allShots.find(
      (sh) => previewTimeSec >= sh.startSec && previewTimeSec <= sh.endSec,
    ) ?? timeline.allShots[0];

  const inspectedShotSeg =
    timeline.allShots.find((sh) => sh.shot.id === selectedShotId) ??
    activePlayheadShot;

  const dims = getVideoDimensions(config.aspectRatio, config.resolution);
  const estimatedSizeMb = estimateVideoSizeMb(
    timeline.totalDurationSec,
    config.resolution,
    config.qualityPreset ?? "compact",
    readyCount > 0 || config.musicMood !== "none" || config.sfxEnabled,
  );

  return (
    <section
      id="video-section"
      className="mt-10 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7"
    >
      {/* Studio Header & Format Toolbar */}
      <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-teal-800">
            <span>محرّر الفيديو والمونتاج الكامل</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {timeline.segments.length} مشاهد · {timeline.allShots.length} لقطة متحركة
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {dims.width}×{dims.height} ({formatDuration(timeline.totalDurationSec)})
            </span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-900">
            استوديو الإخراج والمونتاج الوثائقي المتكامل
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            لقطات متحركة متعدّدة داخل كل مشهد، حركات كاميرا، انتقالات، تلوين سينمائي، موسيقى خلفية ومؤثرات صوتية مدمجة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={config.shotDensity}
            disabled={isRendering}
            aria-label="كثافة وتعدّد اللقطات"
            onChange={(e) => {
              const nextDensity = e.target.value as ShotDensity;
              setConfig((prev) => ({ ...prev, shotDensity: nextDensity }));
              onAutoDirectAllShots(nextDensity);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
          >
            {Object.entries(SHOT_DENSITY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={isRendering}
            onClick={() => onAutoDirectAllShots(config.shotDensity)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-900 transition-colors hover:bg-teal-100 whitespace-nowrap shrink-0"
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span>إعادة توزيع اللقطات ذكيًا</span>
          </button>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: "16:9", label: "16:9 يوتيوب" },
                { id: "9:16", label: "9:16 ريلز" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isRendering}
                onClick={() =>
                  setConfig((prev) => ({ ...prev, aspectRatio: opt.id }))
                }
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  config.aspectRatio === opt.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(["1080p", "720p", "480p"] as const).map((res) => (
              <button
                key={res}
                type="button"
                disabled={isRendering}
                onClick={() =>
                  setConfig((prev) => ({ ...prev, resolution: res }))
                }
                className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  config.resolution === res
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {res}
              </button>
            ))}
          </div>

          <select
            value={config.qualityPreset ?? "compact"}
            disabled={isRendering}
            aria-label="حجم وجودة ملف MP4"
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                qualityPreset: e.target.value as VideoQualityPreset,
              }))
            }
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
          >
            {Object.entries(VIDEO_QUALITY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main 2-Column NLE Stage: Theater Canvas Preview + Inspector */}
      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Preview Monitor (7 cols) */}
        <div className="lg:col-span-7 overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-4 py-2 text-xs text-slate-300">
            <span className="truncate font-medium">
              {activePlayheadShot
                ? `${activePlayheadShot.scene.title} · ${activePlayheadShot.shot.title}`
                : "معاينة الفيديو"}
            </span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
              {readyCount > 0
                ? `الصوت مدمج (${readyCount}/${scenes.length})`
                : "وضع المعاينة البصرية"}
            </span>
          </div>

          <div className="bg-slate-950 p-2 sm:p-3">
            <div
              className={`mx-auto w-full ${
                config.aspectRatio === "9:16"
                  ? "max-w-[300px] aspect-[9/16]"
                  : "aspect-video"
              }`}
            >
              <canvas
                ref={canvasRef}
                className="h-full w-full block rounded-md object-contain"
              />
            </div>
          </div>

          {/* Transport & Step Controls */}
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 bg-slate-900 px-4 py-3 text-xs text-slate-200">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStepShot(-1)}
                disabled={isRendering || timeline.allShots.length === 0}
                aria-label="اللقطة السابقة"
                title="اللقطة السابقة"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleTogglePreview}
                disabled={isRendering || timeline.segments.length === 0}
                aria-label={isPreviewPlaying ? "إيقاف المعاينة" : "تشغيل المعاينة"}
                className="flex h-8 w-9 items-center justify-center rounded-md bg-teal-600 text-white transition-colors hover:bg-teal-500 disabled:opacity-50"
              >
                {isPreviewPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleStepShot(1)}
                disabled={isRendering || timeline.allShots.length === 0}
                aria-label="اللقطة التالية"
                title="اللقطة التالية"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(0.1, timeline.totalDurationSec)}
              step={0.05}
              value={previewTimeSec}
              disabled={isRendering}
              onChange={(e) => handleScrub(Number(e.target.value))}
              aria-label="شريط وقت المعاينة"
              className="h-1.5 flex-1 min-w-[120px] cursor-pointer accent-teal-500"
            />

            <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0">
              {formatDuration(previewTimeSec)} / {formatDuration(timeline.totalDurationSec)}
            </span>
          </div>
        </div>

        {/* Multi-Tab Editor & Mixer Inspector (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: "shot", label: "تحرير اللقطة", Icon: Sliders },
                { id: "audio", label: "الموسيقى والصوت", Icon: Music },
                { id: "style", label: "الترجمة والمظهر", Icon: Captions },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setInspectorTab(id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  inspectorTab === id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {inspectorTab === "shot" && inspectedShotSeg && (
            <ShotEditorPanel
              scene={inspectedShotSeg.scene}
              shot={inspectedShotSeg.shot}
              shotIndex={inspectedShotSeg.shotIndexInScene}
              totalShotsInScene={
                timeline.segments[inspectedShotSeg.sceneIndex]?.shots.length ?? 1
              }
              shotDurationSec={inspectedShotSeg.endSec - inspectedShotSeg.startSec}
              onUpdateShot={handleUpdateShot}
              onAddShot={handleAddShot}
              onDuplicateShot={handleDuplicateShot}
              onMoveShot={handleMoveShot}
              onDeleteShot={handleDeleteShot}
            />
          )}

          {inspectorTab === "audio" && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-800">
                  الموسيقى التصويرية الخلفية
                </span>
                <select
                  value={config.musicMood}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      musicMood: e.target.value as MusicMood,
                    }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {Object.entries(MUSIC_MOOD_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-700">
                    مستوى صوت الموسيقى الخلفية
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {Math.round(config.musicVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.02}
                  disabled={config.musicMood === "none"}
                  value={config.musicVolume}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      musicVolume: Number(e.target.value),
                    }))
                  }
                  className="mt-1.5 w-full cursor-pointer accent-teal-700"
                />
              </label>

              <label className="block">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-700">
                    مستوى صوت التعليق والراوي
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {Math.round(config.narrationVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.4}
                  step={0.05}
                  value={config.narrationVolume}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      narrationVolume: Number(e.target.value),
                    }))
                  }
                  className="mt-1.5 w-full cursor-pointer accent-teal-700"
                />
              </label>

              <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 cursor-pointer">
                <div>
                  <div className="font-semibold text-slate-800">
                    مؤثرات صوتية للانتقالات (Whoosh & Impact)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    تُضاف تلقائيًا عند القطع بين المشاهد واللقطات أثناء التصدير.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.sfxEnabled}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      sfxEnabled: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-teal-700"
                />
              </label>
            </div>
          )}

          {inspectorTab === "style" && (
            <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 cursor-pointer">
                <span className="font-semibold text-slate-800">
                  إظهار الترجمة العربية المتزامنة
                </span>
                <input
                  type="checkbox"
                  checked={config.showSubtitles}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      showSubtitles: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-teal-700"
                />
              </label>

              {config.showSubtitles && (
                <label className="block">
                  <span className="font-medium text-slate-700">نمط عرض الترجمة</span>
                  <select
                    value={config.subtitleStyle}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        subtitleStyle: e.target.value as SubtitleStyle,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    {Object.entries(SUBTITLE_STYLE_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer">
                  <span className="font-medium text-slate-700">
                    بطاقات العناوين المتحركة
                  </span>
                  <input
                    type="checkbox"
                    checked={config.showTitleCards}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        showTitleCards: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-teal-700"
                  />
                </label>

                <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer">
                  <span className="font-medium text-slate-700">
                    شريط الذبذبة الصوتية
                  </span>
                  <input
                    type="checkbox"
                    checked={config.showWaveform}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        showWaveform: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-teal-700"
                  />
                </label>

                <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer">
                  <span className="font-medium text-slate-700">
                    تحبّب سينمائي (Film Grain)
                  </span>
                  <input
                    type="checkbox"
                    checked={config.filmGrain}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        filmGrain: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-teal-700"
                  />
                </label>

                <label className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-700">
                    <span>تعتيم الحواف</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(config.vignetteStrength * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={config.vignetteStrength}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        vignetteStrength: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full cursor-pointer accent-teal-700"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full-Width Interactive Multi-Track Timeline */}
      <div className="mt-6 space-y-3">
        <VideoTimelineCanvas
          timeline={timeline}
          currentTimeSec={previewTimeSec}
          selectedShotId={inspectedShotSeg?.shot.id ?? null}
          onSeek={handleScrub}
          onSelectShot={(_sceneId, shotId) => {
            setSelectedShotId(shotId);
            setInspectorTab("shot");
          }}
        />

        {/* Horizontal Storyboard Shot Cards Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2">
          {timeline.allShots.map((shotSeg) => {
            const isSelected = shotSeg.shot.id === inspectedShotSeg?.shot.id;
            const isPlayingHere =
              previewTimeSec >= shotSeg.startSec &&
              previewTimeSec <= shotSeg.endSec;
            const visualInfo = SHOT_VISUAL_LABELS[shotSeg.shot.visualType];
            const spanSec = shotSeg.endSec - shotSeg.startSec;

            return (
              <button
                key={shotSeg.shot.id}
                type="button"
                onClick={() => {
                  handleJumpToShot(shotSeg.shot.id, shotSeg.startSec);
                  setInspectorTab("shot");
                }}
                className={`min-w-[175px] max-w-[195px] shrink-0 rounded-lg border p-2.5 text-right transition-colors ${
                  isSelected
                    ? "border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/20"
                    : isPlayingHere
                      ? "border-slate-400 bg-slate-50"
                      : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-teal-800 truncate">
                    <span className="font-mono text-slate-400 ml-1">
                      #{String(shotSeg.globalShotIndex + 1).padStart(2, "0")}
                    </span>
                    {visualInfo.short}
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums shrink-0">
                    {spanSec.toFixed(1)}ث
                  </span>
                </div>
                <div className="mt-1 truncate text-xs font-bold text-slate-900">
                  {shotSeg.shot.overlayTitle || shotSeg.scene.title}
                </div>
                {shotSeg.shot.beatText && (
                  <div className="mt-0.5 truncate text-[11px] text-slate-600">
                    {shotSeg.shot.beatText}
                  </div>
                )}
                <div className="mt-1 truncate text-[11px] text-slate-500">
                  {CAMERA_MOTION_LABELS[shotSeg.shot.cameraMotion].split(" (")[0]} ·{" "}
                  {SHOT_TRANSITION_LABELS[shotSeg.shot.transitionIn].split(" (")[0]}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {videoError && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {videoError}
        </div>
      )}

      {/* Render Action & Exported Video Player */}
      <div className="mt-5 border-t border-slate-100 pt-5 space-y-4">
        {isRendering ? (
          <div className="space-y-2.5 rounded-xl border border-teal-200 bg-teal-50/70 p-4">
            <div className="flex items-center justify-between gap-3 text-xs font-semibold text-teal-900">
              <span className="flex items-center gap-2 min-w-0">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-700" />
                <span className="truncate">
                  جارٍ تصدير المونتاج الكامل: {renderProgress.label}
                </span>
              </span>
              <span className="font-mono tabular-nums shrink-0">
                {formatDuration(renderProgress.ratio * timeline.totalDurationSec)} /{" "}
                {formatDuration(timeline.totalDurationSec)} ·{" "}
                {Math.round(renderProgress.ratio * 100)}%
              </span>
            </div>
            <progress
              value={Math.round(renderProgress.ratio * 100)}
              max={100}
              className="h-2.5 w-full overflow-hidden rounded-full accent-teal-700 [&::-webkit-progress-bar]:bg-teal-100 [&::-webkit-progress-value]:bg-teal-700 [&::-moz-progress-bar]:bg-teal-700"
            />
            <button
              type="button"
              onClick={() => abortControllerRef.current?.abort()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3.5 py-1.5 text-xs font-medium text-teal-900 hover:bg-teal-50"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>إلغاء التصدير</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-slate-600">
              {readyCount > 0
                ? `جاهز للمونتاج النهائي: تعليق صوتي (${readyCount}/${scenes.length}) + ${timeline.allShots.length} لقطة متحركة · الحجم التقديري ~${estimatedSizeMb} MB (MP4).`
                : `جاهز للمعاينة البصرية (${timeline.allShots.length} لقطة متحركة) · الحجم التقديري ~${estimatedSizeMb} MB (MP4). ولّد التعليق الصوتي لدمجه في التصدير النهائي.`}
            </div>

            <button
              type="button"
              onClick={handleRenderFullVideo}
              disabled={timeline.segments.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Film className="h-4 w-4" />
              <span>
                {readyCount > 0
                  ? `تصدير MP4 مضغوط (${config.resolution})`
                  : `تصدير المونتاج MP4 (${config.resolution})`}
              </span>
            </button>
          </div>
        )}

        {renderedVideo && !isRendering && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-800">
              <span className="inline-flex items-center gap-1.5">
                <Video className="h-4 w-4 text-teal-700" />
                <span>الفيديو الكامل جاهز للتشغيل والتحميل</span>
              </span>
              <span className="font-mono text-slate-500 tabular-nums">
                {formatDuration(renderedVideo.durationSec)} ·{" "}
                {config.resolution} · {renderedVideo.fileExt.toUpperCase()} ·{" "}
                {formatFileSizeMb(renderedVideo.sizeBytes)}
              </span>
            </div>

            <video
              controls
              src={renderedVideo.url}
              className="w-full rounded-lg bg-black max-h-[420px]"
            />

            <button
              type="button"
              onClick={handleDownloadVideo}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>
                تحميل الفيديو ({config.resolution} · {renderedVideo.fileExt.toUpperCase()} ·{" "}
                {formatFileSizeMb(renderedVideo.sizeBytes)})
              </span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
