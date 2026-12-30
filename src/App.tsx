import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { MasterExportPanel } from "./components/MasterExportPanel";
import { SceneCard } from "./components/SceneCard";
import { TopBar } from "./components/TopBar";
import { VoiceSelectorPanel } from "./components/VoiceSelectorPanel";
import {
  DEFAULT_LINGUISTIC_NOTES,
  DEFAULT_PACING,
  DEFAULT_RAW_SCRIPT,
  DEFAULT_STORY_SCENES,
  DEFAULT_STORY_TITLE,
  DEFAULT_VOICE_ID,
  SAMPLE_WITH_QURAN_SCRIPT,
  STORY_PRESETS,
  type StoryPreset,
} from "./data/defaultStory";
import { DELIVERY_STYLE_LABELS, NARRATOR_VOICES } from "./data/voices";
import type {
  DeliveryStyle,
  GeneratedClip,
  NarratorVoiceProfile,
  PacingPreset,
  SavedNarratorTake,
  StoryScene,
  VoiceId,
} from "./types/narration";
import {
  loadPersistedAudioState,
  savePersistedAudioState,
} from "./utils/audioStorage";
import { ensureSceneShots } from "./utils/shotDirector";
import {
  downloadAllClipsAsZip,
  downloadAllTakesAsZip,
  downloadMergedNarrationMp3,
  downloadMp3FromBase64,
  getWavDurationFromBase64,
  mergeSceneAudioToWav,
  type Mp3Bitrate,
} from "./utils/wavAudio";

type EnhanceMode = "storytelling" | "quran_check" | "dramatic";

export default function App() {
  const [storyTitle, setStoryTitle] = useState<string>(DEFAULT_STORY_TITLE);
  const [rawScript, setRawScript] = useState<string>(DEFAULT_RAW_SCRIPT);
  const [scenes, setScenes] = useState<StoryScene[]>(() =>
    ensureSceneShots(DEFAULT_STORY_SCENES, DEFAULT_STORY_TITLE),
  );
  const [linguisticNotes, setLinguisticNotes] = useState<string>(
    DEFAULT_LINGUISTIC_NOTES,
  );

  const [isRawEditorOpen, setIsRawEditorOpen] = useState<boolean>(false);
  const [enhanceMode, setEnhanceMode] = useState<EnhanceMode>("storytelling");
  const [isEnhancing, setIsEnhancing] = useState<boolean>(false);

  const [selectedVoiceId, setSelectedVoiceId] = useState<VoiceId>(DEFAULT_VOICE_ID);
  const [pacing, setPacing] = useState<PacingPreset>(DEFAULT_PACING);

  // Keyed by `${voiceId}::${sceneId}` so every narrator's generated clips stay preserved
  const [clipsStore, setClipsStore] = useState<Record<string, GeneratedClip>>({});
  const [voicePreviews, setVoicePreviews] = useState<Partial<Record<VoiceId, string>>>({});
  const [savedTakes, setSavedTakes] = useState<SavedNarratorTake[]>([]);
  const [activeTakeId, setActiveTakeId] = useState<string | null>(null);

  const [generatingSceneId, setGeneratingSceneId] = useState<string | null>(null);
  const [isGeneratingAll, setIsGeneratingAll] = useState<boolean>(false);
  const [generationProgress, setGenerationProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number | null>(null);

  const [previewingVoiceId, setPreviewingVoiceId] = useState<VoiceId | null>(null);
  const [playingPreviewId, setPlayingPreviewId] = useState<VoiceId | null>(null);
  const [playingSceneId, setPlayingSceneId] = useState<string | null>(null);
  const [isPlayingMaster, setIsPlayingMaster] = useState<boolean>(false);
  const [activeSequenceSceneId, setActiveSequenceSceneId] = useState<string | null>(null);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [isConvertingMp3, setIsConvertingMp3] = useState<boolean>(false);
  const [downloadingSceneId, setDownloadingSceneId] = useState<string | null>(null);
  const [mp3Bitrate, setMp3Bitrate] = useState<Mp3Bitrate>(96);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const masterAudioRef = useRef<HTMLAudioElement | null>(null);
  const cancelBatchRef = useRef<boolean>(false);
  const hasHydratedAudioRef = useRef<boolean>(false);

  const selectedVoice = useMemo(
    () => NARRATOR_VOICES.find((v) => v.id === selectedVoiceId) ?? NARRATOR_VOICES[0],
    [selectedVoiceId],
  );

  // Clips belonging strictly to the currently selected narrator voice
  const activeVoiceClips = useMemo(() => {
    const map: Record<string, GeneratedClip> = {};
    for (const scene of scenes) {
      const clip = clipsStore[`${selectedVoiceId}::${scene.id}`];
      if (clip) {
        map[scene.id] = clip;
      }
    }
    return map;
  }, [clipsStore, scenes, selectedVoiceId]);

  const readyCount = useMemo(
    () => Object.keys(activeVoiceClips).length,
    [activeVoiceClips],
  );

  // Compute merged master WAV Blob URL and scene timing offsets whenever active clips or pauses change
  const { masterAudioUrl, totalDurationSec, sceneTimeRanges } = useMemo(() => {
    if (readyCount === 0) {
      return {
        masterAudioUrl: null as string | null,
        totalDurationSec: 0,
        sceneTimeRanges: [] as Array<{ sceneId: string; start: number; end: number }>,
      };
    }

    const { wavBytes, totalDurationSec: duration } = mergeSceneAudioToWav(
      scenes,
      activeVoiceClips,
    );
    const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);

    const ranges: Array<{ sceneId: string; start: number; end: number }> = [];
    let cursor = 0;
    const readyScenes = scenes.filter((s) => Boolean(activeVoiceClips[s.id]));
    readyScenes.forEach((scene, idx) => {
      const clip = activeVoiceClips[scene.id];
      const start = cursor;
      const end = start + clip.durationSec;
      ranges.push({ sceneId: scene.id, start, end });
      cursor = end;
      if (idx < readyScenes.length - 1 && scene.pauseAfterMs > 0) {
        cursor += scene.pauseAfterMs / 1000;
      }
    });

    return {
      masterAudioUrl: url,
      totalDurationSec: duration,
      sceneTimeRanges: ranges,
    };
  }, [activeVoiceClips, readyCount, scenes]);

  useEffect(() => {
    return () => {
      if (masterAudioUrl) {
        URL.revokeObjectURL(masterAudioUrl);
      }
    };
  }, [masterAudioUrl]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      loadPersistedAudioState(),
      fetch("/presets/general-galaxy-puck.json")
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null) as Promise<{ clips?: Record<string, GeneratedClip> } | null>,
    ]).then(([saved, presetAudio]) => {
      if (!active) return;

      const bundledClips = presetAudio?.clips ?? {};
      const savedClips = saved?.clipsStore ?? {};
      const mergedClips: Record<string, GeneratedClip> = {
        ...bundledClips,
        ...savedClips,
      };

      if (Object.keys(mergedClips).length > 0) {
        setClipsStore((prev) => ({ ...mergedClips, ...prev }));
      }
      if (saved?.voicePreviews && Object.keys(saved.voicePreviews).length > 0) {
        setVoicePreviews((prev) => ({ ...saved.voicePreviews, ...prev }));
      }

      const savedTakesList = Array.isArray(saved?.savedTakes) ? [...saved.savedTakes] : [];
      const hasBundledTake = savedTakesList.some(
        (t) => t.id === "Puck-general-galaxy-studio" || (t.voiceId === "Puck" && Boolean(t.clipsBySceneId["galaxy-1-hook"])),
      );
      if (!hasBundledTake && Object.keys(bundledClips).length >= 6) {
        const puckVoice = NARRATOR_VOICES.find((v) => v.id === "Puck");
        const galaxyPreset = STORY_PRESETS.find((p) => p.id === "general-galaxy-ad");
        if (puckVoice && galaxyPreset) {
          const takeClips: Record<string, GeneratedClip> = {};
          for (const scene of galaxyPreset.scenes) {
            const clip = mergedClips[`Puck::${scene.id}`];
            if (clip) takeClips[scene.id] = clip;
          }
          if (Object.keys(takeClips).length === galaxyPreset.scenes.length) {
            savedTakesList.unshift({
              id: "Puck-general-galaxy-studio",
              voiceId: "Puck",
              voiceNameAr: puckVoice.arabicName,
              pacing: "flowing",
              storyTitle: galaxyPreset.title,
              createdAt: Date.now(),
              scenes: galaxyPreset.scenes,
              clipsBySceneId: takeClips,
            });
          }
        }
      }

      if (savedTakesList.length > 0) {
        setSavedTakes((prev) => (prev.length > 0 ? prev : savedTakesList));
      }
      hasHydratedAudioRef.current = true;
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hasHydratedAudioRef.current) return;
    void savePersistedAudioState({ clipsStore, voicePreviews, savedTakes });
  }, [clipsStore, voicePreviews, savedTakes]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  function stopCurrentAudio() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.ontimeupdate = null;
      audioRef.current = null;
    }
    if (masterAudioRef.current && !masterAudioRef.current.paused) {
      masterAudioRef.current.pause();
    }
    setPlayingSceneId(null);
    setPlayingPreviewId(null);
    setIsPlayingMaster(false);
    setActiveSequenceSceneId(null);
  }

  function playBase64Audio(
    base64: string,
    options: {
      onEnded: () => void;
    },
  ) {
    stopCurrentAudio();
    const audio = new Audio(`data:audio/wav;base64,${base64}`);
    audio.onended = () => {
      options.onEnded();
    };
    audio.onerror = () => {
      setErrorMessage("تعذّر تشغيل الملف الصوتي في المتصفح.");
      options.onEnded();
    };
    audioRef.current = audio;
    void audio.play().catch(() => {
      setErrorMessage("تعذّر بدء تشغيل الصوت. يرجى النقر مرة أخرى.");
      options.onEnded();
    });
  }

  async function waitWithCountdown(totalSec: number, showNotice: boolean): Promise<boolean> {
    for (let remaining = totalSec; remaining > 0; remaining--) {
      if (cancelBatchRef.current) {
        setCooldownSeconds(null);
        return false;
      }
      if (showNotice) {
        setCooldownSeconds(remaining);
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    setCooldownSeconds(null);
    return !cancelBatchRef.current;
  }

  async function requestSceneTts(
    scene: StoryScene,
    voice: NarratorVoiceProfile,
    currentPacing: PacingPreset,
  ): Promise<GeneratedClip> {
    const res = await fetch("/api/tts/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: scene.text,
        voiceName: voice.id,
        narratorStyleEn: voice.stylePromptEn,
        deliveryCueEn: scene.deliveryCueEn,
        pacing: currentPacing,
        isQuranic: scene.isQuranic,
      }),
    });

    const data = (await res.json()) as {
      audioBase64?: string;
      error?: string;
      retryAfterSec?: number;
      quotaType?: "daily" | "rate_limit";
    };

    if (!res.ok || !data.audioBase64) {
      const error = new Error(data.error || "فشل توليد الصوت لهذا المقطع.") as Error & {
        status?: number;
        retryAfterSec?: number;
        quotaType?: "daily" | "rate_limit";
      };
      error.status = res.status;
      error.retryAfterSec = data.retryAfterSec;
      error.quotaType = data.quotaType;
      throw error;
    }

    const durationSec = getWavDurationFromBase64(data.audioBase64);
    return {
      sceneId: scene.id,
      voiceId: voice.id,
      audioBase64: data.audioBase64,
      durationSec,
      createdAt: Date.now(),
      textSnapshot: scene.text,
    };
  }

  async function handlePreviewVoice(voice: NarratorVoiceProfile) {
    setErrorMessage(null);
    if (playingPreviewId === voice.id) {
      stopCurrentAudio();
      return;
    }

    const cached = voicePreviews[voice.id];
    if (cached) {
      setPlayingPreviewId(voice.id);
      playBase64Audio(cached, {
        onEnded: () => setPlayingPreviewId(null),
      });
      return;
    }

    try {
      setPreviewingVoiceId(voice.id);
      const res = await fetch("/api/tts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: voice.sampleText,
          voiceName: voice.id,
          narratorStyleEn: voice.stylePromptEn,
          deliveryCueEn: "Engaging Arabic narrative voice audition",
          pacing,
          isQuranic: false,
        }),
      });
      const data = (await res.json()) as { audioBase64?: string; error?: string };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || "تعذّر تحضير عيّنة الصوت.");
      }
      const b64 = data.audioBase64;
      setVoicePreviews((prev) => ({ ...prev, [voice.id]: b64 }));
      setPlayingPreviewId(voice.id);
      playBase64Audio(b64, {
        onEnded: () => setPlayingPreviewId(null),
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "حدث خطأ أثناء معاينة الصوت.",
      );
    } finally {
      setPreviewingVoiceId(null);
    }
  }

  async function handleGenerateSingle(scene: StoryScene) {
    setErrorMessage(null);
    try {
      setGeneratingSceneId(scene.id);
      const clip = await requestSceneTts(scene, selectedVoice, pacing);
      setClipsStore((prev) => ({
        ...prev,
        [`${selectedVoice.id}::${scene.id}`]: clip,
      }));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "تعذّر توليد صوت المقطع.",
      );
    } finally {
      setGeneratingSceneId(null);
    }
  }

  async function handleGenerateAll() {
    if (scenes.length === 0 || isGeneratingAll) return;
    setErrorMessage(null);
    stopCurrentAudio();
    cancelBatchRef.current = false;
    setIsGeneratingAll(true);
    setCooldownSeconds(null);
    setGenerationProgress({ current: 0, total: scenes.length });

    const voiceSnapshot = selectedVoice;
    const pacingSnapshot = pacing;
    const scenesSnapshot = [...scenes];
    const generatedForTake: Record<string, GeneratedClip> = {};
    let madeNetworkCall = false;

    try {
      for (let i = 0; i < scenesSnapshot.length; i++) {
        if (cancelBatchRef.current) break;
        const scene = scenesSnapshot[i];
        setGenerationProgress({ current: i + 1, total: scenesSnapshot.length });

        const existingClip = clipsStore[`${voiceSnapshot.id}::${scene.id}`];
        if (existingClip && existingClip.textSnapshot === scene.text) {
          generatedForTake[scene.id] = existingClip;
          continue;
        }

        // Polite spacing between consecutive network requests to avoid bursting RPM limits
        if (madeNetworkCall) {
          const ok = await waitWithCountdown(4, false);
          if (!ok) break;
        }

        setGeneratingSceneId(scene.id);
        let clip: GeneratedClip | null = null;
        let attempt = 0;

        while (!clip && !cancelBatchRef.current) {
          try {
            madeNetworkCall = true;
            clip = await requestSceneTts(scene, voiceSnapshot, pacingSnapshot);
          } catch (err) {
            const typedErr = err as Error & {
              status?: number;
              retryAfterSec?: number;
              quotaType?: "daily" | "rate_limit";
            };
            const isDailyExhausted = typedErr.quotaType === "daily";
            const isRateLimit =
              !isDailyExhausted &&
              (typedErr.status === 429 ||
                typedErr.message.includes("حد الطلبات المؤقت"));
            const isHighDemand = typedErr.status === 503;

            if (isRateLimit && attempt < 3) {
              attempt += 1;
              const waitSec = Math.max(
                typedErr.retryAfterSec ?? 20,
                15 * attempt,
              );
              const continued = await waitWithCountdown(waitSec, true);
              if (!continued) break;
            } else if (isHighDemand && attempt < 2) {
              attempt += 1;
              const continued = await waitWithCountdown(6, true);
              if (!continued) break;
            } else {
              throw err;
            }
          }
        }

        if (!clip) break;
        generatedForTake[scene.id] = clip;

        setClipsStore((prev) => ({
          ...prev,
          [`${voiceSnapshot.id}::${scene.id}`]: clip,
        }));
      }

      if (Object.keys(generatedForTake).length > 0) {
        const takeId = `${voiceSnapshot.id}-${Date.now()}`;
        const newTake: SavedNarratorTake = {
          id: takeId,
          voiceId: voiceSnapshot.id,
          voiceNameAr: voiceSnapshot.arabicName,
          pacing: pacingSnapshot,
          storyTitle,
          createdAt: Date.now(),
          scenes: scenesSnapshot,
          clipsBySceneId: generatedForTake,
        };

        setSavedTakes((prev) => {
          const filtered = prev.filter((t) => t.voiceId !== voiceSnapshot.id);
          return [newTake, ...filtered];
        });
        setActiveTakeId(takeId);
      }
    } catch (err) {
      if (Object.keys(generatedForTake).length > 0) {
        const takeId = `${voiceSnapshot.id}-${Date.now()}`;
        const partialTake: SavedNarratorTake = {
          id: takeId,
          voiceId: voiceSnapshot.id,
          voiceNameAr: voiceSnapshot.arabicName,
          pacing: pacingSnapshot,
          storyTitle,
          createdAt: Date.now(),
          scenes: scenesSnapshot,
          clipsBySceneId: generatedForTake,
        };
        setSavedTakes((prev) => {
          const filtered = prev.filter((t) => t.voiceId !== voiceSnapshot.id);
          return [partialTake, ...filtered];
        });
      }
      setErrorMessage(
        err instanceof Error
          ? `${err.message} (المقاطع التي تمّ توليدها محفوظة؛ اضغط «توليد القصة كاملة» لاستكمال الباقي فقط.)`
          : "توقّف التوليد بسبب خطأ في الاتصال.",
      );
    } finally {
      setCooldownSeconds(null);
      setGeneratingSceneId(null);
      setIsGeneratingAll(false);
      setGenerationProgress(null);
    }
  }

  function handleTogglePlayScene(sceneId: string) {
    if (playingSceneId === sceneId) {
      stopCurrentAudio();
      return;
    }
    const clip = activeVoiceClips[sceneId];
    if (!clip) return;
    setPlayingSceneId(sceneId);
    playBase64Audio(clip.audioBase64, {
      onEnded: () => setPlayingSceneId(null),
    });
  }

  function handleTogglePlayMaster() {
    const masterEl = masterAudioRef.current;
    if (!masterEl || !masterAudioUrl) return;
    if (!masterEl.paused) {
      masterEl.pause();
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingSceneId(null);
    setPlayingPreviewId(null);
    void masterEl.play().catch(() => {
      setIsPlayingMaster(false);
      setActiveSequenceSceneId(null);
    });
  }

  function handleMasterPlay() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingSceneId(null);
    setPlayingPreviewId(null);
    setIsPlayingMaster(true);
  }

  function handleMasterPauseOrEnd() {
    setIsPlayingMaster(false);
    setActiveSequenceSceneId(null);
  }

  function handleMasterTimeUpdate() {
    const masterEl = masterAudioRef.current;
    if (!masterEl) return;
    const t = masterEl.currentTime;
    const match = sceneTimeRanges.find((r) => t >= r.start && t <= r.end);
    setActiveSequenceSceneId(match ? match.sceneId : null);
  }

  async function handleEnhanceScript() {
    if (!rawScript.trim() || isEnhancing) return;
    setErrorMessage(null);
    setIsEnhancing(true);

    try {
      const res = await fetch("/api/script/enhance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: rawScript,
          mode: enhanceMode,
        }),
      });
      const data = (await res.json()) as {
        storyTitle?: string;
        linguisticNotes?: string;
        scenes?: Array<{
          title: string;
          text: string;
          deliveryStyle: string;
          deliveryCueEn: string;
          pauseAfterMs: number;
          isQuranic: boolean;
          quranReference?: string;
        }>;
        error?: string;
      };

      if (!res.ok || !Array.isArray(data.scenes) || data.scenes.length === 0) {
        throw new Error(data.error || "تعذّر تحليل وتشكيل النص.");
      }

      const validStyles = new Set<string>(Object.keys(DELIVERY_STYLE_LABELS));
      const nextScenes: StoryScene[] = data.scenes.map((s, idx) => {
        const style: DeliveryStyle = validStyles.has(s.deliveryStyle)
          ? (s.deliveryStyle as DeliveryStyle)
          : "calm";
        return {
          id: `scene-${Date.now()}-${idx + 1}`,
          title: s.title || `المشهد ${idx + 1}`,
          text: s.text,
          deliveryStyle: style,
          deliveryCueEn:
            s.deliveryCueEn || DELIVERY_STYLE_LABELS[style].cueEn,
          pauseAfterMs:
            typeof s.pauseAfterMs === "number" ? s.pauseAfterMs : 700,
          isQuranic: Boolean(s.isQuranic),
          quranReference: s.quranReference || undefined,
        };
      });

      stopCurrentAudio();
      const nextTitle = data.storyTitle || "نص سردي مضبوط بالتشكيل";
      setStoryTitle(nextTitle);
      setLinguisticNotes(
        data.linguisticNotes || "تم ضبط التشكيل وتقسيم النص إلى مشاهد سردية.",
      );
      setScenes(ensureSceneShots(nextScenes, nextTitle));
      setIsRawEditorOpen(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "حدث خطأ أثناء ضبط النص.",
      );
    } finally {
      setIsEnhancing(false);
    }
  }

  function handleSelectPreset(preset: StoryPreset) {
    cancelBatchRef.current = true;
    stopCurrentAudio();
    setStoryTitle(preset.title);
    setRawScript(preset.rawScript);
    setScenes(ensureSceneShots(preset.scenes, preset.title));
    setLinguisticNotes(preset.linguisticNotes);
    if (preset.recommendedVoiceId) {
      setSelectedVoiceId(preset.recommendedVoiceId);
    }
    if (preset.recommendedPacing) {
      setPacing(preset.recommendedPacing);
    }
    setErrorMessage(null);
  }

  function handleUpdateScene(id: string, patch: Partial<StoryScene>) {
    setScenes((prev) =>
      prev.map((scene) => (scene.id === id ? { ...scene, ...patch } : scene)),
    );
  }

  function handleMoveScene(index: number, direction: -1 | 1) {
    setScenes((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  function handleDeleteScene(id: string) {
    if (scenes.length <= 1) return;
    setScenes((prev) => prev.filter((s) => s.id !== id));
  }

  function handleAddScene() {
    const num = scenes.length + 1;
    const newScene: StoryScene = {
      id: `scene-${Date.now()}`,
      title: `مشهد جديد ${num}`,
      text: "",
      deliveryStyle: "calm",
      deliveryCueEn: DELIVERY_STYLE_LABELS.calm.cueEn,
      pauseAfterMs: 700,
      isQuranic: false,
    };
    setScenes((prev) => [...prev, newScene]);
  }

  async function handleDownloadSingle(scene: StoryScene, index: number) {
    const clip = activeVoiceClips[scene.id];
    if (!clip || downloadingSceneId) return;
    const num = String(index + 1).padStart(2, "0");
    const safeTitle = scene.title.replace(/[\\/:*?"<>|]/g, "-");
    try {
      setDownloadingSceneId(scene.id);
      await downloadMp3FromBase64(
        clip.audioBase64,
        `${num}-${safeTitle}-${selectedVoice.arabicName}.mp3`,
        mp3Bitrate,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "تعذّر تحويل المقطع إلى MP3.",
      );
    } finally {
      setDownloadingSceneId(null);
    }
  }

  async function handleDownloadMerged() {
    if (readyCount === 0 || isConvertingMp3) return;
    const safeVoice = selectedVoice.arabicName.replace(/\s+/g, "-");
    try {
      setIsConvertingMp3(true);
      await downloadMergedNarrationMp3(
        scenes,
        activeVoiceClips,
        `التعليق-الكامل-${safeVoice}.mp3`,
        mp3Bitrate,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "تعذّر تحويل التعليق المجمّع إلى MP3.",
      );
    } finally {
      setIsConvertingMp3(false);
    }
  }

  async function handleDownloadZip() {
    if (readyCount === 0 || isZipping) return;
    try {
      setIsZipping(true);
      await downloadAllClipsAsZip(
        storyTitle,
        `${selectedVoice.arabicName} (${selectedVoice.id})`,
        scenes,
        activeVoiceClips,
        mp3Bitrate,
      );
    } catch {
      setErrorMessage("تعذّر إنشاء ملف ZIP بصيغة MP3. يرجى المحاولة مجددًا.");
    } finally {
      setIsZipping(false);
    }
  }

  async function handleDownloadAllTakesZip() {
    if (savedTakes.length === 0 || isZipping) return;
    try {
      setIsZipping(true);
      await downloadAllTakesAsZip(savedTakes, mp3Bitrate);
    } catch {
      setErrorMessage("تعذّر ضغط جميع النسخ الصوتية بصيغة MP3.");
    } finally {
      setIsZipping(false);
    }
  }

  function handleLoadTake(take: SavedNarratorTake) {
    stopCurrentAudio();
    setSelectedVoiceId(take.voiceId);
    setPacing(take.pacing);
    setStoryTitle(take.storyTitle);
    setScenes(ensureSceneShots(take.scenes, take.storyTitle));
    setClipsStore((prev) => {
      const merged = { ...prev };
      for (const [sceneId, clip] of Object.entries(take.clipsBySceneId)) {
        merged[`${take.voiceId}::${sceneId}`] = clip;
      }
      return merged;
    });
    setActiveTakeId(take.id);
  }

  return (
    <div id="top" className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        isGeneratingAll={isGeneratingAll}
        generationProgress={generationProgress}
        onGenerateAll={handleGenerateAll}
        hasScenes={scenes.some((s) => s.text.trim().length > 0)}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
        {/* Studio Header */}
        <section className="mb-8 border-b border-slate-200 pb-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                <span>إخراج السرد القصصي</span>
                <span aria-hidden="true">·</span>
                <span>ضبط التشكيل والآيات الكريمة</span>
                <span aria-hidden="true">·</span>
                <span>توحيد صوت الراوي والتصدير المجمّع</span>
              </div>
              <h1
                dir={/[\u0600-\u06FF]/.test(storyTitle) ? "rtl" : "ltr"}
                className={`mt-2 text-3xl font-bold leading-snug text-slate-900 sm:text-4xl [text-wrap:balance] ${
                  /[\u0600-\u06FF]/.test(storyTitle) ? "font-story" : "font-sans tracking-tight"
                }`}
              >
                {storyTitle}
              </h1>
              {linguisticNotes && (
                <p
                  dir={/[\u0600-\u06FF]/.test(linguisticNotes) ? "rtl" : "ltr"}
                  className="mt-2 text-sm text-slate-600"
                >
                  {linguisticNotes}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsRawEditorOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-4 w-4 text-teal-700" />
                <span>تحرير النص وضبط الآيات بالذكاء الاصطناعي</span>
                {isRawEditorOpen ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </button>

              {STORY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    storyTitle === preset.title
                      ? "border-teal-600 bg-teal-50 text-teal-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Expandable AI Script & Quranic Tashkeel Studio */}
          {isRawEditorOpen && (
            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    محرّر النص الكامل والمدقّق اللغوي القرآني
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    الصق أي نص سردي أو آيات كريمة؛ سيُشكَّل تشكيلًا دقيقًا ويُقسَّم إلى مشاهد جاهزة للتعليق الصوتي.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setRawScript(SAMPLE_WITH_QURAN_SCRIPT)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  <BookOpen className="h-3.5 w-3.5 text-teal-700" />
                  <span>تجربة نص مع آية كريمة</span>
                </button>
              </div>

              <textarea
                value={rawScript}
                onChange={(e) => setRawScript(e.target.value)}
                rows={5}
                dir={!rawScript.trim() || /[\u0600-\u06FF]/.test(rawScript) ? "rtl" : "ltr"}
                placeholder="اكتب أو الصق نص القصة هنا..."
                className={`mt-4 w-full rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none ${
                  !rawScript.trim() || /[\u0600-\u06FF]/.test(rawScript)
                    ? "font-story text-xl leading-[2.0]"
                    : "font-sans text-base leading-relaxed"
                }`}
              />

              <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1">
                  {(
                    [
                      { id: "storytelling", label: "سرد قصصي وتشكيل شامل" },
                      { id: "quran_check", label: "تدقيق وضبط الآيات الكريمة" },
                      { id: "dramatic", label: "تقطيع درامي مشوّق" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setEnhanceMode(m.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        enhanceMode === m.id
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleEnhanceScript}
                  disabled={isEnhancing || !rawScript.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isEnhancing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>جارٍ التشكيل والتقسيم...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>ضبط التشكيل وتجهيز المشاهد</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Error Notification */}
        {errorMessage && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="إغلاق التنبيه"
              className="rounded p-1 text-red-600 hover:bg-red-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Active Batch Generation Progress Strip */}
        {isGeneratingAll && generationProgress && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-teal-200 bg-teal-50/70 px-5 py-3.5 text-sm text-teal-900">
            <div className="flex items-center gap-3">
              <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              <span>
                {cooldownSeconds !== null ? (
                  <>
                    تهدئة مؤقتة لتفادي حد الطلبات: سيتم استئناف المقطع{" "}
                    <span className="font-mono tabular-nums">
                      {generationProgress.current} / {generationProgress.total}
                    </span>{" "}
                    تلقائيًا خلال{" "}
                    <strong className="font-mono tabular-nums">
                      {cooldownSeconds}
                    </strong>{" "}
                    ثانية...
                  </>
                ) : (
                  <>
                    جارٍ تسجيل القصة كاملةً بصوت الراوي{" "}
                    <strong>{selectedVoice.arabicName}</strong> (المقطع{" "}
                    <span className="font-mono tabular-nums">
                      {generationProgress.current} / {generationProgress.total}
                    </span>
                    )...
                  </>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                cancelBatchRef.current = true;
              }}
              className="rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-medium text-teal-900 hover:bg-teal-50"
            >
              إيقاف التوليد
            </button>
          </div>
        )}

        {/* Main 2-Column Studio Grid */}
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Scenes & Script Column */}
          <section id="script-section" className="space-y-4 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                مشاهد السرد القصصي ({scenes.length})
              </h2>
              <button
                type="button"
                onClick={handleAddScene}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة مشهد</span>
              </button>
            </div>

            <div className="space-y-4">
              {scenes.map((scene, index) => (
                <SceneCard
                  key={scene.id}
                  scene={scene}
                  index={index}
                  totalCount={scenes.length}
                  pacing={pacing}
                  clip={activeVoiceClips[scene.id]}
                  isGenerating={generatingSceneId === scene.id}
                  isDownloading={downloadingSceneId === scene.id}
                  isPlaying={playingSceneId === scene.id}
                  isSequenceActive={activeSequenceSceneId === scene.id}
                  onUpdate={handleUpdateScene}
                  onGenerateSingle={handleGenerateSingle}
                  onTogglePlay={handleTogglePlayScene}
                  onDownloadSingle={handleDownloadSingle}
                  onMove={handleMoveScene}
                  onDelete={handleDeleteScene}
                />
              ))}
            </div>
          </section>

          {/* Narrator Voice & MP3 Export Column */}
          <aside className="space-y-6 lg:sticky lg:top-20 lg:col-span-5">
            <VoiceSelectorPanel
              selectedVoiceId={selectedVoiceId}
              onSelectVoice={(voiceId) => {
                stopCurrentAudio();
                setSelectedVoiceId(voiceId);
              }}
              pacing={pacing}
              onSelectPacing={setPacing}
              previewingVoiceId={previewingVoiceId}
              playingPreviewId={playingPreviewId}
              onPreviewVoice={handlePreviewVoice}
            />

            <MasterExportPanel
              scenes={scenes}
              readyCount={readyCount}
              totalDurationSec={totalDurationSec}
              selectedVoiceLabel={`${selectedVoice.arabicName} (${selectedVoice.roleLabel})`}
              isPlayingMaster={isPlayingMaster}
              masterAudioUrl={masterAudioUrl}
              masterAudioRef={masterAudioRef}
              isConvertingMp3={isConvertingMp3}
              isZipping={isZipping}
              mp3Bitrate={mp3Bitrate}
              savedTakes={savedTakes}
              activeTakeId={activeTakeId}
              onChangeMp3Bitrate={setMp3Bitrate}
              onTogglePlayMaster={handleTogglePlayMaster}
              onMasterPlay={handleMasterPlay}
              onMasterPauseOrEnd={handleMasterPauseOrEnd}
              onMasterTimeUpdate={handleMasterTimeUpdate}
              onDownloadMerged={handleDownloadMerged}
              onDownloadZip={handleDownloadZip}
              onLoadTake={handleLoadTake}
              onDownloadAllTakesZip={handleDownloadAllTakesZip}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
