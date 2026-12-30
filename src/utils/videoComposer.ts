import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import type {
  CameraMotion,
  ColorGradePreset,
  GeneratedClip,
  PacingPreset,
  ShotTransition,
  ShotVisualType,
  StoryScene,
  SubtitleStyle,
  VideoAspectRatio,
  VideoEditConfig,
  VideoQualityPreset,
  VideoResolution,
  VideoShot,
} from "../types/narration";
import { renderMixedAudioBuffer } from "./audioMixer";
import { DEFAULT_VIDEO_EDIT_CONFIG, generateShotsForScene } from "./shotDirector";
import {
  base64ToUint8Array,
  mergeTimelineAudioToWav,
  parseWavBytes,
} from "./wavAudio";

export interface SubtitleCue {
  text: string;
  startSec: number;
  endSec: number;
}

export interface VideoShotSegment {
  shot: VideoShot;
  scene: StoryScene;
  sceneIndex: number;
  shotIndexInScene: number;
  globalShotIndex: number;
  startSec: number;
  endSec: number;
}

export interface VideoSceneSegment {
  scene: StoryScene;
  index: number;
  startSec: number;
  audioEndSec: number;
  endSec: number;
  hasAudio: boolean;
  shots: VideoShotSegment[];
  subtitleCues: SubtitleCue[];
  envelope: number[];
}

export interface VideoTimeline {
  segments: VideoSceneSegment[];
  allShots: VideoShotSegment[];
  totalDurationSec: number;
  readyAudioCount: number;
}

export interface RenderedVideoResult {
  blob: Blob;
  url: string;
  mimeType: string;
  fileExt: string;
  durationSec: number;
  hasAudio: boolean;
  sizeBytes: number;
}

export interface VideoEncodingProfile {
  fps: 24 | 30;
  videoBps: number;
  audioBps: number;
}

export function getEncodingProfile(
  resolution: VideoResolution,
  qualityPreset: VideoQualityPreset = "compact",
): VideoEncodingProfile {
  const table: Record<VideoQualityPreset, Record<VideoResolution, VideoEncodingProfile>> = {
    compact: {
      "480p": { fps: 24, videoBps: 420_000, audioBps: 80_000 },
      "720p": { fps: 24, videoBps: 680_000, audioBps: 80_000 },
      "1080p": { fps: 24, videoBps: 1_100_000, audioBps: 96_000 },
    },
    balanced: {
      "480p": { fps: 24, videoBps: 650_000, audioBps: 96_000 },
      "720p": { fps: 24, videoBps: 1_150_000, audioBps: 96_000 },
      "1080p": { fps: 24, videoBps: 1_900_000, audioBps: 128_000 },
    },
    high: {
      "480p": { fps: 30, videoBps: 1_100_000, audioBps: 128_000 },
      "720p": { fps: 30, videoBps: 2_000_000, audioBps: 128_000 },
      "1080p": { fps: 30, videoBps: 3_500_000, audioBps: 128_000 },
    },
  };
  return table[qualityPreset]?.[resolution] ?? table.compact["720p"];
}

export function estimateVideoSizeMb(
  durationSec: number,
  resolution: VideoResolution,
  qualityPreset: VideoQualityPreset = "compact",
  hasAudio = true,
): number {
  const profile = getEncodingProfile(resolution, qualityPreset);
  const totalBps = profile.videoBps + (hasAudio ? profile.audioBps : 0);
  // Vector/documentary canvas frames compress ~15% tighter under VBR than peak cap
  const bytes = ((totalBps * 0.85) / 8) * Math.max(1, durationSec);
  return Math.max(0.2, Math.round((bytes / (1024 * 1024)) * 10) / 10);
}

export function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

export function getVideoDimensions(
  aspectRatio: VideoAspectRatio,
  resolution: VideoResolution = "720p",
): { width: number; height: number } {
  if (resolution === "1080p") {
    return aspectRatio === "9:16"
      ? { width: 1080, height: 1920 }
      : { width: 1920, height: 1080 };
  }
  if (resolution === "480p") {
    return aspectRatio === "9:16"
      ? { width: 480, height: 854 }
      : { width: 854, height: 480 };
  }
  return aspectRatio === "9:16"
    ? { width: 720, height: 1280 }
    : { width: 1280, height: 720 };
}

function isRtlText(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

export function chunkArabicSubtitles(
  text: string,
  startSec: number,
  endSec: number,
  maxCharsPerCue = 58,
): SubtitleCue[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned || endSec <= startSec) return [];

  const rawSentences = cleaned
    .split(/(?<=[.!?؟؛،…])\s+|\.\.\.\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of rawSentences.length > 0 ? rawSentences : [cleaned]) {
    if (sentence.length <= maxCharsPerCue) {
      chunks.push(sentence);
      continue;
    }
    const words = sentence.split(" ");
    let current = "";
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (next.length > maxCharsPerCue && current) {
        chunks.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) chunks.push(current);
  }

  const wordCounts = chunks.map((c) => Math.max(1, c.split(/\s+/).length));
  const totalWords = wordCounts.reduce((a, b) => a + b, 0);
  const totalSpan = endSec - startSec;

  const cues: SubtitleCue[] = [];
  let cursor = startSec;
  chunks.forEach((chunk, idx) => {
    const share = (wordCounts[idx] / totalWords) * totalSpan;
    const cueStart = cursor;
    const cueEnd = idx === chunks.length - 1 ? endSec : cursor + share;
    cues.push({ text: chunk, startSec: cueStart, endSec: cueEnd });
    cursor = cueEnd;
  });
  return cues;
}

function computeAmplitudeEnvelope(audioBase64: string, bins = 64): number[] {
  try {
    const bytes = base64ToUint8Array(audioBase64);
    const { pcmData } = parseWavBytes(bytes);
    const totalSamples = Math.floor(pcmData.length / 2);
    if (totalSamples <= 0) return new Array(bins).fill(0.2);

    const view = new DataView(pcmData.buffer, pcmData.byteOffset, pcmData.byteLength);
    const samplesPerBin = Math.max(1, Math.floor(totalSamples / bins));
    const envelope: number[] = [];

    for (let b = 0; b < bins; b++) {
      const startSample = b * samplesPerBin;
      const endSample = Math.min(totalSamples, startSample + samplesPerBin);
      const step = Math.max(1, Math.floor((endSample - startSample) / 48));
      let sum = 0;
      let count = 0;
      for (let s = startSample; s < endSample; s += step) {
        const val = Math.abs(view.getInt16(s * 2, true)) / 32768;
        sum += val;
        count++;
      }
      const avg = count > 0 ? sum / count : 0;
      envelope.push(Math.min(1, avg * 3.4));
    }
    return envelope;
  } catch {
    return new Array(bins).fill(0.25);
  }
}

export function buildVideoTimeline(
  scenes: StoryScene[],
  clipsBySceneId: Record<string, GeneratedClip>,
  storyTitle: string,
  pacing: PacingPreset,
  aspectRatio: VideoAspectRatio,
): VideoTimeline {
  const validScenes = scenes.filter((s) => s.text.trim().length > 0);
  const wps = pacing === "slow" ? 1.55 : pacing === "flowing" ? 2.15 : 1.85;
  const hasArabicScenes = validScenes.some((s) => isRtlText(s.text));
  const maxChars =
    aspectRatio === "9:16"
      ? hasArabicScenes
        ? 36
        : 42
      : hasArabicScenes
        ? 60
        : 68;

  const readyCount = validScenes.filter((s) => Boolean(clipsBySceneId[s.id])).length;
  const activeScenes = validScenes;

  let cursor = 0;
  let globalShotIndex = 0;
  const allShots: VideoShotSegment[] = [];

  const segments: VideoSceneSegment[] = activeScenes.map((scene, index) => {
    const clip = clipsBySceneId[scene.id];
    const hasAudio = Boolean(clip?.audioBase64);
    const words = scene.text.trim().split(/\s+/).filter(Boolean).length;
    const audioDur = hasAudio
      ? Math.max(0.5, clip.durationSec)
      : Math.max(2.8, words / wps);
    const pauseSec =
      index < activeScenes.length - 1 && scene.pauseAfterMs > 0
        ? scene.pauseAfterMs / 1000
        : 0.35;

    const startSec = cursor;
    const audioEndSec = startSec + audioDur;
    const endSec = audioEndSec + pauseSec;
    cursor = endSec;

    const rawShots =
      scene.shots && scene.shots.length > 0
        ? scene.shots
        : generateShotsForScene(scene, storyTitle, index);

    const totalWeight = rawShots.reduce(
      (sum, sh) => sum + Math.max(0.5, sh.durationWeight || 1),
      0,
    );
    // Distribute shot cuts proportionally across spoken audio duration (startSec..audioEndSec)
    // and extend the final shot across the trailing pauseSec so cuts never drift from voice.
    const spokenSpan = Math.max(0.4, audioEndSec - startSec);
    let shotCursor = startSec;

    const shotSegments: VideoShotSegment[] = rawShots.map((shot, shotIdx) => {
      const weight = Math.max(0.5, shot.durationWeight || 1);
      const span = (weight / totalWeight) * spokenSpan;
      const shStart = shotCursor;
      const shEnd = shotIdx === rawShots.length - 1 ? endSec : shotCursor + span;
      shotCursor = shEnd;

      const shotSeg: VideoShotSegment = {
        shot,
        scene,
        sceneIndex: index,
        shotIndexInScene: shotIdx,
        globalShotIndex: globalShotIndex++,
        startSec: shStart,
        endSec: shEnd,
      };
      allShots.push(shotSeg);
      return shotSeg;
    });

    // Lock subtitle cues 1:1 with each shot's beatText when available so spoken phrase,
    // subtitle, and on-screen visual cut together cleanly.
    const beatCues: SubtitleCue[] = [];
    const hasBeatTexts = shotSegments.some((seg) => Boolean(seg.shot.beatText?.trim()));
    if (hasBeatTexts) {
      shotSegments.forEach((seg, shotIdx) => {
        const beat = seg.shot.beatText?.trim();
        if (!beat) return;
        const cueStart = Math.min(audioEndSec, seg.startSec);
        const cueEnd =
          shotIdx === shotSegments.length - 1
            ? audioEndSec
            : Math.min(audioEndSec, seg.endSec);
        if (cueEnd > cueStart + 0.05) {
          beatCues.push(...chunkArabicSubtitles(beat, cueStart, cueEnd, maxChars));
        }
      });
    }

    const subtitleCues =
      beatCues.length > 0
        ? beatCues
        : chunkArabicSubtitles(scene.text, startSec, audioEndSec, maxChars);

    return {
      scene,
      index,
      startSec,
      audioEndSec,
      endSec,
      hasAudio,
      shots: shotSegments,
      subtitleCues,
      envelope: hasAudio
        ? computeAmplitudeEnvelope(clip.audioBase64, 64)
        : new Array(64)
            .fill(0)
            .map((_, i) => 0.28 + 0.35 * Math.abs(Math.sin(i * 0.45 + index))),
    };
  });

  return {
    segments,
    allShots,
    totalDurationSec: cursor,
    readyAudioCount: readyCount,
  };
}

interface GradePalette {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  accent: string;
  secondary: string;
  glow: string;
  tint: string;
}

const GRADE_PALETTES: Record<ColorGradePreset, GradePalette> = {
  "cinematic-teal": {
    bgTop: "#030B14",
    bgMid: "#0B2233",
    bgBottom: "#06101B",
    accent: "#2DD4BF",
    secondary: "#38BDF8",
    glow: "rgba(45, 212, 191, 0.25)",
    tint: "rgba(20, 184, 166, 0.08)",
  },
  "deep-cosmos": {
    bgTop: "#030612",
    bgMid: "#0E1730",
    bgBottom: "#070B1A",
    accent: "#60A5FA",
    secondary: "#A78BFA",
    glow: "rgba(96, 165, 250, 0.25)",
    tint: "rgba(59, 130, 246, 0.08)",
  },
  "crimson-tension": {
    bgTop: "#130508",
    bgMid: "#2A0C14",
    bgBottom: "#0D0407",
    accent: "#FB7185",
    secondary: "#F97316",
    glow: "rgba(244, 63, 94, 0.26)",
    tint: "rgba(225, 29, 72, 0.09)",
  },
  "solar-amber": {
    bgTop: "#140903",
    bgMid: "#2C1608",
    bgBottom: "#0E0704",
    accent: "#F59E0B",
    secondary: "#FB923C",
    glow: "rgba(245, 158, 11, 0.26)",
    tint: "rgba(217, 119, 6, 0.09)",
  },
  "warm-heritage": {
    bgTop: "#120D06",
    bgMid: "#251A0D",
    bgBottom: "#0D0904",
    accent: "#FBBF24",
    secondary: "#D97706",
    glow: "rgba(251, 191, 36, 0.22)",
    tint: "rgba(180, 83, 9, 0.09)",
  },
  "noir-mono": {
    bgTop: "#07090D",
    bgMid: "#151921",
    bgBottom: "#050608",
    accent: "#E2E8F0",
    secondary: "#94A3B8",
    glow: "rgba(226, 232, 240, 0.2)",
    tint: "rgba(148, 163, 184, 0.06)",
  },
};

function easeInOut(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function drawStarfield(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  alpha = 0.75,
  count = 110,
) {
  ctx.save();
  for (let i = 0; i < count; i++) {
    const seed = (i * 9301 + 49297) % 233280;
    const x = ((seed / 233280) * width + timeSec * (2.5 + (i % 5))) % width;
    const y = (((i * 7919) % 1000) / 1000) * height;
    const radius = 0.65 + (i % 3) * 0.7;
    const twinkle = 0.3 + 0.7 * Math.abs(Math.sin(timeSec * 1.1 + i * 0.7));
    ctx.fillStyle = `rgba(241, 245, 249, ${alpha * twinkle})`;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawVisualWorld(
  ctx: CanvasRenderingContext2D,
  visualType: ShotVisualType,
  width: number,
  height: number,
  timeSec: number,
  shotProgress: number,
  palette: GradePalette,
  audioLevel = 0.35,
) {
  const cx = width * 0.5;
  const cy = height * 0.45;
  const minDim = Math.min(width, height);
  const voiceBoost = Math.max(0, Math.min(1, audioLevel));

  if (visualType === "black-hole") {
    drawStarfield(ctx, width, height, timeSec, 0.9, 130);
    ctx.save();
    // Gravitational distortion spiral behind accretion disk
    ctx.translate(cx, cy);
    for (let s = 0; s < 3; s++) {
      ctx.strokeStyle = `rgba(251, 146, 60, ${0.12 + voiceBoost * 0.08})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, minDim * (0.28 + s * 0.08), timeSec * 0.6 + s, timeSec * 0.6 + s + Math.PI * 1.4);
      ctx.stroke();
    }
    // Swirling accretion disk (tilted ellipses)
    ctx.rotate(-0.22 + Math.sin(timeSec * 0.3) * 0.04);
    for (let ring = 6; ring >= 1; ring--) {
      const rx = minDim * (0.16 + ring * 0.055);
      const ry = rx * 0.28;
      const pulse = 0.35 + 0.35 * Math.sin(timeSec * 2.2 - ring * 0.7) + voiceBoost * 0.2;
      ctx.strokeStyle =
        ring <= 2
          ? `rgba(254, 240, 138, ${Math.min(0.95, 0.55 + pulse * 0.3)})`
          : `rgba(249, 115, 22, ${0.15 + (6 - ring) * 0.08})`;
      ctx.lineWidth = ring <= 2 ? 4.5 : 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Gravitational lensing outer halo
    const lensR = minDim * (0.165 + voiceBoost * 0.015);
    const halo = ctx.createRadialGradient(0, 0, lensR * 0.7, 0, 0, lensR * 2.0);
    halo.addColorStop(0, "rgba(251, 146, 60, 0.7)");
    halo.addColorStop(0.35, "rgba(234, 88, 12, 0.3)");
    halo.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, lensR * 2.0, 0, Math.PI * 2);
    ctx.fill();

    // Event horizon void
    ctx.fillStyle = "#020308";
    ctx.beginPath();
    ctx.arc(0, 0, lensR * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.88)";
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Orbiting plasma particles
    for (let p = 0; p < 22; p++) {
      const ang = timeSec * (1.2 + (p % 3) * 0.4) + p * 0.6;
      const dist = minDim * (0.19 + (p % 5) * 0.042);
      const px = Math.cos(ang) * dist;
      const py = Math.sin(ang) * dist * 0.28;
      ctx.fillStyle = "rgba(254, 215, 170, 0.85)";
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "gravity-well") {
    drawStarfield(ctx, width, height, timeSec, 0.55);
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.3)";
    ctx.lineWidth = 1.5;
    const gridBottom = height * 0.88;
    const gridTop = height * 0.48;
    for (let i = -9; i <= 9; i++) {
      ctx.beginPath();
      const topX = cx + i * (width * 0.055);
      const botX = cx + i * (width * 0.115);
      ctx.moveTo(topX, gridTop);
      ctx.quadraticCurveTo(cx + i * (width * 0.025), cy + minDim * 0.18, botX, gridBottom);
      ctx.stroke();
    }
    for (let r = 0; r < 7; r++) {
      const t = r / 6;
      const y = gridTop + t * (gridBottom - gridTop);
      const dip = (1 - t) * minDim * (0.11 + voiceBoost * 0.03) + Math.sin(timeSec * 1.8) * 6;
      ctx.beginPath();
      ctx.moveTo(width * 0.06, y);
      ctx.quadraticCurveTo(cx, y + dip, width * 0.94, y);
      ctx.stroke();
    }
    // Downward force vector arrows & streaks
    for (let v = -3; v <= 3; v++) {
      const vx = cx + v * (width * 0.11);
      const offset = ((timeSec * (115 + voiceBoost * 35) + Math.abs(v) * 45) % 240);
      const yTop = height * 0.12 + offset;
      const yBot = yTop + minDim * 0.075;
      ctx.strokeStyle = palette.accent;
      ctx.globalAlpha = 0.4 + voiceBoost * 0.25;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(vx, yTop);
      ctx.lineTo(vx, yBot);
      ctx.moveTo(vx - 6, yBot - 8);
      ctx.lineTo(vx, yBot);
      ctx.lineTo(vx + 6, yBot - 8);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Heavy planet mass
    const orbR = minDim * 0.135;
    const orbGrad = ctx.createRadialGradient(
      cx - orbR * 0.3,
      cy - orbR * 0.35,
      orbR * 0.1,
      cx,
      cy - minDim * 0.04,
      orbR,
    );
    orbGrad.addColorStop(0, "#7DD3FC");
    orbGrad.addColorStop(0.55, "#1D4ED8");
    orbGrad.addColorStop(1, "#09152E");
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(cx, cy - minDim * 0.04, orbR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (visualType === "orbital-wide") {
    drawStarfield(ctx, width, height, timeSec, 0.95, 140);
    ctx.save();
    for (let orbit = 1; orbit <= 4; orbit++) {
      const rx = minDim * (0.14 + orbit * 0.085);
      const ry = rx * 0.45;
      ctx.strokeStyle = `rgba(148, 163, 184, ${0.15 + orbit * 0.04})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, -0.14, 0, Math.PI * 2);
      ctx.stroke();

      const angle = timeSec * (0.65 / orbit) + orbit * 1.4;
      const px = cx + Math.cos(angle) * rx;
      const py = cy + Math.sin(angle) * ry;
      ctx.fillStyle = orbit === 2 ? palette.accent : "#E2E8F0";
      ctx.beginPath();
      ctx.arc(px, py, 4.5 + (4 - orbit) * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // Central glowing star reactive to voice amplitude
    const sunSize = minDim * (0.14 + voiceBoost * 0.03);
    const sunGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, sunSize);
    sunGrad.addColorStop(0, "#FEF3C7");
    sunGrad.addColorStop(0.4, palette.accent);
    sunGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, sunSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (visualType === "earth-closeup") {
    drawStarfield(ctx, width, height, timeSec, 0.85, 120);
    ctx.save();
    // Large curved horizon of Earth at bottom half
    const earthR = Math.max(width, height) * 0.72;
    const earthY = height * 0.56 + earthR;

    // Solar glare peeking over upper horizon
    const glareGrad = ctx.createRadialGradient(
      cx + width * 0.16,
      height * 0.52,
      4,
      cx + width * 0.16,
      height * 0.52,
      minDim * (0.28 + voiceBoost * 0.06),
    );
    glareGrad.addColorStop(0, "rgba(254, 249, 195, 0.88)");
    glareGrad.addColorStop(0.35, "rgba(56, 189, 248, 0.35)");
    glareGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = glareGrad;
    ctx.beginPath();
    ctx.arc(cx + width * 0.16, height * 0.52, minDim * 0.35, 0, Math.PI * 2);
    ctx.fill();

    const atmoGrad = ctx.createRadialGradient(
      cx,
      earthY,
      earthR * 0.94,
      cx,
      earthY,
      earthR * 1.07,
    );
    atmoGrad.addColorStop(0, "#1D4ED8");
    atmoGrad.addColorStop(0.55, "#38BDF8");
    atmoGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = atmoGrad;
    ctx.beginPath();
    ctx.arc(cx, earthY, earthR * 1.07, Math.PI * 1.15, Math.PI * 1.85);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, earthY, earthR, 0, Math.PI * 2);
    ctx.clip();

    const bodyGrad = ctx.createRadialGradient(
      cx - width * 0.12,
      earthY - earthR * 0.85,
      earthR * 0.15,
      cx,
      earthY,
      earthR,
    );
    bodyGrad.addColorStop(0, "#1E40AF");
    bodyGrad.addColorStop(0.55, "#0F294A");
    bodyGrad.addColorStop(1, "#040A18");
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(0, 0, width, height);

    // Stylized glowing continent landmasses & city night lights along curve
    const landShift = timeSec * 14;
    ctx.fillStyle = "rgba(16, 185, 129, 0.22)";
    ctx.beginPath();
    ctx.ellipse(cx - width * 0.18 + (landShift % 90), height * 0.72, width * 0.19, height * 0.11, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + width * 0.16 + (landShift % 90) * 0.6, height * 0.76, width * 0.22, height * 0.13, 0.12, 0, Math.PI * 2);
    ctx.fill();

    // City cluster lights
    ctx.fillStyle = "rgba(253, 224, 71, 0.55)";
    for (let c = 0; c < 18; c++) {
      const lx = cx - width * 0.28 + ((c * 67 + landShift) % (width * 0.56));
      const ly = height * (0.64 + ((c * 29) % 22) / 100);
      ctx.beginPath();
      ctx.arc(lx, ly, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drifting atmospheric cloud arcs
    ctx.strokeStyle = "rgba(224, 242, 254, 0.28)";
    ctx.lineWidth = 4.5;
    for (let c = 0; c < 4; c++) {
      const startA = Math.PI * 1.32 + c * 0.09 + Math.sin(timeSec * 0.35 + c) * 0.03;
      ctx.beginPath();
      ctx.arc(cx, earthY, earthR * (0.94 - c * 0.025), startA, startA + 0.16);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (visualType === "lunar-eclipse") {
    drawStarfield(ctx, width, height, timeSec, 0.9, 120);
    ctx.save();
    const orbitR = minDim * 0.31;
    ctx.strokeStyle = "rgba(226, 232, 240, 0.24)";
    ctx.setLineDash([7, 8]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, orbitR * 1.15, orbitR * 0.58, -0.15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const angle = -0.75 + shotProgress * 1.15;
    const mx = cx + Math.cos(angle) * orbitR * 0.45;
    const my = cy + Math.sin(angle) * orbitR * 0.22;
    const moonR = minDim * 0.155;

    const halo = ctx.createRadialGradient(mx, my, moonR * 0.7, mx, my, moonR * (2.2 + voiceBoost * 0.25));
    halo.addColorStop(0, "rgba(226, 232, 240, 0.35)");
    halo.addColorStop(1, "rgba(226, 232, 240, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, moonR * 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Clip to moon sphere for maria + realistic craters
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, moonR, 0, Math.PI * 2);
    ctx.clip();

    const moonGrad = ctx.createRadialGradient(
      mx - moonR * 0.32,
      my - moonR * 0.32,
      moonR * 0.08,
      mx,
      my,
      moonR,
    );
    moonGrad.addColorStop(0, "#F8FAFC");
    moonGrad.addColorStop(0.58, "#94A3B8");
    moonGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = moonGrad;
    ctx.fillRect(mx - moonR, my - moonR, moonR * 2, moonR * 2);

    // Lunar maria (dark basalt basins)
    ctx.fillStyle = "rgba(51, 65, 85, 0.42)";
    ctx.beginPath();
    ctx.ellipse(mx - moonR * 0.2, my - moonR * 0.15, moonR * 0.34, moonR * 0.24, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(mx + moonR * 0.24, my + moonR * 0.1, moonR * 0.26, moonR * 0.32, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Craters with sunlit inner rim
    const craters = [
      { dx: -0.25, dy: 0.28, r: 0.14 },
      { dx: 0.18, dy: -0.26, r: 0.11 },
      { dx: 0.04, dy: 0.06, r: 0.08 },
      { dx: -0.38, dy: -0.1, r: 0.09 },
    ];
    craters.forEach((cr) => {
      const crX = mx + cr.dx * moonR;
      const crY = my + cr.dy * moonR;
      const crR = cr.r * moonR;
      ctx.fillStyle = "rgba(30, 41, 59, 0.35)";
      ctx.beginPath();
      ctx.arc(crX, crY, crR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(241, 245, 249, 0.45)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(crX, crY, crR, Math.PI * 0.9, Math.PI * 1.9);
      ctx.stroke();
    });
    ctx.restore();
    ctx.restore();
    return;
  }

  if (visualType === "ocean-surge") {
    drawStarfield(ctx, width, height, timeSec, 0.5);
    ctx.save();
    // Distant moonlit / horizon reflection column on water
    const reflectW = minDim * 0.18;
    const reflectGrad = ctx.createLinearGradient(cx, height * 0.38, cx, height);
    reflectGrad.addColorStop(0, "rgba(186, 230, 253, 0.32)");
    reflectGrad.addColorStop(1, "rgba(14, 116, 144, 0.05)");
    ctx.fillStyle = reflectGrad;
    ctx.fillRect(cx - reflectW, height * 0.38, reflectW * 2, height * 0.62);

    for (let layer = 0; layer < 6; layer++) {
      const baseY = height * (0.42 + layer * 0.08);
      const amp = (16 + layer * 7) * (1 + voiceBoost * 0.22);
      const speed = 1.25 + layer * 0.32;
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 20) {
        const y =
          baseY +
          Math.sin(x * 0.0085 + timeSec * speed + layer) * amp +
          Math.cos(x * 0.017 - timeSec * 0.85) * (amp * 0.42);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = `rgba(14, 116, 144, ${0.14 + layer * 0.08})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(125, 211, 252, ${0.32 + layer * 0.08})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Sea spray foam droplets
    for (let d = 0; d < 24; d++) {
      const dx = ((d * 117 + timeSec * 52) % width);
      const dy = height * 0.48 + Math.sin(timeSec * 2.5 + d) * (height * 0.14);
      ctx.fillStyle = "rgba(224, 242, 254, 0.55)";
      ctx.beginPath();
      ctx.arc(dx, dy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "city-skyline") {
    ctx.save();
    const baseLine = height * 0.74;
    const buildings = [
      { x: 0.09, w: 0.075, h: 0.22 },
      { x: 0.18, w: 0.085, h: 0.36 },
      { x: 0.28, w: 0.095, h: 0.46 },
      { x: 0.39, w: 0.11, h: 0.52 },
      { x: 0.52, w: 0.09, h: 0.4 },
      { x: 0.63, w: 0.095, h: 0.32 },
      { x: 0.74, w: 0.08, h: 0.25 },
      { x: 0.84, w: 0.07, h: 0.18 },
    ];
    buildings.forEach((b, idx) => {
      const sway = Math.sin(timeSec * 2.1 + idx) * (shotProgress * 6 + voiceBoost * 3);
      const bx = b.x * width;
      const bw = b.w * width;
      const bh = b.h * height;
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx, baseLine);
      ctx.lineTo(bx + sway, baseLine - bh);
      ctx.lineTo(bx + bw + sway, baseLine - bh);
      ctx.lineTo(bx + bw, baseLine);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Spire on tallest tower
      if (idx === 3) {
        ctx.beginPath();
        ctx.moveTo(bx + bw / 2 + sway, baseLine - bh);
        ctx.lineTo(bx + bw / 2 + sway, baseLine - bh - height * 0.06);
        ctx.stroke();
      }

      // Lit structural stress windows
      ctx.fillStyle = "rgba(251, 191, 36, 0.28)";
      const rows = Math.floor(bh / 34);
      for (let r = 1; r < rows; r++) {
        ctx.fillRect(
          bx + bw * 0.22 + sway * (r / rows),
          baseLine - (r * bh) / rows,
          bw * 0.56,
          4,
        );
      }
    });
    // Seismic/structural shock rings
    for (let i = 0; i < 3; i++) {
      const r = minDim * (0.14 + ((timeSec * 0.4 + i * 0.33) % 1) * 0.38);
      ctx.strokeStyle = palette.glow;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(cx, baseLine - height * 0.22, r, Math.PI, 0);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (visualType === "human-silhouette") {
    ctx.save();
    // Calibrated ground scale platform
    const floorY = cy + minDim * 0.27;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx, floorY, minDim * 0.26, minDim * 0.045, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx, floorY, minDim * 0.16, minDim * 0.028, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Downward weight/gravity pressure vectors pressing onto shoulders
    for (let side = -1; side <= 1; side += 2) {
      const ax = cx + side * minDim * 0.13;
      const animShift = ((timeSec * 36) % 28);
      ctx.strokeStyle = `rgba(251, 113, 133, ${0.55 + voiceBoost * 0.3})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(ax, cy - minDim * 0.28 + animShift);
      ctx.lineTo(ax, cy - minDim * 0.16 + animShift);
      ctx.moveTo(ax - 7, cy - minDim * 0.18 + animShift);
      ctx.lineTo(ax, cy - minDim * 0.16 + animShift);
      ctx.lineTo(ax + 7, cy - minDim * 0.18 + animShift);
      ctx.stroke();
    }

    // Anatomical standing human silhouette
    const figH = minDim * 0.46;
    const headR = figH * 0.09;
    const headY = floorY - figH + headR;

    const bodyGlow = ctx.createRadialGradient(cx, cy, 8, cx, cy, minDim * (0.24 + voiceBoost * 0.05));
    bodyGlow.addColorStop(0, "rgba(244, 63, 94, 0.32)");
    bodyGlow.addColorStop(1, "rgba(244, 63, 94, 0)");
    ctx.fillStyle = bodyGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, minDim * 0.28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(248, 250, 252, 0.14)";
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.2;

    // Head
    ctx.beginPath();
    ctx.arc(cx, headY, headR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Full body path (shoulders, arms, torso, legs)
    const shoulderY = headY + headR * 1.45;
    const waistY = shoulderY + figH * 0.34;
    const shoulderW = figH * 0.155;
    const armOut = figH * 0.19;
    const hipW = figH * 0.095;
    const legGap = figH * 0.025;

    ctx.beginPath();
    ctx.moveTo(cx - shoulderW, shoulderY);
    ctx.lineTo(cx + shoulderW, shoulderY);
    ctx.lineTo(cx + armOut, waistY + figH * 0.08);
    ctx.lineTo(cx + armOut - figH * 0.04, waistY + figH * 0.09);
    ctx.lineTo(cx + hipW, waistY);
    ctx.lineTo(cx + hipW * 0.85, floorY);
    ctx.lineTo(cx + legGap, floorY);
    ctx.lineTo(cx, waistY + figH * 0.04);
    ctx.lineTo(cx - legGap, floorY);
    ctx.lineTo(cx - hipW * 0.85, floorY);
    ctx.lineTo(cx - hipW, waistY);
    ctx.lineTo(cx - armOut + figH * 0.04, waistY + figH * 0.09);
    ctx.lineTo(cx - armOut, waistY + figH * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Pulsing chest heart core
    const heartCoreR = headR * (0.36 + 0.16 * Math.sin(timeSec * 5.2) + voiceBoost * 0.18);
    ctx.fillStyle = "#FB7185";
    ctx.beginPath();
    ctx.arc(cx + headR * 0.2, shoulderY + figH * 0.11, heartCoreR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (visualType === "heart-pulse") {
    ctx.save();
    // Rhythmic cardiac pulse + arterial network + live ECG monitor wave
    const beatWave = Math.pow(Math.max(0, Math.sin(timeSec * 4.4)), 4);
    const scaleBeat = 1 + beatWave * 0.08 + voiceBoost * 0.07;

    // Concentric radial pulse rings
    for (let ring = 1; ring <= 4; ring++) {
      const r = minDim * (0.09 + ring * 0.068) * (1 + beatWave * 0.04);
      ctx.strokeStyle = `rgba(251, 113, 133, ${0.38 - ring * 0.07 + voiceBoost * 0.1})`;
      ctx.lineWidth = ring === 1 ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy - minDim * 0.02, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Branching arterial vessels radiating outward
    ctx.strokeStyle = "rgba(225, 29, 72, 0.42)";
    ctx.lineWidth = 2.2;
    const branches = [-0.85, -0.45, 0.45, 0.85];
    branches.forEach((ang, idx) => {
      const dir = idx < 2 ? -1 : 1;
      const startX = cx + dir * minDim * 0.06;
      const startY = cy - minDim * 0.04;
      const endX = cx + dir * minDim * (0.28 + Math.abs(ang) * 0.12);
      const endY = cy + ang * minDim * 0.24;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(cx + dir * minDim * 0.18, startY + ang * minDim * 0.08, endX, endY);
      ctx.stroke();
    });

    // Stylized anatomical heart center silhouette
    ctx.save();
    ctx.translate(cx, cy - minDim * 0.02);
    ctx.scale(scaleBeat, scaleBeat);
    const hr = minDim * 0.13;
    const hGlow = ctx.createRadialGradient(0, 0, hr * 0.1, 0, 0, hr * 2.1);
    hGlow.addColorStop(0, "rgba(251, 113, 133, 0.72)");
    hGlow.addColorStop(0.5, "rgba(225, 29, 72, 0.26)");
    hGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = hGlow;
    ctx.beginPath();
    ctx.arc(0, 0, hr * 2.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(225, 29, 72, 0.42)";
    ctx.strokeStyle = "#FDA4AF";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, hr * 0.88);
    ctx.bezierCurveTo(-hr * 1.15, hr * 0.22, -hr * 1.05, -hr * 0.78, -hr * 0.35, -hr * 0.62);
    ctx.bezierCurveTo(-hr * 0.1, -hr * 0.56, 0, -hr * 0.24, 0, -hr * 0.24);
    ctx.bezierCurveTo(0, -hr * 0.24, hr * 0.1, -hr * 0.56, hr * 0.35, -hr * 0.62);
    ctx.bezierCurveTo(hr * 1.05, -hr * 0.78, hr * 1.15, hr * 0.22, 0, hr * 0.88);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Animated heart beat ECG line across screen
    ctx.strokeStyle = "#FDA4AF";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    const ecgY = cy + minDim * 0.16;
    for (let x = width * 0.12; x <= width * 0.88; x += 5) {
      const norm = ((x / width - timeSec * 0.24) % 0.25 + 0.25) % 0.25;
      let spike = 0;
      const ampMul = 1 + voiceBoost * 0.45;
      if (norm > 0.1 && norm < 0.12) spike = -minDim * 0.068 * ampMul;
      else if (norm >= 0.12 && norm < 0.14) spike = minDim * 0.044 * ampMul;
      else if (norm >= 0.14 && norm < 0.16) spike = -minDim * 0.022 * ampMul;
      const y = ecgY + spike;
      if (x === width * 0.12) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "fire-embers") {
    ctx.save();
    const horizonY = height * 0.76;
    // Deep fiery atmospheric bottom glow
    const fireGlow = ctx.createRadialGradient(
      cx,
      horizonY,
      minDim * 0.05,
      cx,
      horizonY,
      minDim * (0.55 + voiceBoost * 0.14),
    );
    fireGlow.addColorStop(0, "rgba(253, 224, 71, 0.72)");
    fireGlow.addColorStop(0.32, "rgba(249, 115, 22, 0.48)");
    fireGlow.addColorStop(0.7, "rgba(185, 28, 28, 0.22)");
    fireGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = fireGlow;
    ctx.fillRect(0, 0, width, height);

    // Layered animated flame tongues rising from trench/horizon
    for (let f = 0; f < 11; f++) {
      const fx = width * (0.12 + f * 0.076);
      const fh = minDim * (0.18 + (f % 3) * 0.08 + voiceBoost * 0.08);
      const sway = Math.sin(timeSec * 4.2 + f * 1.1) * (minDim * 0.04);
      const fw = minDim * 0.065;
      const grad = ctx.createLinearGradient(fx, horizonY, fx + sway, horizonY - fh);
      grad.addColorStop(0, "rgba(254, 240, 138, 0.78)");
      grad.addColorStop(0.45, "rgba(249, 115, 22, 0.55)");
      grad.addColorStop(1, "rgba(220, 38, 38, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(fx - fw, horizonY);
      ctx.quadraticCurveTo(fx - fw * 0.4, horizonY - fh * 0.55, fx + sway, horizonY - fh);
      ctx.quadraticCurveTo(fx + fw * 0.4, horizonY - fh * 0.55, fx + fw, horizonY);
      ctx.closePath();
      ctx.fill();
    }

    // Glowing magma/trench rim
    ctx.fillStyle = "rgba(12, 5, 4, 0.9)";
    ctx.fillRect(0, horizonY, width, height - horizonY);
    ctx.strokeStyle = "rgba(251, 146, 60, 0.82)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(width, horizonY);
    ctx.stroke();

    // Rising embers & sparks
    for (let e = 0; e < 38; e++) {
      const speed = 42 + (e % 5) * 18;
      const ey = horizonY - ((timeSec * speed + e * 37) % (height * 0.68));
      const ex = ((e * 179) % width) + Math.sin(timeSec * 2.4 + e) * 24;
      const fade = Math.max(0, 1 - (horizonY - ey) / (height * 0.68));
      ctx.fillStyle =
        e % 3 === 0
          ? `rgba(254, 240, 138, ${fade * 0.9})`
          : `rgba(251, 146, 60, ${fade * 0.85})`;
      ctx.beginPath();
      ctx.arc(ex, ey, 1.5 + (e % 3) * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "forest-life") {
    ctx.save();
    // Volumetric sunbeams filtering down through forest canopy
    for (let b = -2; b <= 2; b++) {
      const shift = Math.sin(timeSec * 0.45 + b) * 18;
      const beam = ctx.createLinearGradient(cx + b * 80 + shift, 0, cx + b * 170, height * 0.78);
      beam.addColorStop(0, `rgba(110, 231, 183, ${0.14 + voiceBoost * 0.08})`);
      beam.addColorStop(1, "rgba(16, 185, 129, 0)");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(cx + b * 65 - 28 + shift, 0);
      ctx.lineTo(cx + b * 65 + 28 + shift, 0);
      ctx.lineTo(cx + b * 195 + 100, height * 0.78);
      ctx.lineTo(cx + b * 195 - 100, height * 0.78);
      ctx.closePath();
      ctx.fill();
    }

    // Rolling mist-covered emerald hills
    const hillY = height * 0.72;
    ctx.fillStyle = "rgba(6, 78, 59, 0.55)";
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x <= width; x += 28) {
      ctx.lineTo(x, hillY + Math.sin(x * 0.005 + 1.1) * (minDim * 0.05));
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();

    // Detailed tree silhouettes with trunks and layered foliage tiers
    for (let t = 0; t < 9; t++) {
      const tx = width * (0.08 + t * 0.105);
      const th = minDim * (0.16 + (t % 3) * 0.065);
      const sway = Math.sin(timeSec * 1.4 + t) * 5;
      const baseTreeY = hillY + Math.sin(tx * 0.005 + 1.1) * (minDim * 0.04) + 12;

      // Trunk
      ctx.strokeStyle = "rgba(52, 211, 153, 0.4)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tx, baseTreeY);
      ctx.lineTo(tx + sway * 0.4, baseTreeY - th * 0.35);
      ctx.stroke();

      // 2-tier canopy
      for (let tier = 0; tier < 2; tier++) {
        const tierBottom = baseTreeY - th * (0.22 + tier * 0.32);
        const tierTop = baseTreeY - th * (0.68 + tier * 0.36);
        const halfW = th * (0.34 - tier * 0.09);
        ctx.fillStyle = "rgba(16, 185, 129, 0.24)";
        ctx.strokeStyle = "rgba(52, 211, 153, 0.45)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(tx + sway, tierTop);
        ctx.lineTo(tx - halfW, tierBottom);
        ctx.lineTo(tx + halfW, tierBottom);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // Drifting organic fireflies
    for (let i = 0; i < 36; i++) {
      const px = ((i * 193 + timeSec * 22) % (width + 40)) - 20;
      const py = height * 0.18 + ((i * 97) % (height * 0.54)) + Math.sin(timeSec * 1.4 + i) * 14;
      ctx.fillStyle = `rgba(110, 231, 183, ${0.28 + 0.28 * Math.sin(timeSec + i)})`;
      ctx.beginPath();
      ctx.arc(px, py, 2 + (i % 3) * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "heritage-arch") {
    ctx.save();
    // Dramatic golden light shafts & monumental pointed archways
    for (let i = -2; i <= 2; i++) {
      const shift = Math.sin(timeSec * 0.4 + i) * 15;
      const rayGrad = ctx.createLinearGradient(
        cx + i * 90 + shift,
        0,
        cx + i * 210,
        height * 0.85,
      );
      rayGrad.addColorStop(0, `rgba(251, 191, 36, ${0.15 + voiceBoost * 0.08})`);
      rayGrad.addColorStop(1, "rgba(251, 191, 36, 0)");
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(cx + i * 70 - 34 + shift, 0);
      ctx.lineTo(cx + i * 70 + 34 + shift, 0);
      ctx.lineTo(cx + i * 220 + 120, height * 0.85);
      ctx.lineTo(cx + i * 220 - 120, height * 0.85);
      ctx.closePath();
      ctx.fill();
    }
    for (let layer = 0; layer < 2; layer++) {
      const scale = 1 - layer * 0.25;
      const archW = minDim * 0.46 * scale;
      const archH = minDim * 0.5 * scale;
      ctx.strokeStyle =
        layer === 0 ? "rgba(251, 191, 36, 0.5)" : "rgba(217, 119, 6, 0.28)";
      ctx.lineWidth = layer === 0 ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - archW / 2, cy + archH / 2);
      ctx.lineTo(cx - archW / 2, cy - archH * 0.08);
      ctx.quadraticCurveTo(cx, cy - archH * 0.68, cx + archW / 2, cy - archH * 0.08);
      ctx.lineTo(cx + archW / 2, cy + archH / 2);
      ctx.stroke();
    }
    // Floating dust motes in light
    for (let d = 0; d < 24; d++) {
      const dx = cx + Math.sin(timeSec * 0.5 + d * 1.7) * (minDim * 0.32);
      const dy = height * 0.2 + ((d * 73 + timeSec * 14) % (height * 0.5));
      ctx.fillStyle = "rgba(253, 230, 138, 0.5)";
      ctx.beginPath();
      ctx.arc(dx, dy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "desert-night") {
    drawStarfield(ctx, width, height, timeSec, 0.95, 150);
    ctx.save();
    // Glowing crescent moon in the night sky
    const moonX = width * 0.72;
    const moonY = height * 0.22;
    const moonR = minDim * 0.07;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, moonR * 0.5, moonX, moonY, moonR * 2.5);
    moonGlow.addColorStop(0, "rgba(253, 230, 138, 0.32)");
    moonGlow.addColorStop(1, "rgba(253, 230, 138, 0)");
    ctx.fillStyle = moonGlow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#FEF3C7";
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.bgTop;
    ctx.beginPath();
    ctx.arc(moonX - moonR * 0.35, moonY - moonR * 0.15, moonR * 0.88, 0, Math.PI * 2);
    ctx.fill();

    // Layered desert sand dunes with ridge light
    for (let d = 0; d < 3; d++) {
      const baseY = height * (0.58 + d * 0.085);
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 24) {
        const y =
          baseY +
          Math.sin(x * 0.0045 + d * 1.7 + timeSec * 0.12) * (minDim * 0.075);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = `rgba(30, 27, 46, ${0.46 + d * 0.2})`;
      ctx.fill();
      ctx.strokeStyle = "rgba(251, 191, 36, 0.28)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (visualType === "split-comparison") {
    ctx.save();
    // Split comparison divider with glowing animated balance scale
    const splitX = cx + Math.sin(timeSec * 0.9) * (width * 0.03);
    ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
    ctx.fillRect(0, 0, splitX, height);
    ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
    ctx.fillRect(splitX, 0, width - splitX, height);

    // Left comparison orb (1x normal)
    const rLeft = minDim * 0.095;
    const lx = width * 0.28;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.6)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(lx, cy, rLeft, 0, Math.PI * 2);
    ctx.stroke();

    // Right comparison orb (2x / amplified with concentric force rings)
    const rRight = minDim * (0.15 + Math.sin(timeSec * 2.5) * 0.012 + voiceBoost * 0.018);
    const rx = width * 0.72;
    ctx.fillStyle = palette.glow;
    ctx.beginPath();
    ctx.arc(rx, cy, rRight * 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(rx, cy, rRight, 0, Math.PI * 2);
    ctx.stroke();

    // Glowing vertical split beam
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(splitX, height * 0.16);
    ctx.lineTo(splitX, height * 0.82);
    ctx.stroke();

    // Scale bars underneath
    for (let b = 0; b < 5; b++) {
      const barY = height * 0.64 + b * 14;
      const wL = minDim * (0.08 + b * 0.02);
      const wR = wL * (1.5 + 0.35 * Math.sin(timeSec * 2 + b) + voiceBoost * 0.25);
      ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
      ctx.fillRect(lx - wL / 2, barY, wL, 5);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(rx - wR / 2, barY, wR, 5);
    }
    ctx.restore();
    return;
  }

  if (visualType === "clock-timeline") {
    drawStarfield(ctx, width, height, timeSec, 0.5, 65);
    ctx.save();
    const clockR = minDim * 0.25;
    // Outer dial & rotating tick marks
    for (let ring = 0; ring < 2; ring++) {
      const r = clockR * (1 - ring * 0.28);
      ctx.strokeStyle =
        ring === 0 ? "rgba(226, 232, 240, 0.32)" : palette.accent;
      ctx.lineWidth = ring === 0 ? 2 : 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let t = 0; t < 24; t++) {
      const ang = (t / 24) * Math.PI * 2 + timeSec * 0.08;
      const inner = t % 2 === 0 ? clockR * 0.84 : clockR * 0.9;
      ctx.strokeStyle =
        t % 6 === 0 ? palette.accent : "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = t % 6 === 0 ? 2.6 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * inner, cy + Math.sin(ang) * inner);
      ctx.lineTo(cx + Math.cos(ang) * clockR, cy + Math.sin(ang) * clockR);
      ctx.stroke();
    }
    // Sweeping minute & hour hands
    const fastAngle = timeSec * 2.4 - Math.PI / 2;
    const slowAngle = timeSec * 0.45 - Math.PI / 2;
    ctx.strokeStyle = "#F8FAFC";
    ctx.lineWidth = 3.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(
      cx + Math.cos(fastAngle) * clockR * 0.78,
      cy + Math.sin(fastAngle) * clockR * 0.78,
    );
    ctx.stroke();

    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(
      cx + Math.cos(slowAngle) * clockR * 0.52,
      cy + Math.sin(slowAngle) * clockR * 0.52,
    );
    ctx.stroke();

    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (visualType === "atmosphere-layers") {
    ctx.save();
    // Swirling wind streamlines + layered atmospheric density bands
    for (let band = 0; band < 6; band++) {
      const y = height * (0.16 + band * 0.11);
      const thickness = 18 + band * 8;
      ctx.fillStyle = `rgba(56, 189, 248, ${0.04 + band * 0.025 + voiceBoost * 0.02})`;
      ctx.fillRect(0, y, width, thickness);
    }
    for (let s = 0; s < 14; s++) {
      const baseY = height * (0.18 + (s / 14) * 0.62);
      const speed = 130 + (s % 4) * 55;
      const startX = ((timeSec * speed + s * 170) % (width + 260)) - 260;
      const segLen = 140 + (s % 3) * 65;
      ctx.strokeStyle = s % 3 === 0 ? palette.accent : "rgba(224, 242, 254, 0.32)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= segLen; x += 16) {
        const px = startX + x;
        const py = baseY + Math.sin((px * 0.015) + timeSec * 2 + s) * 14;
        if (x === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (visualType === "micro-particles") {
    ctx.save();
    // Connected quantum lattice & glowing energy nodes
    const nodes: Array<{ x: number; y: number; r: number }> = [];
    for (let i = 0; i < 24; i++) {
      const ang = timeSec * 0.35 + i * 0.9;
      const nx =
        width * (0.15 + ((i * 73) % 70) / 100) + Math.cos(ang + i) * (minDim * 0.06);
      const ny =
        height * (0.18 + ((i * 47) % 62) / 100) + Math.sin(ang * 1.2 + i) * (minDim * 0.06);
      nodes.push({ x: nx, y: ny, r: 3 + (i % 4) * 2.2 + voiceBoost * 1.5 });
    }
    // Draw molecular bonds
    ctx.lineWidth = 1.2;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const dist = Math.hypot(dx, dy);
        if (dist < minDim * 0.24) {
          ctx.strokeStyle = `rgba(168, 85, 247, ${(1 - dist / (minDim * 0.24)) * 0.45})`;
          ctx.beginPath();
          ctx.moveTo(nodes[i].x, nodes[i].y);
          ctx.lineTo(nodes[j].x, nodes[j].y);
          ctx.stroke();
        }
      }
    }
    // Draw glowing particles
    nodes.forEach((n, idx) => {
      const g = ctx.createRadialGradient(n.x, n.y, 1, n.x, n.y, n.r * 3.5);
      g.addColorStop(0, "#F8FAFC");
      g.addColorStop(0.4, idx % 2 === 0 ? palette.accent : palette.secondary);
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r * 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
    return;
  }

  if (visualType === "horizon-sunset") {
    drawStarfield(ctx, width, height, timeSec * 0.4, 0.35, 60);
    ctx.save();
    const horizonY = height * 0.58;
    const sunR = minDim * 0.18;
    const sunY = horizonY - sunR * (0.28 + shotProgress * 0.25);

    const sunGlow = ctx.createRadialGradient(cx, sunY, sunR * 0.2, cx, sunY, sunR * (2.6 + voiceBoost * 0.4));
    sunGlow.addColorStop(0, "#FEF3C7");
    sunGlow.addColorStop(0.35, "rgba(251, 146, 60, 0.55)");
    sunGlow.addColorStop(1, "rgba(251, 146, 60, 0)");
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(cx, sunY, sunR * 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#FDBA74";
    ctx.beginPath();
    ctx.arc(cx, sunY, sunR * 0.72, 0, Math.PI * 2);
    ctx.fill();

    // Horizon ground plane & shimmering light reflections
    ctx.fillStyle = "rgba(15, 10, 8, 0.88)";
    ctx.fillRect(0, horizonY, width, height - horizonY);
    for (let r = 0; r < 10; r++) {
      const ry = horizonY + 12 + r * 18;
      const rw = minDim * (0.35 - r * 0.024) + Math.sin(timeSec * 2 + r) * 16;
      ctx.fillStyle = `rgba(253, 186, 116, ${0.35 - r * 0.03})`;
      ctx.fillRect(cx - rw / 2, ry, rw, 3);
    }
    ctx.restore();
    return;
  }

  if (visualType === "deep-well-cave") {
    ctx.save();
    // Vertical stone tunnel walls & dramatic overhead light beam descending into darkness
    const topW = minDim * 0.24;
    const botW = minDim * 0.58;
    const beamGrad = ctx.createLinearGradient(cx, 0, cx, height * 0.85);
    beamGrad.addColorStop(0, `rgba(254, 243, 199, ${0.42 + voiceBoost * 0.14})`);
    beamGrad.addColorStop(0.55, "rgba(251, 191, 36, 0.14)");
    beamGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(cx - topW / 2, 0);
    ctx.lineTo(cx + topW / 2, 0);
    ctx.lineTo(cx + botW / 2, height * 0.88);
    ctx.lineTo(cx - botW / 2, height * 0.88);
    ctx.closePath();
    ctx.fill();

    // Concentric stone rings giving depth looking up/down the well
    for (let ring = 1; ring <= 6; ring++) {
      const rx = minDim * (0.1 + ring * 0.075);
      const ry = rx * 0.45;
      const yPos = height * (0.12 + ring * 0.11);
      ctx.strokeStyle = `rgba(217, 119, 6, ${0.34 - ring * 0.04})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, yPos, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Rising luminous motes
    for (let m = 0; m < 22; m++) {
      const my = height * 0.85 - ((timeSec * 28 + m * 42) % (height * 0.78));
      const mx = cx + Math.sin(timeSec + m * 2.1) * (minDim * 0.14);
      ctx.fillStyle = "rgba(253, 230, 138, 0.65)";
      ctx.beginPath();
      ctx.arc(mx, my, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "throne-palace") {
    ctx.save();
    // Grand perspective hall with tall pillars and central royal dais
    const vanishY = height * 0.42;
    const pillarOffsets = [-0.36, -0.22, 0.22, 0.36];
    pillarOffsets.forEach((off, idx) => {
      const px = cx + off * width;
      const pw = width * (0.048 - (idx === 1 || idx === 2 ? 0.014 : 0));
      const pGrad = ctx.createLinearGradient(px - pw / 2, 0, px + pw / 2, 0);
      pGrad.addColorStop(0, "rgba(180, 83, 9, 0.18)");
      pGrad.addColorStop(0.5, "rgba(251, 191, 36, 0.32)");
      pGrad.addColorStop(1, "rgba(120, 53, 15, 0.14)");
      ctx.fillStyle = pGrad;
      ctx.fillRect(px - pw / 2, height * 0.1, pw, height * 0.68);
    });
    // Central grand archway & royal golden floor perspective lines
    ctx.strokeStyle = "rgba(251, 191, 36, 0.32)";
    ctx.lineWidth = 1.6;
    for (let f = -4; f <= 4; f++) {
      ctx.beginPath();
      ctx.moveTo(cx + f * 18, vanishY + minDim * 0.12);
      ctx.lineTo(cx + f * width * 0.16, height * 0.86);
      ctx.stroke();
    }
    const crownGlow = ctx.createRadialGradient(
      cx,
      vanishY,
      10,
      cx,
      vanishY,
      minDim * (0.28 + voiceBoost * 0.05),
    );
    crownGlow.addColorStop(0, "rgba(254, 240, 138, 0.48)");
    crownGlow.addColorStop(1, "rgba(251, 191, 36, 0)");
    ctx.fillStyle = crownGlow;
    ctx.beginPath();
    ctx.arc(cx, vanishY, minDim * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (visualType === "starburst-nova") {
    drawStarfield(ctx, width, height, timeSec, 0.7, 90);
    ctx.save();
    // Radial kinetic shockwave lines & expanding core flash
    const coreR = minDim * (0.1 + shotProgress * 0.16 + voiceBoost * 0.04);
    const coreGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, coreR * 2.2);
    coreGrad.addColorStop(0, "#FFFFFF");
    coreGrad.addColorStop(0.3, palette.accent);
    coreGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 2.2, 0, Math.PI * 2);
    ctx.fill();

    for (let r = 0; r < 28; r++) {
      const ang = (r / 28) * Math.PI * 2 + timeSec * 0.2;
      const inner = minDim * (0.08 + ((timeSec * 0.6 + r * 0.1) % 0.28));
      const outer = inner + minDim * 0.22;
      ctx.strokeStyle = r % 2 === 0 ? palette.accent : "rgba(248, 250, 252, 0.45)";
      ctx.lineWidth = r % 3 === 0 ? 2.6 : 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * inner, cy + Math.sin(ang) * inner);
      ctx.lineTo(cx + Math.cos(ang) * outer, cy + Math.sin(ang) * outer);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (visualType === "tank-silhouette") {
    ctx.save();
    const groundY = height * 0.72;
    // Atmospheric battlefield fog bands
    for (let b = 0; b < 4; b++) {
      const fy = height * (0.28 + b * 0.11);
      const drift = Math.sin(timeSec * 0.4 + b * 1.3) * 45;
      const fogGrad = ctx.createLinearGradient(0, fy, 0, fy + minDim * 0.14);
      fogGrad.addColorStop(0, "rgba(148, 163, 184, 0)");
      fogGrad.addColorStop(0.5, `rgba(148, 163, 184, ${0.06 + b * 0.015})`);
      fogGrad.addColorStop(1, "rgba(148, 163, 184, 0)");
      ctx.fillStyle = fogGrad;
      ctx.fillRect(drift - 60, fy, width + 120, minDim * 0.14);
    }

    // Ground terrain horizon
    ctx.fillStyle = "rgba(8, 12, 18, 0.88)";
    ctx.fillRect(0, groundY, width, height - groundY);
    ctx.strokeStyle = palette.accent;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(width, groundY);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const drawTank = (
      tx: number,
      ty: number,
      scale: number,
      wireframePulse: number,
      tiltRad = 0,
    ) => {
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(tiltRad);
      ctx.scale(scale, scale);
      const hullW = minDim * 0.34;
      const hullH = minDim * 0.085;
      const treadR = hullH * 0.48;

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.beginPath();
      ctx.ellipse(0, hullH * 0.65, hullW * 0.56, treadR * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();

      // Treads housing
      ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-hullW * 0.5, 0, hullW, hullH * 0.62, treadR * 0.65);
      ctx.fill();
      ctx.stroke();

      // Road wheels
      for (let w = -3; w <= 3; w++) {
        const wx = w * (hullW * 0.125);
        const wy = hullH * 0.32;
        ctx.strokeStyle = "rgba(226, 232, 240, 0.45)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(wx, wy, treadR * 0.42, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Armored hull
      ctx.fillStyle = "rgba(30, 41, 59, 0.95)";
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hullW * 0.44, 0);
      ctx.lineTo(-hullW * 0.36, -hullH * 0.58);
      ctx.lineTo(hullW * 0.36, -hullH * 0.58);
      ctx.lineTo(hullW * 0.46, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Turret
      ctx.beginPath();
      ctx.moveTo(-hullW * 0.22, -hullH * 0.58);
      ctx.lineTo(-hullW * 0.15, -hullH * 1.18);
      ctx.lineTo(hullW * 0.16, -hullH * 1.18);
      ctx.lineTo(hullW * 0.24, -hullH * 0.58);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Cannon barrel
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = "#E2E8F0";
      ctx.beginPath();
      ctx.moveTo(hullW * 0.18, -hullH * 0.9);
      ctx.lineTo(hullW * 0.62, -hullH * 1.02);
      ctx.stroke();

      // Decoy wireframe scanlines revealing inflatable illusion
      if (wireframePulse > 0.05) {
        ctx.strokeStyle = `rgba(251, 191, 36, ${0.18 + wireframePulse * 0.38})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        for (let r = -2; r <= 2; r++) {
          ctx.beginPath();
          ctx.moveTo(-hullW * 0.38, -hullH * 0.28 + r * 6);
          ctx.lineTo(hullW * 0.38, -hullH * 0.28 + r * 6);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
    };

    const rumble = Math.sin(timeSec * 8) * 1.2 * (0.4 + voiceBoost);
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.2) + voiceBoost * 0.3;
    drawTank(cx - width * 0.27, groundY - minDim * 0.025, 0.55, pulse * 0.6, 0);
    drawTank(cx + width * 0.29, groundY - minDim * 0.022, 0.5, pulse * 0.5, 0);
    drawTank(cx, groundY - minDim * 0.01 + rumble, 1.02, pulse, Math.sin(timeSec * 1.1) * 0.012);

    // Tactical rangefinder crosshairs
    ctx.strokeStyle = `rgba(248, 250, 252, ${0.18 + voiceBoost * 0.15})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, minDim * 0.29, 0, Math.PI * 2);
    ctx.moveTo(cx - minDim * 0.34, cy);
    ctx.lineTo(cx - minDim * 0.25, cy);
    ctx.moveTo(cx + minDim * 0.25, cy);
    ctx.lineTo(cx + minDim * 0.34, cy);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "binoculars-recon") {
    ctx.save();
    // Valley vista + distant convoy silhouettes viewed through recon optics
    const panShift = Math.sin(timeSec * 0.55) * (width * 0.035);
    const lensR = minDim * 0.245;
    const sep = lensR * 0.72;

    // Mask inside dual binocular circles
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx - sep, cy, lensR, 0, Math.PI * 2);
    ctx.arc(cx + sep, cy, lensR, 0, Math.PI * 2);
    ctx.clip();

    // Valley sky & mist
    const valleySky = ctx.createLinearGradient(0, cy - lensR, 0, cy + lensR);
    valleySky.addColorStop(0, palette.bgMid);
    valleySky.addColorStop(0.6, "rgba(56, 189, 248, 0.18)");
    valleySky.addColorStop(1, "#09111E");
    ctx.fillStyle = valleySky;
    ctx.fillRect(cx - sep - lensR, cy - lensR, (sep + lensR) * 2, lensR * 2);

    // Distant ridge silhouette
    const ridgeY = cy + lensR * 0.22;
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.moveTo(cx - lensR * 2, cy + lensR);
    for (let x = cx - lensR * 2; x <= cx + lensR * 2; x += 18) {
      ctx.lineTo(x, ridgeY + Math.sin((x + panShift) * 0.018) * 14);
    }
    ctx.lineTo(cx + lensR * 2, cy + lensR);
    ctx.closePath();
    ctx.fill();

    // Distant armored column silhouettes in the valley
    for (let k = -2; k <= 2; k++) {
      const kx = cx + k * (minDim * 0.1) + panShift * 0.6;
      const ky = ridgeY + 12 + (Math.abs(k) % 2) * 8;
      ctx.fillStyle = "rgba(226, 232, 240, 0.65)";
      ctx.fillRect(kx - 14, ky - 6, 28, 8);
      ctx.fillRect(kx - 7, ky - 11, 14, 5);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(kx + 7, ky - 9, 13, 2);
    }

    // Optical reticle markings
    ctx.strokeStyle = `rgba(56, 189, 248, ${0.42 + voiceBoost * 0.25})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx - sep - lensR * 0.8, cy);
    ctx.lineTo(cx + sep + lensR * 0.8, cy);
    ctx.moveTo(cx, cy - lensR * 0.6);
    ctx.lineTo(cx, cy + lensR * 0.6);
    ctx.stroke();
    for (let m = -6; m <= 6; m++) {
      const mx = cx + m * 22;
      const tickH = m % 2 === 0 ? 9 : 5;
      ctx.beginPath();
      ctx.moveTo(mx, cy - tickH);
      ctx.lineTo(mx, cy + tickH);
      ctx.stroke();
    }
    ctx.restore();

    // Dark binocular outer housing rings
    ctx.strokeStyle = "rgba(2, 6, 23, 0.9)";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(cx - sep, cy, lensR + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + sep, cy, lensR + 4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx - sep, cy, lensR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + sep, cy, lensR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "radar-radio") {
    ctx.save();
    const radarR = minDim * 0.3;
    // Polar radar rings & axis crosshairs
    for (let ring = 1; ring <= 4; ring++) {
      const r = (radarR / 4) * ring;
      ctx.strokeStyle =
        ring === 4 ? palette.accent : `rgba(56, 189, 248, ${0.18 + ring * 0.05})`;
      ctx.lineWidth = ring === 4 ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - radarR, cy);
    ctx.lineTo(cx + radarR, cy);
    ctx.moveTo(cx, cy - radarR);
    ctx.lineTo(cx, cy + radarR);
    ctx.stroke();

    // Rotating radar sweep wedge
    const sweepAng = timeSec * 1.45;
    for (let s = 0; s < 14; s++) {
      const a0 = sweepAng - s * 0.045;
      const a1 = a0 - 0.05;
      ctx.fillStyle = `rgba(34, 211, 238, ${(1 - s / 14) * 0.24})`;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radarR, a1, a0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = "#67E8F9";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAng) * radarR, cy + Math.sin(sweepAng) * radarR);
    ctx.stroke();

    // Encrypted Morse/radio pulse blips
    const blips = [
      { ang: 0.7, dist: 0.55 },
      { ang: 2.3, dist: 0.78 },
      { ang: 4.1, dist: 0.42 },
      { ang: 5.4, dist: 0.68 },
    ];
    blips.forEach((b, idx) => {
      const bx = cx + Math.cos(b.ang) * radarR * b.dist;
      const by = cy + Math.sin(b.ang) * radarR * b.dist;
      const pulse = 0.45 + 0.55 * Math.abs(Math.sin(timeSec * 3.1 + idx));
      ctx.fillStyle = `rgba(251, 191, 36, ${pulse})`;
      ctx.beginPath();
      ctx.arc(bx, by, 4 + voiceBoost * 3, 0, Math.PI * 2);
      ctx.fill();
    });

    // Live encrypted radio signal wave below
    const waveY = cy + radarR + minDim * 0.08;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let x = width * 0.16; x <= width * 0.84; x += 6) {
      const norm = (x - width * 0.16) / (width * 0.68);
      const env = Math.sin(norm * Math.PI);
      const wy =
        waveY +
        Math.sin(x * 0.06 + timeSec * 9) *
          (10 + voiceBoost * 18) *
          env *
          (Math.sin(x * 0.013 - timeSec * 2) > 0 ? 1 : 0.35);
      if (x === width * 0.16) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "sound-speakers") {
    ctx.save();
    const sx = cx - minDim * 0.18;
    const sy = cy;

    // Night ground horizon
    const groundY = height * 0.74;
    ctx.fillStyle = "rgba(7, 10, 18, 0.85)";
    ctx.fillRect(0, groundY, width, height - groundY);

    // Expanding giant acoustic shockwaves blasting across the valley
    for (let w = 0; w < 6; w++) {
      const prog = ((timeSec * 0.75 + w / 6) % 1);
      const radius = minDim * (0.08 + prog * 0.56);
      const alpha = (1 - prog) * (0.45 + voiceBoost * 0.35);
      ctx.strokeStyle = w % 2 === 0 ? `rgba(245, 158, 11, ${alpha})` : `rgba(253, 224, 71, ${alpha})`;
      ctx.lineWidth = 3.2 - prog * 1.6;
      ctx.beginPath();
      ctx.arc(sx + minDim * 0.09, sy, radius, -Math.PI * 0.36, Math.PI * 0.36);
      ctx.stroke();
    }

    // Half-track vehicle & twin acoustic horn speaker silhouette
    ctx.fillStyle = "rgba(15, 23, 42, 0.95)";
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.2;
    const truckW = minDim * 0.22;
    const truckH = minDim * 0.08;
    ctx.beginPath();
    ctx.roundRect(sx - truckW * 0.65, groundY - truckH, truckW, truckH * 0.78, 6);
    ctx.fill();
    ctx.stroke();

    // Giant loudspeaker cones pointing right
    [-0.08, 0.03].forEach((offset) => {
      const hy = sy + offset * minDim;
      ctx.fillStyle = "rgba(30, 41, 59, 0.95)";
      ctx.beginPath();
      ctx.moveTo(sx - minDim * 0.04, hy - minDim * 0.025);
      ctx.lineTo(sx + minDim * 0.1, hy - minDim * 0.07);
      ctx.lineTo(sx + minDim * 0.1, hy + minDim * 0.07);
      ctx.lineTo(sx - minDim * 0.04, hy + minDim * 0.025);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    // Audio-reactive frequency bars at right
    const barCount = 14;
    for (let b = 0; b < barCount; b++) {
      const bx = cx + minDim * 0.08 + b * (minDim * 0.024);
      const bh =
        minDim *
        (0.04 + 0.14 * Math.abs(Math.sin(timeSec * 6.5 + b * 0.7)) * (0.5 + voiceBoost));
      ctx.fillStyle = `rgba(251, 191, 36, ${0.42 + voiceBoost * 0.4})`;
      ctx.fillRect(bx, sy - bh / 2, minDim * 0.012, bh);
    }
    ctx.restore();
    return;
  }

  if (visualType === "tactical-map") {
    ctx.save();
    // Military map grid
    ctx.strokeStyle = "rgba(45, 212, 191, 0.12)";
    ctx.lineWidth = 1;
    const step = minDim * 0.09;
    for (let x = width * 0.08; x < width * 0.92; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, height * 0.1);
      ctx.lineTo(x, height * 0.86);
      ctx.stroke();
    }
    for (let y = height * 0.1; y < height * 0.86; y += step) {
      ctx.beginPath();
      ctx.moveTo(width * 0.08, y);
      ctx.lineTo(width * 0.92, y);
      ctx.stroke();
    }

    // Winding Rhine River frontier line
    ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
    ctx.lineWidth = minDim * 0.022;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + width * 0.06, height * 0.08);
    ctx.bezierCurveTo(
      cx - width * 0.05,
      height * 0.34,
      cx + width * 0.12,
      height * 0.56,
      cx - width * 0.02,
      height * 0.88,
    );
    ctx.stroke();

    // Animated dashed crossing vector arrow across river
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3.2;
    ctx.setLineDash([12, 9]);
    ctx.lineDashOffset = -timeSec * 38;
    ctx.beginPath();
    ctx.moveTo(cx - width * 0.24, cy + minDim * 0.08);
    ctx.quadraticCurveTo(cx - width * 0.02, cy - minDim * 0.08, cx + width * 0.22, cy - minDim * 0.04);
    ctx.stroke();
    ctx.setLineDash([]);

    // Decoy sector target zone & pulsing frontline circles
    const zones = [
      { x: cx - width * 0.22, y: cy + minDim * 0.08, r: minDim * 0.085, color: "#10B981" },
      { x: cx + width * 0.21, y: cy - minDim * 0.04, r: minDim * 0.095, color: "#F59E0B" },
    ];
    zones.forEach((z, idx) => {
      const pulseR = z.r * (1 + 0.14 * Math.sin(timeSec * 2.5 + idx) + voiceBoost * 0.08);
      ctx.strokeStyle = z.color;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(z.x, z.y, pulseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = z.color;
      ctx.beginPath();
      ctx.arc(z.x, z.y, 5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
    return;
  }

  if (visualType === "classified-dossier") {
    ctx.save();
    // Archival dossier page frame + film perforations
    const docW = minDim * 0.62;
    const docH = minDim * 0.48;
    const dx = cx - docW / 2;
    const dy = cy - docH / 2;

    ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(dx, dy, docW, docH, 8);
    ctx.fill();
    ctx.stroke();

    // Text lines & animated redaction bars revealing secret file
    const reveal = easeInOut(Math.min(1, shotProgress * 1.35));
    for (let row = 0; row < 6; row++) {
      const ry = dy + docH * (0.18 + row * 0.12);
      const rw = docW * (0.72 - (row % 3) * 0.11);
      ctx.fillStyle = "rgba(226, 232, 240, 0.24)";
      ctx.fillRect(dx + docW * 0.1, ry, rw, 5);

      if (row % 2 === 1) {
        const redactRemain = Math.max(0.15, 1 - reveal * 0.85);
        ctx.fillStyle = "rgba(2, 6, 23, 0.92)";
        ctx.fillRect(dx + docW * 0.1, ry - 4, rw * redactRemain, 13);
      }
    }

    // Tilted "DECLASSIFIED 1996" documentary stamp seal
    ctx.save();
    ctx.translate(cx + docW * 0.14, cy + docH * 0.12);
    ctx.rotate(-0.16);
    const stampW = docW * 0.48;
    const stampH = minDim * 0.085;
    ctx.strokeStyle = `rgba(239, 68, 68, ${0.72 + voiceBoost * 0.2})`;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(-stampW / 2, -stampH / 2, stampW, stampH);
    ctx.fillStyle = "rgba(248, 113, 113, 0.9)";
    ctx.font = `700 ${Math.round(minDim * 0.032)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.direction = "ltr";
    ctx.fillText("ARCHIVAL RECORD", 0, 0);
    ctx.restore();

    ctx.restore();
    return;
  }

  if (visualType === "medieval-cobblestone") {
    ctx.save();
    const vanishY = height * 0.44;
    const alleyTopW = width * 0.14;
    const alleyBotW = width * 0.78;

    // Warm sunlit / torchlit mist at end of narrow Strasbourg alley
    const endGlow = ctx.createRadialGradient(
      cx,
      vanishY,
      10,
      cx,
      vanishY,
      minDim * (0.36 + voiceBoost * 0.08),
    );
    endGlow.addColorStop(0, "rgba(253, 224, 71, 0.55)");
    endGlow.addColorStop(0.45, "rgba(245, 158, 11, 0.22)");
    endGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = endGlow;
    ctx.fillRect(0, 0, width, height);

    // Left & right half-timbered 1518 facades converging in perspective
    ctx.fillStyle = "rgba(15, 12, 10, 0.9)";
    ctx.strokeStyle = "rgba(245, 158, 11, 0.32)";
    ctx.lineWidth = 2;

    // Left facade
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(cx - alleyTopW * 0.5, vanishY * 0.45);
    ctx.lineTo(cx - alleyTopW * 0.5, vanishY + minDim * 0.08);
    ctx.lineTo(cx - alleyBotW * 0.5, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Right facade
    ctx.beginPath();
    ctx.moveTo(width, 0);
    ctx.lineTo(cx + alleyTopW * 0.5, vanishY * 0.45);
    ctx.lineTo(cx + alleyTopW * 0.5, vanishY + minDim * 0.08);
    ctx.lineTo(cx + alleyBotW * 0.5, height);
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Timber cross-beams on side walls
    ctx.strokeStyle = "rgba(217, 119, 6, 0.22)";
    ctx.lineWidth = 2;
    for (let f = 1; f <= 4; f++) {
      const t = f / 5;
      const lx = (cx - alleyTopW * 0.5) * (1 - t);
      const rx = width - (width - (cx + alleyTopW * 0.5)) * (1 - t);
      ctx.beginPath();
      ctx.moveTo(lx, height * 0.14);
      ctx.lineTo(lx, height * 0.85);
      ctx.moveTo(rx, height * 0.14);
      ctx.lineTo(rx, height * 0.85);
      ctx.stroke();
    }

    // Cobblestone perspective arcs along alley floor
    const floorTop = vanishY + minDim * 0.08;
    for (let r = 0; r < 9; r++) {
      const prog = Math.pow((r + ((timeSec * 0.35) % 1)) / 9, 1.35);
      const ry = floorTop + prog * (height - floorTop);
      const rowHalfW = (alleyTopW * 0.5 + prog * (alleyBotW * 0.5 - alleyTopW * 0.5));
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.12 + prog * 0.24})`;
      ctx.lineWidth = 1 + prog * 1.4;
      ctx.beginPath();
      ctx.moveTo(cx - rowHalfW, ry);
      ctx.lineTo(cx + rowHalfW, ry);
      ctx.stroke();
    }

    // Lone silhouette stepping into the narrow alley
    const figH = minDim * 0.22;
    const figY = floorTop + minDim * 0.24;
    const sway = Math.sin(timeSec * 3.1) * 8;
    ctx.fillStyle = "rgba(2, 6, 23, 0.92)";
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx + sway * 0.4, figY - figH * 0.85, figH * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - figH * 0.12 + sway * 0.3, figY - figH * 0.72);
    ctx.lineTo(cx + figH * 0.12 + sway * 0.3, figY - figH * 0.72);
    ctx.lineTo(cx + figH * 0.16, figY);
    ctx.lineTo(cx - figH * 0.16, figY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    return;
  }

  if (visualType === "dancing-plague-crowd") {
    ctx.save();
    const stageY = height * 0.74;

    // Wooden platform / public square ground
    ctx.fillStyle = "rgba(24, 14, 10, 0.9)";
    ctx.fillRect(0, stageY, width, height - stageY);
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, stageY);
    ctx.lineTo(width, stageY);
    ctx.stroke();

    // Invisible puppet strings & frantic rhythmic shockwaves
    for (let ring = 0; ring < 4; ring++) {
      const r = minDim * (0.14 + ((timeSec * 0.55 + ring * 0.25) % 1) * 0.38);
      ctx.strokeStyle = `rgba(251, 113, 133, ${0.26 - ring * 0.04 + voiceBoost * 0.12})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crowd of 9 convulsing / dancing silhouettes across the square
    for (let i = -4; i <= 4; i++) {
      const distFactor = 1 - Math.abs(i) * 0.09;
      const fx = cx + i * (width * 0.088);
      const fy = stageY + (Math.abs(i) % 2) * 8;
      const h = minDim * 0.34 * distFactor;
      const phase = timeSec * (4.6 + (Math.abs(i) % 3) * 0.9) + i * 1.3;
      const lean = Math.sin(phase) * (minDim * 0.025);
      const armLift = Math.cos(phase * 1.3) * (h * 0.22);

      // Faint tension line pulling upward like invisible strings
      ctx.strokeStyle = `rgba(253, 164, 175, ${0.14 + voiceBoost * 0.15})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(fx + lean, fy - h * 0.85);
      ctx.lineTo(fx + lean * 0.3, 0);
      ctx.stroke();

      // Head
      ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
      ctx.strokeStyle = i === 0 ? "#FDA4AF" : palette.accent;
      ctx.lineWidth = i === 0 ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(fx + lean, fy - h * 0.86, h * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Twisting torso + raised limbs
      ctx.beginPath();
      ctx.moveTo(fx + lean * 0.6, fy - h * 0.74);
      ctx.lineTo(fx, fy - h * 0.34);
      // Left & right raised arms
      ctx.moveTo(fx - h * 0.24, fy - h * 0.62 + armLift);
      ctx.lineTo(fx + lean * 0.6, fy - h * 0.68);
      ctx.lineTo(fx + h * 0.24, fy - h * 0.62 - armLift);
      // Legs in motion
      ctx.moveTo(fx, fy - h * 0.34);
      ctx.lineTo(fx - h * 0.12 + lean * 0.5, fy);
      ctx.moveTo(fx, fy - h * 0.34);
      ctx.lineTo(fx + h * 0.12 - lean * 0.5, fy);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (visualType === "ergot-rye-spores") {
    ctx.save();
    // Damp night/mist backdrop with swaying golden-amber rye stalks & glowing violet ergot spores
    const mistGrad = ctx.createRadialGradient(
      cx,
      cy,
      minDim * 0.06,
      cx,
      cy,
      minDim * (0.55 + voiceBoost * 0.1),
    );
    mistGrad.addColorStop(0, "rgba(168, 85, 247, 0.26)");
    mistGrad.addColorStop(0.55, "rgba(217, 119, 6, 0.1)");
    mistGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, 0, width, height);

    const baseY = height * 0.86;
    for (let s = 0; s < 11; s++) {
      const sx = width * (0.1 + s * 0.08);
      const stalkH = minDim * (0.42 + (s % 3) * 0.09);
      const sway = Math.sin(timeSec * 1.5 + s * 0.8) * (minDim * 0.035);
      const tipX = sx + sway;
      const tipY = baseY - stalkH;

      // Rye stem
      ctx.strokeStyle = "rgba(251, 191, 36, 0.45)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(sx, baseY);
      ctx.quadraticCurveTo(sx + sway * 0.3, baseY - stalkH * 0.5, tipX, tipY);
      ctx.stroke();

      // Rye grain head with dark violet ergot sclerotia
      for (let g = 0; g < 6; g++) {
        const gy = tipY + g * (minDim * 0.025);
        const gx = tipX - sway * (g * 0.04) + (g % 2 === 0 ? -7 : 7);
        const isInfected = (s + g) % 3 === 0;
        ctx.fillStyle = isInfected ? "#A855F7" : "rgba(253, 224, 71, 0.72)";
        ctx.beginPath();
        ctx.ellipse(gx, gy, isInfected ? 6.5 : 4.5, isInfected ? 11 : 7, g % 2 === 0 ? -0.35 : 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Floating microscopic hallucinogenic spores & molecular rings
    for (let p = 0; p < 28; p++) {
      const px = ((p * 167 + timeSec * 18) % width);
      const py = height * 0.78 - ((timeSec * (26 + (p % 4) * 10) + p * 53) % (height * 0.66));
      const r = 2.5 + (p % 3) * 1.8 + voiceBoost * 1.5;
      ctx.fillStyle = p % 2 === 0 ? "rgba(192, 132, 252, 0.75)" : "rgba(251, 113, 133, 0.65)";
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "mind-fracture") {
    ctx.save();
    // Glowing concentric psychological shockwaves + cranial silhouette + fracture lines
    for (let w = 1; w <= 5; w++) {
      const r = minDim * (0.09 + w * 0.068) + Math.sin(timeSec * 3.2 - w) * 6 + voiceBoost * 12;
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.42 - w * 0.06})`;
      ctx.lineWidth = w === 1 ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Stylized human head silhouette at center
    const headR = minDim * 0.145;
    const coreGlow = ctx.createRadialGradient(cx, cy, 6, cx, cy, headR * 1.9);
    coreGlow.addColorStop(0, "rgba(251, 113, 133, 0.62)");
    coreGlow.addColorStop(0.55, "rgba(225, 29, 72, 0.2)");
    coreGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, headR * 1.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.strokeStyle = "#FDA4AF";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy - headR * 0.12, headR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Neck/shoulders base
    ctx.beginPath();
    ctx.moveTo(cx - headR * 0.36, cy + headR * 0.8);
    ctx.lineTo(cx - headR * 0.85, cy + headR * 1.48);
    ctx.lineTo(cx + headR * 0.85, cy + headR * 1.48);
    ctx.lineTo(cx + headR * 0.36, cy + headR * 0.8);
    ctx.stroke();

    // Jagged lightning / psychological fracture arcs radiating inside & out
    ctx.strokeStyle = `rgba(254, 240, 138, ${0.55 + voiceBoost * 0.35})`;
    ctx.lineWidth = 2;
    for (let f = 0; f < 6; f++) {
      const ang = (f / 6) * Math.PI * 2 + 0.3;
      const jitter = Math.sin(timeSec * 10 + f) * 5;
      const r1 = headR * 0.25;
      const r2 = headR * 0.72;
      const r3 = headR * (1.25 + voiceBoost * 0.3);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r1, cy - headR * 0.12 + Math.sin(ang) * r1);
      ctx.lineTo(cx + Math.cos(ang + 0.14) * r2 + jitter, cy - headR * 0.12 + Math.sin(ang + 0.14) * r2);
      ctx.lineTo(cx + Math.cos(ang - 0.08) * r3, cy - headR * 0.12 + Math.sin(ang - 0.08) * r3);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (visualType === "molasses-tank") {
    ctx.save();
    const groundY = height * 0.78;
    const tankW = minDim * 0.42;
    const tankH = minDim * 0.52;
    const tx = cx - tankW / 2;
    const ty = groundY - tankH;

    // Ground platform & industrial twilight glow
    const glow = ctx.createRadialGradient(
      cx,
      cy,
      minDim * 0.05,
      cx,
      cy,
      minDim * (0.48 + voiceBoost * 0.1),
    );
    glow.addColorStop(0, "rgba(217, 119, 6, 0.35)");
    glow.addColorStop(0.6, "rgba(180, 83, 9, 0.12)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "rgba(10, 8, 6, 0.9)";
    ctx.fillRect(0, groundY, width, height - groundY);

    // Massive riveted brown-painted steel cylinder
    const bodyGrad = ctx.createLinearGradient(tx, ty, tx + tankW, ty);
    bodyGrad.addColorStop(0, "#1C1410");
    bodyGrad.addColorStop(0.35, "#451A03");
    bodyGrad.addColorStop(0.7, "#291408");
    bodyGrad.addColorStop(1, "#0F0A07");
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(tx, ty, tankW, tankH, 6);
    ctx.fill();
    ctx.stroke();

    // Conical roof
    ctx.fillStyle = "rgba(28, 20, 16, 0.95)";
    ctx.beginPath();
    ctx.moveTo(tx - 10, ty);
    ctx.lineTo(cx, ty - minDim * 0.08);
    ctx.lineTo(tx + tankW + 10, ty);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Horizontal steel plate seams & vibrating rivets
    const tremor = Math.sin(timeSec * 14) * (1.2 + voiceBoost * 2.5);
    for (let s = 1; s <= 4; s++) {
      const sy = ty + (tankH / 5) * s;
      ctx.strokeStyle = "rgba(251, 191, 36, 0.32)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(tx, sy);
      ctx.lineTo(tx + tankW, sy);
      ctx.stroke();

      // Flying / popping rivets near fracture seam
      if (s === 3) {
        const sparkX = tx + tankW * 0.68 + ((timeSec * 190) % (width * 0.25));
        const sparkY = sy - ((timeSec * 70) % 45);
        ctx.fillStyle = "#FDE047";
        ctx.beginPath();
        ctx.arc(sparkX, sparkY, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Oozing dark amber molasses drips down seams
    for (let d = 0; d < 6; d++) {
      const dx = tx + tankW * (0.16 + d * 0.135);
      const dripLen = minDim * (0.08 + ((timeSec * 0.35 + d * 0.27) % 1) * 0.22);
      const dy0 = ty + tankH * (0.38 + (d % 2) * 0.18);
      ctx.strokeStyle = "rgba(217, 119, 6, 0.72)";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(dx, dy0);
      ctx.lineTo(dx, Math.min(groundY, dy0 + dripLen));
      ctx.stroke();
    }

    // Glowing structural stress fracture crack pulsing across lower wall
    ctx.strokeStyle = `rgba(251, 113, 133, ${0.55 + voiceBoost * 0.35})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(tx + tankW * 0.62 + tremor * 0.3, ty + tankH * 0.35);
    ctx.lineTo(tx + tankW * 0.56, ty + tankH * 0.52);
    ctx.lineTo(tx + tankW * 0.68, ty + tankH * 0.68);
    ctx.lineTo(tx + tankW * 0.61, ty + tankH * 0.88);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "dark-tsunami") {
    ctx.save();
    // Surging 25-foot dark amber-black viscous tidal wave across city skyline
    const horizonY = height * 0.72;

    // Background streetlamp & elevated girder silhouettes
    ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
    ctx.lineWidth = 3;
    for (let g = 0; g < 5; g++) {
      const gx = width * (0.14 + g * 0.18);
      ctx.beginPath();
      ctx.moveTo(gx, height * 0.26);
      ctx.lineTo(gx, horizonY);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, height * 0.3);
    ctx.lineTo(width, height * 0.3);
    ctx.stroke();

    // Layered dark molasses tsunami waves rolling left-to-right
    for (let layer = 0; layer < 4; layer++) {
      const baseH = height * (0.44 + layer * 0.085);
      const amp = (22 + layer * 9) * (1 + voiceBoost * 0.3);
      const speed = 2.4 + layer * 0.6;
      const grad = ctx.createLinearGradient(0, baseH - amp, 0, height);
      grad.addColorStop(0, layer === 0 ? "rgba(180, 83, 9, 0.52)" : "rgba(69, 26, 3, 0.88)");
      grad.addColorStop(0.5, "rgba(28, 16, 10, 0.94)");
      grad.addColorStop(1, "rgba(10, 6, 4, 0.98)");

      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 18) {
        const crest =
          Math.sin(x * 0.008 - timeSec * speed + layer * 1.1) * amp +
          Math.cos(x * 0.019 - timeSec * 1.6) * (amp * 0.4);
        ctx.lineTo(x, baseH + crest);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle =
        layer === 0
          ? `rgba(251, 191, 36, ${0.48 + voiceBoost * 0.28})`
          : "rgba(217, 119, 6, 0.4)";
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Swept debris & flying steel rivets
    for (let p = 0; p < 18; p++) {
      const px = ((p * 151 + timeSec * 190) % (width + 60)) - 30;
      const py = height * 0.42 + ((p * 47) % (height * 0.32)) + Math.sin(timeSec * 4 + p) * 14;
      ctx.fillStyle = p % 3 === 0 ? "rgba(253, 224, 71, 0.72)" : "rgba(217, 119, 6, 0.65)";
      ctx.fillRect(px, py, 6 + (p % 3) * 4, 3);
    }
    ctx.restore();
    return;
  }

  if (visualType === "blueprint-stress") {
    ctx.save();
    // Crisp cyan architectural blueprint grid
    ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
    ctx.lineWidth = 1;
    const step = minDim * 0.065;
    for (let x = width * 0.08; x <= width * 0.92; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, height * 0.1);
      ctx.lineTo(x, height * 0.86);
      ctx.stroke();
    }
    for (let y = height * 0.1; y <= height * 0.86; y += step) {
      ctx.beginPath();
      ctx.moveTo(width * 0.08, y);
      ctx.lineTo(width * 0.92, y);
      ctx.stroke();
    }

    // Cross-section tank schematic
    const bw = minDim * 0.38;
    const bh = minDim * 0.42;
    const bx = cx - bw / 2;
    const by = cy - bh / 2;
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 2.2;
    ctx.strokeRect(bx, by, bw, bh);

    // Dimension callout lines & thickness tolerance markers
    ctx.strokeStyle = "rgba(186, 230, 253, 0.55)";
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(bx - minDim * 0.08, by);
    ctx.lineTo(bx - minDim * 0.08, by + bh);
    ctx.moveTo(bx, by - minDim * 0.06);
    ctx.lineTo(bx + bw, by - minDim * 0.06);
    ctx.stroke();
    ctx.setLineDash([]);

    // Internal thermal pressure expansion arrows pushing outward against thin walls
    const push = ((timeSec * 32) % 18) + voiceBoost * 10;
    ctx.strokeStyle = "#FB7185";
    ctx.lineWidth = 2.4;
    for (let row = 0; row < 4; row++) {
      const ay = by + bh * (0.2 + row * 0.2);
      [-1, 1].forEach((dir) => {
        const startX = cx + dir * minDim * 0.04;
        const endX = cx + dir * (bw * 0.44 + push * 0.35);
        ctx.beginPath();
        ctx.moveTo(startX, ay);
        ctx.lineTo(endX, ay);
        ctx.moveTo(endX - dir * 8, ay - 6);
        ctx.lineTo(endX, ay);
        ctx.lineTo(endX - dir * 8, ay + 6);
        ctx.stroke();
      });
    }

    // Pulsing crimson structural stress zone
    const stressR = minDim * (0.09 + 0.03 * Math.sin(timeSec * 4) + voiceBoost * 0.03);
    ctx.strokeStyle = "rgba(244, 63, 94, 0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx + bw, by + bh * 0.68, stressR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "gavel-courthouse") {
    ctx.save();
    // Monumental courthouse pillars + balanced scales of justice
    const baseY = height * 0.78;
    const topY = height * 0.16;

    // Pediment & classical columns
    ctx.strokeStyle = "rgba(251, 191, 36, 0.25)";
    ctx.lineWidth = 2;
    [-0.32, -0.2, 0.2, 0.32].forEach((off) => {
      const px = cx + off * width;
      ctx.fillStyle = "rgba(251, 191, 36, 0.08)";
      ctx.fillRect(px - minDim * 0.025, topY + minDim * 0.08, minDim * 0.05, baseY - topY - minDim * 0.08);
      ctx.strokeRect(px - minDim * 0.025, topY + minDim * 0.08, minDim * 0.05, baseY - topY - minDim * 0.08);
    });

    // Scales of justice center beam & tilting pans
    const tilt = Math.sin(timeSec * 1.1) * 0.08 + voiceBoost * 0.05;
    const pillarTopY = cy - minDim * 0.16;
    const beamHalfW = minDim * 0.24;

    // Central stand
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx, baseY - minDim * 0.05);
    ctx.lineTo(cx, pillarTopY);
    ctx.moveTo(cx - minDim * 0.12, baseY - minDim * 0.05);
    ctx.lineTo(cx + minDim * 0.12, baseY - minDim * 0.05);
    ctx.stroke();

    // Tilting beam
    const lx = cx - Math.cos(tilt) * beamHalfW;
    const ly = pillarTopY - Math.sin(tilt) * beamHalfW;
    const rx = cx + Math.cos(tilt) * beamHalfW;
    const ry = pillarTopY + Math.sin(tilt) * beamHalfW;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(rx, ry);
    ctx.stroke();

    // Left & right hanging scale pans
    [
      { x: lx, y: ly },
      { x: rx, y: ry },
    ].forEach((pan) => {
      const panY = pan.y + minDim * 0.16;
      const panW = minDim * 0.11;
      ctx.strokeStyle = "rgba(248, 250, 252, 0.55)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pan.x, pan.y);
      ctx.lineTo(pan.x - panW * 0.5, panY);
      ctx.moveTo(pan.x, pan.y);
      ctx.lineTo(pan.x + panW * 0.5, panY);
      ctx.stroke();

      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(pan.x, panY, panW * 0.5, 0, Math.PI);
      ctx.stroke();
    });
    ctx.restore();
    return;
  }

  if (visualType === "vacuum-suction-vortex") {
    ctx.save();
    // Sleek studio radial spotlight backdrop
    const spotGrad = ctx.createRadialGradient(cx, cy * 0.85, 8, cx, cy, minDim * 0.56);
    spotGrad.addColorStop(0, "rgba(56, 189, 248, 0.28)");
    spotGrad.addColorStop(0.55, "rgba(14, 165, 233, 0.10)");
    spotGrad.addColorStop(1, "rgba(2, 6, 23, 0)");
    ctx.fillStyle = spotGrad;
    ctx.fillRect(0, 0, width, height);

    // Polished showroom floor & horizon glow
    const floorY = height * 0.74;
    ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.1, floorY);
    ctx.lineTo(width * 0.9, floorY);
    ctx.stroke();

    // Sleek modern canister vacuum silhouette on right-center
    const bodyX = cx + minDim * 0.09;
    const bodyY = floorY - minDim * 0.22;
    const bodyW = minDim * 0.19;
    const bodyH = minDim * 0.21;

    const drumGrad = ctx.createLinearGradient(bodyX - bodyW / 2, bodyY, bodyX + bodyW / 2, bodyY + bodyH);
    drumGrad.addColorStop(0, "#334155");
    drumGrad.addColorStop(0.5, "#0F172A");
    drumGrad.addColorStop(1, "#1E293B");
    ctx.fillStyle = drumGrad;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(bodyX - bodyW / 2, bodyY, bodyW, bodyH, minDim * 0.028);
    ctx.fill();
    ctx.stroke();

    // Top motor cap & handle arc
    ctx.fillStyle = "#0EA5E9";
    ctx.beginPath();
    ctx.roundRect(bodyX - bodyW * 0.42, bodyY - minDim * 0.045, bodyW * 0.84, minDim * 0.05, minDim * 0.02);
    ctx.fill();
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(bodyX, bodyY - minDim * 0.045, bodyW * 0.24, Math.PI, 0);
    ctx.stroke();

    // Glowing cyclone window inside drum
    ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
    ctx.lineWidth = 2;
    for (let ring = 0; ring < 3; ring++) {
      const r = minDim * (0.026 + ring * 0.022) + voiceBoost * 4;
      const rot = timeSec * (4 - ring) + ring;
      ctx.beginPath();
      ctx.arc(bodyX, bodyY + bodyH * 0.55, r, rot, rot + Math.PI * 1.45);
      ctx.stroke();
    }

    // Wheels under canister
    [-bodyW * 0.34, bodyW * 0.34].forEach((wx) => {
      ctx.fillStyle = "#020617";
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(bodyX + wx, floorY - minDim * 0.015, minDim * 0.026, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // Flexible hose & suction nozzle sweeping left-center
    const nozzleX = cx - minDim * 0.17;
    const nozzleY = floorY - minDim * 0.025;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.85)";
    ctx.lineWidth = minDim * 0.022;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(bodyX - bodyW * 0.48, bodyY + bodyH * 0.25);
    ctx.bezierCurveTo(
      cx - minDim * 0.02,
      bodyY - minDim * 0.12,
      nozzleX - minDim * 0.02,
      cy + minDim * 0.02,
      nozzleX,
      nozzleY - minDim * 0.09,
    );
    ctx.stroke();

    // Nozzle head
    ctx.fillStyle = "#0EA5E9";
    ctx.beginPath();
    ctx.roundRect(nozzleX - minDim * 0.075, nozzleY - minDim * 0.015, minDim * 0.15, minDim * 0.032, 6);
    ctx.fill();

    // Spiraling cyclone suction streams & sparkling particles lifted upward into nozzle
    for (let p = 0; p < 34; p++) {
      const phase = (timeSec * (1.2 + (p % 4) * 0.25) + p * 0.13) % 1;
      const spread = (1 - phase) * minDim * 0.22;
      const angle = phase * Math.PI * 5 + p * 0.9;
      const px = nozzleX + Math.cos(angle) * spread * 0.65 - (1 - phase) * minDim * 0.08;
      const py = floorY - minDim * 0.02 - phase * minDim * 0.26 - voiceBoost * 10 * phase;
      const alpha = (1 - phase * 0.75) * (0.6 + voiceBoost * 0.4);
      ctx.fillStyle = p % 3 === 0 ? `rgba(224, 242, 254, ${alpha})` : `rgba(56, 189, 248, ${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, 2 + (p % 3) * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "wet-dry-waves") {
    ctx.save();
    const floorY = height * 0.68;
    const sweepProgress = (Math.sin(timeSec * 1.4) + 1) * 0.5;
    const beamX = width * (0.18 + sweepProgress * 0.64);

    // Split left (liquid blue) vs right (dry amber) ambient glow
    const leftGrad = ctx.createRadialGradient(width * 0.28, cy, 10, width * 0.28, cy, minDim * 0.45);
    leftGrad.addColorStop(0, "rgba(6, 182, 212, 0.28)");
    leftGrad.addColorStop(1, "rgba(6, 182, 212, 0)");
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 0, width * 0.5, height);

    const rightGrad = ctx.createRadialGradient(width * 0.72, cy, 10, width * 0.72, cy, minDim * 0.45);
    rightGrad.addColorStop(0, "rgba(251, 191, 36, 0.22)");
    rightGrad.addColorStop(1, "rgba(251, 191, 36, 0)");
    ctx.fillStyle = rightGrad;
    ctx.fillRect(width * 0.5, 0, width * 0.5, height);

    // Glossy dual-mode horizontal waves
    for (let layer = 0; layer < 4; layer++) {
      ctx.strokeStyle = layer % 2 === 0 ? "rgba(34, 211, 238, 0.75)" : "rgba(251, 191, 36, 0.6)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let x = width * 0.08; x <= width * 0.92; x += 12) {
        const amp = minDim * (0.045 + voiceBoost * 0.03) * (1 - layer * 0.15);
        const y =
          floorY -
          minDim * (0.12 + layer * 0.04) +
          Math.sin(x * 0.015 + timeSec * (3.2 + layer * 0.4)) * amp;
        if (x === width * 0.08) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Left: rising aqua water droplets; Right: clean dry golden specs pulled inward
    for (let i = 0; i < 18; i++) {
      const dx = width * 0.12 + ((i * 53) % (width * 0.34));
      const dy = floorY - ((timeSec * 65 + i * 37) % (minDim * 0.34));
      ctx.fillStyle = "rgba(56, 189, 248, 0.8)";
      ctx.beginPath();
      ctx.arc(dx, dy, 3 + (i % 3) * 1.5, 0, Math.PI * 2);
      ctx.fill();

      const gx = width * 0.54 + ((i * 61) % (width * 0.34));
      const gy = floorY - ((timeSec * 55 + i * 29) % (minDim * 0.32));
      ctx.fillStyle = "rgba(253, 224, 71, 0.75)";
      ctx.fillRect(gx, gy, 4 + (i % 3) * 2, 4 + (i % 3) * 2);
    }

    // Mirror-clean laser sweeper beam
    const beamGrad = ctx.createLinearGradient(beamX - 24, 0, beamX + 24, 0);
    beamGrad.addColorStop(0, "rgba(34, 211, 238, 0)");
    beamGrad.addColorStop(0.5, `rgba(224, 242, 254, ${0.75 + voiceBoost * 0.25})`);
    beamGrad.addColorStop(1, "rgba(34, 211, 238, 0)");
    ctx.fillStyle = beamGrad;
    ctx.fillRect(beamX - 24, height * 0.18, 48, floorY - height * 0.14);

    // Polished surface line
    ctx.strokeStyle = "rgba(224, 242, 254, 0.75)";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(width * 0.08, floorY);
    ctx.lineTo(width * 0.92, floorY);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "hepa-filter-wheels") {
    ctx.save();
    // Pleated rotating HEPA filtration ring in upper-center
    const filterY = cy - minDim * 0.08;
    const outerR = minDim * 0.19 + voiceBoost * 8;
    const innerR = minDim * 0.11;
    const pleats = 28;
    const rot = timeSec * 0.9;

    const halo = ctx.createRadialGradient(cx, filterY, innerR * 0.5, cx, filterY, outerR * 1.45);
    halo.addColorStop(0, "rgba(16, 185, 129, 0.32)");
    halo.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, filterY, outerR * 1.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#34D399";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i <= pleats; i++) {
      const a = rot + (i / pleats) * Math.PI * 2;
      const r = i % 2 === 0 ? outerR : outerR * 0.84;
      const px = cx + Math.cos(a) * r;
      const py = filterY + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(6, 78, 59, 0.45)";
    ctx.fill();
    ctx.stroke();

    // Inner clean-air core
    ctx.strokeStyle = "#A7F3D0";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, filterY, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // Rising purified air particles
    for (let p = 0; p < 16; p++) {
      const prog = (timeSec * 0.85 + p * 0.07) % 1;
      const px = cx + Math.sin(prog * 5 + p) * minDim * 0.14;
      const py = filterY - innerR * 0.4 - prog * minDim * 0.24;
      ctx.fillStyle = `rgba(167, 243, 208, ${(1 - prog) * 0.85})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.5 + (p % 2) * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Smooth precision glide wheels rolling along bottom track
    const trackY = height * 0.77;
    ctx.strokeStyle = "rgba(52, 211, 153, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.16, trackY);
    ctx.lineTo(width * 0.84, trackY);
    ctx.stroke();

    const glideOffset = Math.sin(timeSec * 1.8) * minDim * 0.12;
    [-minDim * 0.16, minDim * 0.16].forEach((offset) => {
      const wx = cx + offset + glideOffset;
      const wy = trackY - minDim * 0.055;
      const wr = minDim * 0.052;
      ctx.fillStyle = "#0F172A";
      ctx.strokeStyle = "#34D399";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(wx, wy, wr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Rotating spokes
      for (let s = 0; s < 5; s++) {
        const sa = timeSec * 4.5 + (s / 5) * Math.PI * 2;
        ctx.strokeStyle = "rgba(167, 243, 208, 0.7)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + Math.cos(sa) * wr * 0.78, wy + Math.sin(sa) * wr * 0.78);
        ctx.stroke();
      }
    });
    ctx.restore();
    return;
  }

  if (visualType === "warranty-badge-cta") {
    ctx.save();
    // Radiant golden spotlight aura
    const auraR = minDim * (0.44 + voiceBoost * 0.05);
    const aura = ctx.createRadialGradient(cx, cy, 8, cx, cy, auraR);
    aura.addColorStop(0, "rgba(251, 191, 36, 0.42)");
    aura.addColorStop(0.55, "rgba(245, 158, 11, 0.14)");
    aura.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
    ctx.fill();

    // Rotating luxury seal ring
    const ringR = minDim * (0.24 + voiceBoost * 0.015);
    ctx.strokeStyle = "rgba(253, 224, 71, 0.7)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(cx, cy, ringR * 1.18, timeSec * 0.4, timeSec * 0.4 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Shield emblem
    const sw = minDim * 0.26;
    const sh = minDim * 0.31;
    const shieldGrad = ctx.createLinearGradient(cx, cy - sh * 0.5, cx, cy + sh * 0.5);
    shieldGrad.addColorStop(0, "rgba(251, 191, 36, 0.32)");
    shieldGrad.addColorStop(1, "rgba(180, 83, 9, 0.45)");
    ctx.fillStyle = shieldGrad;
    ctx.strokeStyle = "#FDE047";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - sh * 0.52);
    ctx.lineTo(cx + sw * 0.5, cy - sh * 0.34);
    ctx.quadraticCurveTo(cx + sw * 0.48, cy + sh * 0.22, cx, cy + sh * 0.52);
    ctx.quadraticCurveTo(cx - sw * 0.48, cy + sh * 0.22, cx - sw * 0.5, cy - sh * 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crisp verified checkmark inside shield
    ctx.strokeStyle = "#FEF08A";
    ctx.lineWidth = minDim * 0.02;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - sw * 0.18, cy + sh * 0.02);
    ctx.lineTo(cx - sw * 0.03, cy + sh * 0.17);
    ctx.lineTo(cx + sw * 0.21, cy - sh * 0.13);
    ctx.stroke();

    // Orbiting warranty sparkle stars
    for (let s = 0; s < 8; s++) {
      const a = timeSec * 0.8 + (s / 8) * Math.PI * 2;
      const sx = cx + Math.cos(a) * ringR * 1.32;
      const sy = cy + Math.sin(a) * ringR * 1.32;
      ctx.fillStyle = s % 2 === 0 ? "#FDE047" : "#38BDF8";
      ctx.beginPath();
      ctx.arc(sx, sy, 3 + (s % 2) * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (visualType === "exoplanet-telescope") {
    drawStarfield(ctx, width, height, timeSec, 1.0);
    ctx.save();
    // Distant warm K-dwarf host star on left-upper horizon + transiting exoplanet
    const starX = width * 0.28;
    const starY = height * 0.38;
    const starR = minDim * 0.13;
    const starGlow = ctx.createRadialGradient(starX, starY, starR * 0.15, starX, starY, starR * 2.8);
    starGlow.addColorStop(0, "#FEF3C7");
    starGlow.addColorStop(0.35, "rgba(251, 146, 60, 0.7)");
    starGlow.addColorStop(1, "rgba(251, 146, 60, 0)");
    ctx.fillStyle = starGlow;
    ctx.beginPath();
    ctx.arc(starX, starY, starR * 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Transiting exoplanet silhouette crossing star disc
    const transitOffset = Math.sin(timeSec * 0.55) * starR * 1.15;
    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.arc(starX + transitOffset, starY + starR * 0.12, starR * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Hexagonal golden JWST-style primary telescope mirror on right
    const mirX = width * 0.68;
    const mirY = cy + minDim * 0.02;
    const hexR = minDim * 0.052;
    const hexOffsets: Array<[number, number]> = [
      [0, 0],
      [0, -hexR * 1.78],
      [0, hexR * 1.78],
      [-hexR * 1.54, -hexR * 0.89],
      [-hexR * 1.54, hexR * 0.89],
      [hexR * 1.54, -hexR * 0.89],
      [hexR * 1.54, hexR * 0.89],
    ];

    // Faint incoming starlight beam to mirror
    const rayGrad = ctx.createLinearGradient(starX, starY, mirX, mirY);
    rayGrad.addColorStop(0, "rgba(251, 191, 36, 0.22)");
    rayGrad.addColorStop(1, "rgba(56, 189, 248, 0.04)");
    ctx.fillStyle = rayGrad;
    ctx.beginPath();
    ctx.moveTo(starX, starY);
    ctx.lineTo(mirX - hexR * 1.8, mirY - hexR * 2.1);
    ctx.lineTo(mirX - hexR * 1.8, mirY + hexR * 2.1);
    ctx.closePath();
    ctx.fill();

    hexOffsets.forEach(([ox, oy], idx) => {
      if (idx === 0) return; // Center sensor aperture
      const hx = mirX + ox;
      const hy = mirY + oy;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const px = hx + Math.cos(a) * hexR * 0.92;
        const py = hy + Math.sin(a) * hexR * 0.92;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const shimmer = 0.72 + Math.sin(timeSec * 1.6 + idx) * 0.15 + voiceBoost * 0.12;
      ctx.fillStyle = `rgba(245, 158, 11, ${shimmer * 0.72})`;
      ctx.fill();
      ctx.strokeStyle = "#FDE68A";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });

    // Transit spectroscopy light curve waveform at bottom
    const curveBaseY = height * 0.8;
    ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let x = width * 0.12; x <= width * 0.88; x += 8) {
      const norm = (x - width * 0.12) / (width * 0.76);
      const dip = Math.exp(-Math.pow((norm - 0.5) * 6, 2)) * minDim * (0.08 + voiceBoost * 0.03);
      const noise = Math.sin(x * 0.08 + timeSec * 4) * 2.5;
      const y = curveBaseY + dip + noise;
      if (x === width * 0.12) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "magnetic-shield") {
    drawStarfield(ctx, width, height, timeSec, 0.85);
    ctx.save();
    const planetX = cx + minDim * 0.08;
    const planetY = cy;
    const pR = minDim * 0.15;

    // Protective luminous cyan magnetosphere arcs & dipole field lines
    for (let ring = 1; ring <= 4; ring++) {
      const rx = pR * (1.35 + ring * 0.42) + voiceBoost * 8;
      const ry = pR * (1.2 + ring * 0.36);
      ctx.strokeStyle = `rgba(34, 211, 238, ${0.58 - ring * 0.1})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(planetX, planetY, rx, ry, 0, -Math.PI * 0.78, Math.PI * 0.78);
      ctx.stroke();
    }

    // Incoming violent cosmic/solar flare rays from left, deflected around bow shock!
    const bowX = planetX - pR * 2.05;
    for (let i = 0; i < 16; i++) {
      const offsetY = ((i - 7.5) / 8) * minDim * 0.34;
      const prog = (timeSec * 0.9 + i * 0.11) % 1;
      const startX = width * 0.05;
      const hitX = bowX + Math.abs(offsetY) * 0.38;
      const curX = startX + prog * (hitX - startX + minDim * 0.25);
      const deflectDir = offsetY >= 0 ? 1 : -1;
      const pastBow = Math.max(0, curX - hitX);
      const curY = planetY + offsetY + deflectDir * Math.pow(pastBow / (minDim * 0.18), 1.4) * minDim * 0.14;

      ctx.strokeStyle = i % 2 === 0 ? "rgba(251, 146, 60, 0.85)" : "rgba(244, 63, 94, 0.75)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(curX - 22, curY - deflectDir * (pastBow > 0 ? 6 : 0));
      ctx.lineTo(curX, curY);
      ctx.stroke();
    }

    // Glowing protected exoplanet core
    const pGrad = ctx.createRadialGradient(planetX - pR * 0.3, planetY - pR * 0.3, pR * 0.1, planetX, planetY, pR);
    pGrad.addColorStop(0, "#7DD3FC");
    pGrad.addColorStop(0.55, "#0284C7");
    pGrad.addColorStop(1, "#064E3B");
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.arc(planetX, planetY, pR, 0, Math.PI * 2);
    ctx.fill();

    // Warm atmospheric halo
    ctx.strokeStyle = "rgba(125, 211, 252, 0.85)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(planetX, planetY, pR + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "archipelago-seas") {
    drawStarfield(ctx, width, height, timeSec, 0.55);
    ctx.save();
    // Orbital horizon of a turquoise shallow-sea superhabitable world with lush islands
    const worldR = minDim * 0.62;
    const worldY = height * 0.94 + worldR * 0.38;

    const atmoGlow = ctx.createRadialGradient(cx, worldY, worldR * 0.85, cx, worldY, worldR * 1.18);
    atmoGlow.addColorStop(0, "rgba(45, 212, 191, 0.45)");
    atmoGlow.addColorStop(0.6, "rgba(14, 165, 233, 0.2)");
    atmoGlow.addColorStop(1, "rgba(14, 165, 233, 0)");
    ctx.fillStyle = atmoGlow;
    ctx.beginPath();
    ctx.arc(cx, worldY, worldR * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // Shallow turquoise ocean sphere
    const seaGrad = ctx.createRadialGradient(cx - worldR * 0.22, worldY - worldR * 0.65, 20, cx, worldY, worldR);
    seaGrad.addColorStop(0, "#5EEAD4");
    seaGrad.addColorStop(0.45, "#0D9488");
    seaGrad.addColorStop(1, "#0F172A");
    ctx.fillStyle = seaGrad;
    ctx.beginPath();
    ctx.arc(cx, worldY, worldR, 0, Math.PI * 2);
    ctx.fill();

    // Clip to planet curve and draw vibrant island archipelagos + cloud wisps
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, worldY, worldR, 0, Math.PI * 2);
    ctx.clip();

    const drift = Math.sin(timeSec * 0.35) * minDim * 0.05;
    const islands = [
      { x: -0.26, y: -0.78, rx: 0.11, ry: 0.045, rot: -0.2 },
      { x: -0.05, y: -0.84, rx: 0.08, ry: 0.035, rot: 0.15 },
      { x: 0.14, y: -0.76, rx: 0.13, ry: 0.05, rot: 0.25 },
      { x: 0.31, y: -0.69, rx: 0.07, ry: 0.03, rot: -0.1 },
      { x: -0.15, y: -0.68, rx: 0.06, ry: 0.025, rot: 0.3 },
    ];
    islands.forEach((isl) => {
      const ix = cx + isl.x * minDim + drift;
      const iy = worldY + isl.y * worldR;
      // Golden sandy shallow reef rim
      ctx.fillStyle = "rgba(253, 224, 71, 0.35)";
      ctx.beginPath();
      ctx.ellipse(ix, iy, isl.rx * minDim * 1.25, isl.ry * minDim * 1.3, isl.rot, 0, Math.PI * 2);
      ctx.fill();
      // Lush emerald landmass
      ctx.fillStyle = "#10B981";
      ctx.beginPath();
      ctx.ellipse(ix, iy, isl.rx * minDim, isl.ry * minDim, isl.rot, 0, Math.PI * 2);
      ctx.fill();
    });

    // Soft sunlit atmospheric cloud ribbons
    for (let c = 0; c < 4; c++) {
      const cxCloud = cx + ((c - 1.5) * minDim * 0.22) - drift * 1.4;
      const cyCloud = worldY - worldR * (0.72 + (c % 2) * 0.12);
      ctx.fillStyle = "rgba(248, 250, 252, 0.28)";
      ctx.beginPath();
      ctx.ellipse(cxCloud, cyCloud, minDim * 0.16, minDim * 0.026, -0.08, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Crisp atmospheric limb highlight
    ctx.strokeStyle = `rgba(94, 234, 212, ${0.7 + voiceBoost * 0.25})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, worldY, worldR, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "aircraft-carrier-deck") {
    ctx.save();
    // Stormy Pacific dawn sky glow + rolling swells
    const horizonY = height * 0.62;
    const dawnGlow = ctx.createRadialGradient(width * 0.35, horizonY, 12, width * 0.35, horizonY, minDim * 0.55);
    dawnGlow.addColorStop(0, "rgba(251, 146, 60, 0.38)");
    dawnGlow.addColorStop(0.5, "rgba(56, 189, 248, 0.14)");
    dawnGlow.addColorStop(1, "rgba(2, 6, 23, 0)");
    ctx.fillStyle = dawnGlow;
    ctx.fillRect(0, 0, width, height);

    // Rolling Pacific waves below horizon
    for (let w = 0; w < 5; w++) {
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.28 - w * 0.04})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= width; x += 18) {
        const y = horizonY + w * minDim * 0.045 + Math.sin(x * 0.014 + timeSec * 2.2 + w) * 6;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // USS Hornet flight deck perspective & island superstructure
    const pitch = Math.sin(timeSec * 1.1) * 4;
    ctx.fillStyle = "#1E293B";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.06, horizonY + minDim * 0.09 + pitch);
    ctx.lineTo(width * 0.94, horizonY + minDim * 0.04 - pitch);
    ctx.lineTo(width * 0.88, horizonY + minDim * 0.17 - pitch);
    ctx.lineTo(width * 0.12, horizonY + minDim * 0.2 + pitch);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Island control tower on starboard right
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(width * 0.72, horizonY - minDim * 0.11 - pitch, minDim * 0.11, minDim * 0.15);
    ctx.strokeRect(width * 0.72, horizonY - minDim * 0.11 - pitch, minDim * 0.11, minDim * 0.15);
    // Radar mast
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(width * 0.76, horizonY - minDim * 0.11 - pitch);
    ctx.lineTo(width * 0.76, horizonY - minDim * 0.21 - pitch);
    ctx.stroke();

    // Dashed launch runway centerline
    ctx.strokeStyle = "rgba(253, 224, 71, 0.65)";
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(width * 0.12, horizonY + minDim * 0.13 + pitch);
    ctx.lineTo(width * 0.84, horizonY + minDim * 0.09 - pitch);
    ctx.stroke();
    ctx.setLineDash([]);

    // Twin-engined B-25B Mitchell bombers launching forward off the bow
    const launchX = width * (0.28 + ((timeSec * 0.18) % 0.42));
    const launchY = horizonY - minDim * 0.03 - ((timeSec * 0.18) % 0.42) * minDim * 0.22;
    [-0.14, 0, 0.14].forEach((offset, idx) => {
      const bx = idx === 0 ? launchX : width * (0.52 + offset * 0.9);
      const by = idx === 0 ? launchY : horizonY + minDim * 0.06;
      const scale = idx === 0 ? 1.1 : 0.72;
      ctx.fillStyle = "#475569";
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.6;
      // Fuselage & wings
      ctx.beginPath();
      ctx.ellipse(bx, by, minDim * 0.055 * scale, minDim * 0.014 * scale, -0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bx - minDim * 0.08 * scale, by + minDim * 0.015 * scale);
      ctx.lineTo(bx + minDim * 0.08 * scale, by - minDim * 0.01 * scale);
      ctx.lineWidth = 3 * scale;
      ctx.stroke();
      // Spinning twin propeller blur discs
      const propAlpha = 0.45 + voiceBoost * 0.45;
      ctx.strokeStyle = `rgba(224, 242, 254, ${propAlpha})`;
      ctx.lineWidth = 1.8;
      [-minDim * 0.035 * scale, minDim * 0.035 * scale].forEach((px) => {
        ctx.beginPath();
        ctx.arc(bx + px, by, minDim * 0.018 * scale, 0, Math.PI * 2);
        ctx.stroke();
      });
    });
    ctx.restore();
    return;
  }

  if (visualType === "bomber-night-flight") {
    drawStarfield(ctx, width, height, timeSec, 0.9);
    ctx.save();
    // Moonlit cloud deck + sweeping searchlights below
    const cloudY = height * 0.72;
    const beamSweep = Math.sin(timeSec * 1.1) * width * 0.16;
    [width * 0.28 + beamSweep, width * 0.68 - beamSweep * 0.8].forEach((bx) => {
      const beam = ctx.createLinearGradient(bx, height, bx + minDim * 0.08, height * 0.16);
      beam.addColorStop(0, `rgba(253, 224, 71, ${0.32 + voiceBoost * 0.2})`);
      beam.addColorStop(1, "rgba(253, 224, 71, 0)");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(bx - 12, height);
      ctx.lineTo(bx + minDim * 0.22, height * 0.12);
      ctx.lineTo(bx - minDim * 0.04, height * 0.12);
      ctx.closePath();
      ctx.fill();
    });

    // Dark silhouetted mountain peaks at bottom
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(0, cloudY + minDim * 0.08);
    ctx.lineTo(width * 0.22, cloudY - minDim * 0.02);
    ctx.lineTo(width * 0.48, cloudY + minDim * 0.06);
    ctx.lineTo(width * 0.74, cloudY - minDim * 0.04);
    ctx.lineTo(width, cloudY + minDim * 0.05);
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();

    // B-25 twin-tail bomber flying westward across night sky
    const planeX = cx + Math.sin(timeSec * 0.8) * minDim * 0.05;
    const planeY = cy - minDim * 0.07 + Math.cos(timeSec * 1.3) * 6;
    ctx.strokeStyle = "#F59E0B";
    ctx.fillStyle = "#1E293B";
    ctx.lineWidth = 2.4;
    // Broad wings
    ctx.beginPath();
    ctx.moveTo(planeX - minDim * 0.22, planeY + minDim * 0.02);
    ctx.lineTo(planeX, planeY - minDim * 0.03);
    ctx.lineTo(planeX + minDim * 0.22, planeY + minDim * 0.02);
    ctx.lineTo(planeX, planeY + minDim * 0.035);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Fuselage + twin vertical tail fins
    ctx.beginPath();
    ctx.ellipse(planeX, planeY + minDim * 0.01, minDim * 0.022, minDim * 0.085, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Critical low-fuel gauge arc on right HUD
    const gX = width * 0.84;
    const gY = height * 0.3;
    const gR = minDim * 0.085;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(gX, gY, gR, Math.PI * 0.8, Math.PI * 2.2);
    ctx.stroke();
    // Red warning zone + trembling needle near E
    ctx.strokeStyle = "#EF4444";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(gX, gY, gR, Math.PI * 0.8, Math.PI * 1.15);
    ctx.stroke();
    const needleAngle = Math.PI * 0.92 + Math.sin(timeSec * 9) * 0.04;
    ctx.strokeStyle = "#FCA5A5";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(gX, gY);
    ctx.lineTo(gX + Math.cos(needleAngle) * gR * 0.85, gY + Math.sin(needleAngle) * gR * 0.85);
    ctx.stroke();

    // Descending parachute silhouette
    const pDrop = (timeSec * 22) % (minDim * 0.26);
    const chuteX = width * 0.2;
    const chuteY = height * 0.24 + pDrop;
    ctx.strokeStyle = "rgba(226, 232, 240, 0.72)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(chuteX, chuteY, minDim * 0.045, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(chuteX - minDim * 0.045, chuteY);
    ctx.lineTo(chuteX, chuteY + minDim * 0.06);
    ctx.lineTo(chuteX + minDim * 0.045, chuteY);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "naval-patrol-sea") {
    ctx.save();
    // Tense maritime radar & picket boat sighting waves
    const seaY = height * 0.65;
    for (let ring = 1; ring <= 4; ring++) {
      const r = ((timeSec * 70 + ring * 48) % (minDim * 0.45)) + minDim * 0.06;
      const alpha = Math.max(0, 0.7 - r / (minDim * 0.52));
      ctx.strokeStyle = `rgba(239, 68, 68, ${alpha})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(width * 0.3, seaY - minDim * 0.05, r, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
    }

    // Dark Pacific ocean surface waves
    for (let row = 0; row < 6; row++) {
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.34 - row * 0.045})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= width; x += 16) {
        const y = seaY + row * minDim * 0.04 + Math.sin(x * 0.02 + timeSec * 2.5 + row) * 5;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Small picket boat silhouette on left-center radioing sighting
    const boatX = width * 0.3;
    ctx.fillStyle = "#0F172A";
    ctx.strokeStyle = "#EF4444";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(boatX - minDim * 0.09, seaY);
    ctx.lineTo(boatX + minDim * 0.09, seaY);
    ctx.lineTo(boatX + minDim * 0.06, seaY + minDim * 0.032);
    ctx.lineTo(boatX - minDim * 0.065, seaY + minDim * 0.032);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Radio mast
    ctx.beginPath();
    ctx.moveTo(boatX, seaY);
    ctx.lineTo(boatX, seaY - minDim * 0.09);
    ctx.stroke();

    // Distant Task Force 16 silhouettes on right horizon
    [0.68, 0.78, 0.86].forEach((rx, idx) => {
      const sx = width * rx;
      const w = idx === 1 ? minDim * 0.14 : minDim * 0.08;
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(sx - w * 0.5, seaY - minDim * 0.015, w, minDim * 0.018);
      ctx.fillRect(sx - w * 0.15, seaY - minDim * 0.045, w * 0.3, minDim * 0.03);
    });
    ctx.restore();
    return;
  }

  if (visualType === "ghost-galleon-sea") {
    drawStarfield(ctx, width, height, timeSec, 0.45);
    ctx.save();
    const horizonY = height * 0.64;

    // Pale misty Atlantic horizon glow
    const mist = ctx.createRadialGradient(cx, horizonY - minDim * 0.08, 12, cx, horizonY, minDim * 0.65);
    mist.addColorStop(0, "rgba(186, 230, 253, 0.25)");
    mist.addColorStop(0.55, "rgba(14, 165, 233, 0.10)");
    mist.addColorStop(1, "rgba(2, 6, 23, 0)");
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, width, height);

    // Gentle rocking tall-ship brigantine silhouette
    const rock = Math.sin(timeSec * 0.9) * 0.035;
    const bobY = Math.sin(timeSec * 1.1) * 5;
    const shipX = cx;
    const shipY = horizonY - minDim * 0.02 + bobY;

    ctx.save();
    ctx.translate(shipX, shipY);
    ctx.rotate(rock);

    // Hull silhouette
    const hullW = minDim * 0.44;
    const hullH = minDim * 0.085;
    ctx.fillStyle = "#090F1D";
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-hullW * 0.52, -hullH * 0.4);
    ctx.lineTo(hullW * 0.48, -hullH * 0.35);
    ctx.lineTo(hullW * 0.64, -hullH * 0.65); // Bowsprit tip
    ctx.lineTo(hullW * 0.42, hullH * 0.45);
    ctx.lineTo(-hullW * 0.42, hullH * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Two tall masts & half-set ghostly sails
    [-hullW * 0.16, hullW * 0.16].forEach((mx, idx) => {
      const mastH = minDim * (idx === 0 ? 0.36 : 0.33);
      ctx.strokeStyle = "#94A3B8";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(mx, -hullH * 0.35);
      ctx.lineTo(mx, -mastH);
      ctx.stroke();

      // Partial billowing sails
      [0.42, 0.72].forEach((frac, sIdx) => {
        const sy = -mastH * frac;
        const sw = minDim * (sIdx === 0 ? 0.13 : 0.1);
        const sh = minDim * 0.085;
        ctx.fillStyle = `rgba(226, 232, 240, ${0.22 + voiceBoost * 0.08})`;
        ctx.strokeStyle = "rgba(186, 230, 253, 0.5)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(mx - sw * 0.45, sy);
        ctx.quadraticCurveTo(mx + sw * 0.15, sy + sh * 0.45, mx - sw * 0.35, sy + sh);
        ctx.lineTo(mx + sw * 0.55, sy + sh * 0.9);
        ctx.quadraticCurveTo(mx + sw * 0.72, sy + sh * 0.42, mx + sw * 0.45, sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
    });
    ctx.restore();

    // Dark Atlantic rolling swells in front of ship keel
    for (let row = 0; row < 6; row++) {
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.42 - row * 0.055})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let x = 0; x <= width; x += 16) {
        const y =
          horizonY +
          row * minDim * 0.045 +
          Math.sin(x * 0.018 + timeSec * (2.1 + row * 0.25) + row) * (5 + voiceBoost * 3);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (visualType === "ship-cargo-pump") {
    ctx.save();
    // Timber hull cross-section hold with stacked industrial barrels & dismantled bilge pump
    const holdW = minDim * 0.64;
    const holdH = minDim * 0.46;
    const hx = cx - holdW / 2;
    const hy = cy - holdH / 2;

    // Subtle open hatch light shaft from upper deck
    const hatchGrad = ctx.createLinearGradient(cx, hy - minDim * 0.1, cx, hy + holdH);
    hatchGrad.addColorStop(0, "rgba(251, 191, 36, 0.28)");
    hatchGrad.addColorStop(1, "rgba(251, 191, 36, 0)");
    ctx.fillStyle = hatchGrad;
    ctx.beginPath();
    ctx.moveTo(cx - holdW * 0.16, hy);
    ctx.lineTo(cx + holdW * 0.16, hy);
    ctx.lineTo(cx + holdW * 0.34, hy + holdH);
    ctx.lineTo(cx - holdW * 0.34, hy + holdH);
    ctx.closePath();
    ctx.fill();

    // Hold frame & lifted deck hatch panels
    ctx.strokeStyle = "rgba(217, 119, 6, 0.65)";
    ctx.lineWidth = 3;
    ctx.strokeRect(hx, hy, holdW, holdH);
    ctx.fillStyle = "#451A03";
    ctx.fillRect(cx - holdW * 0.3, hy - minDim * 0.035, holdW * 0.16, minDim * 0.025);
    ctx.fillRect(cx + holdW * 0.14, hy - minDim * 0.035, holdW * 0.16, minDim * 0.025);

    // Stacked intact industrial alcohol barrels inside hold
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 5; col++) {
        const bx = hx + holdW * (0.14 + col * 0.14);
        const by = hy + holdH * (0.48 + row * 0.19);
        const bw = holdW * 0.1;
        const bh = holdH * 0.15;
        ctx.fillStyle = "rgba(180, 83, 9, 0.45)";
        ctx.strokeStyle = "#F59E0B";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(bx - bw / 2, by - bh / 2, bw, bh, 4);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Dismantled bilge pump column + sounding rod on right side of hold
    const pumpX = hx + holdW * 0.86;
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pumpX, hy - minDim * 0.05);
    ctx.lineTo(pumpX, hy + holdH * 0.88);
    ctx.stroke();
    ctx.strokeStyle = "#FDE047";
    ctx.lineWidth = 2;
    ctx.strokeRect(pumpX - minDim * 0.03, hy + holdH * 0.3, minDim * 0.06, minDim * 0.12);

    // Bilge water ripple level at bottom of hold
    const waterY = hy + holdH * 0.86;
    ctx.fillStyle = "rgba(14, 165, 233, 0.25)";
    ctx.fillRect(hx + 2, waterY, holdW - 4, hy + holdH - waterY - 2);
    ctx.strokeStyle = `rgba(56, 189, 248, ${0.75 + voiceBoost * 0.25})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = hx + 4; x <= hx + holdW - 4; x += 10) {
      const wy = waterY + Math.sin(x * 0.04 + timeSec * 3.5) * 3;
      if (x === hx + 4) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (visualType === "compass-logbook") {
    ctx.save();
    // Parchment nautical grid & Atlantic route line (New York -> Azores -> Genoa)
    const chartW = minDim * 0.72;
    const chartH = minDim * 0.48;
    const cx0 = cx - chartW / 2;
    const cy0 = cy - chartH / 2;

    ctx.strokeStyle = "rgba(234, 179, 8, 0.16)";
    ctx.lineWidth = 1;
    for (let gx = cx0; gx <= cx0 + chartW; gx += chartW / 6) {
      ctx.beginPath();
      ctx.moveTo(gx, cy0);
      ctx.lineTo(gx, cy0 + chartH);
      ctx.stroke();
    }
    for (let gy = cy0; gy <= cy0 + chartH; gy += chartH / 4) {
      ctx.beginPath();
      ctx.moveTo(cx0, gy);
      ctx.lineTo(cx0 + chartW, gy);
      ctx.stroke();
    }

    // Brass compass rose on left-center
    const compX = cx - chartW * 0.2;
    const compY = cy;
    const compR = minDim * 0.15 + voiceBoost * 5;
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(compX, compY, compR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.45)";
    ctx.beginPath();
    ctx.arc(compX, compY, compR * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating compass needle
    const needleAngle = -0.45 + Math.sin(timeSec * 0.8) * 0.18;
    ctx.save();
    ctx.translate(compX, compY);
    ctx.rotate(needleAngle);
    ctx.fillStyle = "#EF4444";
    ctx.beginPath();
    ctx.moveTo(0, -compR * 0.72);
    ctx.lineTo(compR * 0.1, 0);
    ctx.lineTo(-compR * 0.1, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#E2E8F0";
    ctx.beginPath();
    ctx.moveTo(0, compR * 0.72);
    ctx.lineTo(compR * 0.1, 0);
    ctx.lineTo(-compR * 0.1, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Open Captain's log slate & dashed missing-lifeboat outline on right
    const bookX = cx + chartW * 0.08;
    const bookY = cy - minDim * 0.13;
    const bookW = minDim * 0.26;
    const bookH = minDim * 0.26;
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.strokeStyle = "#EAB308";
    ctx.lineWidth = 2.2;
    ctx.fillRect(bookX, bookY, bookW, bookH);
    ctx.strokeRect(bookX, bookY, bookW, bookH);
    // Center spine
    ctx.beginPath();
    ctx.moveTo(bookX + bookW * 0.5, bookY);
    ctx.lineTo(bookX + bookW * 0.5, bookY + bookH);
    ctx.stroke();
    // Written lines on left page, blank gap on right page
    ctx.strokeStyle = "rgba(253, 224, 71, 0.65)";
    ctx.lineWidth = 1.6;
    for (let l = 0; l < 5; l++) {
      const ly = bookY + bookH * (0.2 + l * 0.13);
      ctx.beginPath();
      ctx.moveTo(bookX + bookW * 0.08, ly);
      ctx.lineTo(bookX + bookW * 0.42, ly);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // abstract-pulse enriched kinetic energy waves
  drawStarfield(ctx, width, height, timeSec, 0.7);
  ctx.save();
  for (let ring = 0; ring < 5; ring++) {
    const r = minDim * (0.09 + ring * 0.075) + Math.sin(timeSec * 1.8 + ring) * 10 + voiceBoost * 14;
    ctx.strokeStyle = ring % 2 === 0 ? palette.accent : palette.glow;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let x = width * 0.12; x <= width * 0.88; x += 14) {
    const wy =
      cy +
      Math.sin(x * 0.016 + timeSec * 3.2) * (minDim * (0.06 + voiceBoost * 0.04)) * Math.sin((x / width) * Math.PI);
    if (x === width * 0.12) ctx.moveTo(x, wy);
    else ctx.lineTo(x, wy);
  }
  ctx.stroke();
  ctx.restore();
}

function applyCameraTransform(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cameraMotion: CameraMotion,
  shotProgress: number,
  timeSec: number,
) {
  const eased = easeInOut(shotProgress);
  const cx = width / 2;
  const cy = height / 2;

  let scale = 1.0;
  let tx = 0;
  let ty = 0;

  switch (cameraMotion) {
    case "zoom-in":
      scale = 1.0 + eased * 0.14;
      break;
    case "zoom-out":
      scale = 1.14 - eased * 0.14;
      break;
    case "pan-left":
      scale = 1.08;
      tx = (0.5 - eased) * width * 0.06;
      break;
    case "pan-right":
      scale = 1.08;
      tx = (eased - 0.5) * width * 0.06;
      break;
    case "drift-up":
      scale = 1.08;
      ty = (0.5 - eased) * height * 0.06;
      break;
    case "shake-impact":
      scale = 1.07 + Math.sin(shotProgress * Math.PI) * 0.04;
      tx = Math.sin(timeSec * 28) * 6;
      ty = Math.cos(timeSec * 33) * 5;
      break;
  }

  ctx.translate(cx + tx, cy + ty);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);
}

function getAudioLevelAtTime(
  sceneSeg: VideoSceneSegment | undefined,
  timeSec: number,
): number {
  if (!sceneSeg || timeSec > sceneSeg.audioEndSec || sceneSeg.envelope.length === 0) {
    return 0.08;
  }
  const span = Math.max(0.1, sceneSeg.audioEndSec - sceneSeg.startSec);
  const norm = Math.max(0, Math.min(0.999, (timeSec - sceneSeg.startSec) / span));
  const exactIdx = norm * (sceneSeg.envelope.length - 1);
  const idx0 = Math.floor(exactIdx);
  const idx1 = Math.min(sceneSeg.envelope.length - 1, idx0 + 1);
  const frac = exactIdx - idx0;
  return sceneSeg.envelope[idx0] * (1 - frac) + sceneSeg.envelope[idx1] * frac;
}

function renderSingleShotLayer(
  ctx: CanvasRenderingContext2D,
  options: {
    shotSeg: VideoShotSegment;
    width: number;
    height: number;
    timeSec: number;
    audioLevel: number;
    loadedImages?: Record<string, HTMLImageElement>;
  },
) {
  const { shotSeg, width, height, timeSec, audioLevel, loadedImages } = options;
  const { shot, scene } = shotSeg;
  const palette = GRADE_PALETTES[shot.colorGrade] ?? GRADE_PALETTES["cinematic-teal"];

  const shotSpan = Math.max(0.1, shotSeg.endSec - shotSeg.startSec);
  const shotProgress = Math.min(
    1,
    Math.max(0, (timeSec - shotSeg.startSec) / shotSpan),
  );

  // 1. Background graded sky/backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, palette.bgTop);
  bg.addColorStop(0.55, palette.bgMid);
  bg.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // 2. Apply Camera Motion Transform for the shot layer
  ctx.save();
  applyCameraTransform(ctx, width, height, shot.cameraMotion, shotProgress, timeSec);

  const customImg = loadedImages?.[shot.id] ?? loadedImages?.[scene.id];
  if (customImg && customImg.complete && customImg.naturalWidth > 0) {
    const imgRatio = customImg.naturalWidth / customImg.naturalHeight;
    const canvasRatio = width / height;
    let drawW = width;
    let drawH = height;
    if (imgRatio > canvasRatio) {
      drawW = drawH * imgRatio;
    } else {
      drawH = drawW / imgRatio;
    }
    const dx = (width - drawW) / 2;
    const dy = (height - drawH) / 2;
    ctx.globalAlpha = 0.88;
    ctx.drawImage(customImg, dx, dy, drawW, drawH);
    ctx.globalAlpha = 1;

    ctx.fillStyle = palette.tint;
    ctx.fillRect(0, 0, width, height);
  } else {
    const glowGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.44,
      20,
      width * 0.5,
      height * 0.44,
      Math.max(width, height) * (0.54 + audioLevel * 0.08),
    );
    glowGrad.addColorStop(0, palette.glow);
    glowGrad.addColorStop(0.65, palette.tint);
    glowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, 0, width, height);

    drawVisualWorld(
      ctx,
      shot.visualType,
      width,
      height,
      timeSec,
      shotProgress,
      palette,
      audioLevel,
    );
  }

  ctx.restore();
}

export function drawDocumentaryFrame(
  ctx: CanvasRenderingContext2D,
  options: {
    width: number;
    height: number;
    timeSec: number;
    timeline: VideoTimeline;
    storyTitle: string;
    config: VideoEditConfig;
    loadedImages?: Record<string, HTMLImageElement>;
  },
) {
  const { width, height, timeSec, timeline, storyTitle, config, loadedImages } = options;

  const activeShotIndex = timeline.allShots.findIndex(
    (s) => timeSec >= s.startSec && timeSec <= s.endSec,
  );
  const resolvedIdx =
    activeShotIndex >= 0 ? activeShotIndex : timeline.allShots.length - 1;
  const activeShotSeg = timeline.allShots[resolvedIdx];

  if (!activeShotSeg) {
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const prevShotSeg = resolvedIdx > 0 ? timeline.allShots[resolvedIdx - 1] : null;
  const activeSceneSeg =
    timeline.segments[activeShotSeg.sceneIndex] ?? timeline.segments[0];
  const prevSceneSeg = prevShotSeg
    ? timeline.segments[prevShotSeg.sceneIndex] ?? activeSceneSeg
    : activeSceneSeg;
  const audioLevel = getAudioLevelAtTime(activeSceneSeg, timeSec);
  const prevAudioLevel = getAudioLevelAtTime(prevSceneSeg, timeSec);
  const palette =
    GRADE_PALETTES[activeShotSeg.shot.colorGrade] ?? GRADE_PALETTES["cinematic-teal"];

  const timeSinceCut = Math.max(0, timeSec - activeShotSeg.startSec);
  const transDur = 0.46;
  const inTransition = timeSinceCut < transDur && (prevShotSeg !== null || resolvedIdx === 0);
  const tNorm = Math.min(1, timeSinceCut / transDur);
  const transitionType: ShotTransition = activeShotSeg.shot.transitionIn;

  // 1. Shot Layer + Shot Transition Compositing
  ctx.save();
  if (inTransition && prevShotSeg && transitionType === "crossfade") {
    renderSingleShotLayer(ctx, {
      shotSeg: prevShotSeg,
      width,
      height,
      timeSec,
      audioLevel: prevAudioLevel,
      loadedImages,
    });
    ctx.globalAlpha = easeInOut(tNorm);
    renderSingleShotLayer(ctx, {
      shotSeg: activeShotSeg,
      width,
      height,
      timeSec,
      audioLevel,
      loadedImages,
    });
  } else if (inTransition && prevShotSeg && transitionType === "whip-pan") {
    const slide = easeInOut(tNorm);
    ctx.save();
    ctx.translate(slide * width, 0);
    renderSingleShotLayer(ctx, {
      shotSeg: prevShotSeg,
      width,
      height,
      timeSec,
      audioLevel: prevAudioLevel,
      loadedImages,
    });
    ctx.restore();

    ctx.save();
    ctx.translate((slide - 1) * width, 0);
    renderSingleShotLayer(ctx, {
      shotSeg: activeShotSeg,
      width,
      height,
      timeSec,
      audioLevel,
      loadedImages,
    });
    ctx.restore();
  } else if (inTransition && prevShotSeg && transitionType === "wipe-rtl") {
    renderSingleShotLayer(ctx, {
      shotSeg: prevShotSeg,
      width,
      height,
      timeSec,
      audioLevel: prevAudioLevel,
      loadedImages,
    });
    const revealW = easeInOut(tNorm) * width;
    ctx.save();
    ctx.beginPath();
    ctx.rect(width - revealW, 0, revealW, height);
    ctx.clip();
    renderSingleShotLayer(ctx, {
      shotSeg: activeShotSeg,
      width,
      height,
      timeSec,
      audioLevel,
      loadedImages,
    });
    ctx.restore();
    // Crisp glowing documentary wipe line
    ctx.fillStyle = palette.accent;
    ctx.fillRect(width - revealW - 2, 0, 3, height);
  } else if (inTransition && transitionType === "dip-black") {
    if (prevShotSeg && tNorm < 0.5) {
      renderSingleShotLayer(ctx, {
        shotSeg: prevShotSeg,
        width,
        height,
        timeSec,
        audioLevel: prevAudioLevel,
        loadedImages,
      });
      ctx.fillStyle = `rgba(2, 6, 23, ${tNorm * 2})`;
      ctx.fillRect(0, 0, width, height);
    } else {
      renderSingleShotLayer(ctx, {
        shotSeg: activeShotSeg,
        width,
        height,
        timeSec,
        audioLevel,
        loadedImages,
      });
      const darkAlpha = prevShotSeg ? Math.max(0, 1 - (tNorm - 0.5) * 2) : Math.max(0, 1 - tNorm);
      ctx.fillStyle = `rgba(2, 6, 23, ${darkAlpha})`;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    renderSingleShotLayer(ctx, {
      shotSeg: activeShotSeg,
      width,
      height,
      timeSec,
      audioLevel,
      loadedImages,
    });
    if (inTransition && transitionType === "zoom-flash") {
      const flashAlpha = (1 - tNorm) * 0.52;
      ctx.fillStyle = `rgba(248, 250, 252, ${flashAlpha})`;
      ctx.fillRect(0, 0, width, height);
    }
  }
  ctx.restore();

  // 2. Cinematic Vignette & Contrast Gradient Scrim
  const vig = Math.max(0, Math.min(1, config.vignetteStrength));
  if (vig > 0.02) {
    const rad = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.25,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72,
    );
    rad.addColorStop(0, "rgba(0,0,0,0)");
    rad.addColorStop(1, `rgba(2, 6, 23, ${0.72 * vig})`);
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);
  }

  // Bottom readability scrim for subtitles
  const bottomScrim = ctx.createLinearGradient(0, height * 0.58, 0, height);
  bottomScrim.addColorStop(0, "rgba(2, 6, 23, 0)");
  bottomScrim.addColorStop(1, "rgba(2, 6, 23, 0.85)");
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, height * 0.58, width, height * 0.42);

  // Subtle deterministic film grain overlay
  if (config.filmGrain) {
    ctx.save();
    ctx.fillStyle = "rgba(255, 255, 255, 0.025)";
    const frameSeed = Math.floor(timeSec * 24);
    for (let g = 0; g < 110; g++) {
      const gx = (((g * 7919 + frameSeed * 104729) % 997) / 997) * width;
      const gy = (((g * 6271 + frameSeed * 32452) % 991) / 991) * height;
      ctx.fillRect(gx, gy, 2, 2);
    }
    ctx.restore();
  }

  // 3. Top Documentary Header & Shot Indicator Bar (RTL or LTR auto-detected)
  const padX = width > height ? Math.round(width * 0.045) : Math.round(width * 0.055);
  const padTop = width > height ? Math.round(height * 0.045) : Math.round(height * 0.05);
  const scaleFactor = width > height ? width / 1280 : width / 720;
  const isArabicDoc = isRtlText(`${storyTitle} ${activeSceneSeg.scene.title}`);

  ctx.save();
  ctx.direction = isArabicDoc ? "rtl" : "ltr";
  ctx.textBaseline = "top";

  ctx.font = isArabicDoc
    ? `600 ${Math.round(21 * scaleFactor)}px "IBM Plex Sans Arabic", sans-serif`
    : `600 ${Math.round(20 * scaleFactor)}px "Inter", "IBM Plex Sans Arabic", sans-serif`;
  ctx.textAlign = isArabicDoc ? "right" : "left";
  ctx.fillStyle = "rgba(248, 250, 252, 0.94)";
  ctx.fillText(
    activeSceneSeg.scene.title,
    isArabicDoc ? width - padX : padX,
    padTop,
  );

  ctx.font = isArabicDoc
    ? `500 ${Math.round(15 * scaleFactor)}px "IBM Plex Sans Arabic", sans-serif`
    : `500 ${Math.round(14 * scaleFactor)}px "Inter", "IBM Plex Sans Arabic", sans-serif`;
  ctx.textAlign = isArabicDoc ? "left" : "right";
  ctx.fillStyle = "rgba(203, 213, 225, 0.78)";
  const shortTitle =
    storyTitle.length > 46 ? `${storyTitle.slice(0, 46)}…` : storyTitle;
  ctx.fillText(
    shortTitle,
    isArabicDoc ? padX : width - padX,
    padTop + 4 * scaleFactor,
  );

  // Overall documentary progress bar
  const totalDur = Math.max(0.1, timeline.totalDurationSec);
  const overallProgress = Math.min(1, Math.max(0, timeSec / totalDur));
  const barY = padTop + 38 * scaleFactor;
  const barW = width - padX * 2;
  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.fillRect(padX, barY, barW, 3 * scaleFactor);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(
    isArabicDoc ? width - padX - barW * overallProgress : padX,
    barY,
    barW * overallProgress,
    3 * scaleFactor,
  );

  // 4. Animated Kinetic Shot Callout Overlay (lower/upper editorial title card)
  if (config.showTitleCards && activeShotSeg.shot.overlayTitle) {
    const shotAge = timeSec - activeShotSeg.startSec;
    const shotRemain = activeShotSeg.endSec - timeSec;
    const cardAlpha = Math.min(
      1,
      shotAge / 0.38,
      Math.max(0, shotRemain / 0.35),
    );
    if (cardAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = cardAlpha;
      const slideOffset = (1 - easeInOut(Math.min(1, shotAge / 0.45))) * 24 * scaleFactor;
      const cardY = barY + 22 * scaleFactor;
      const calloutText = activeShotSeg.shot.overlayTitle;
      const isCalloutRtl = isRtlText(calloutText);
      ctx.direction = isCalloutRtl ? "rtl" : "ltr";
      ctx.font = isCalloutRtl
        ? `700 ${Math.round(22 * scaleFactor)}px "IBM Plex Sans Arabic", sans-serif`
        : `700 ${Math.round(20 * scaleFactor)}px "Inter", "IBM Plex Sans Arabic", sans-serif`;
      const textW = ctx.measureText(calloutText).width;
      const pillW = Math.min(width - padX * 2, textW + 34 * scaleFactor);
      const pillH = 40 * scaleFactor;
      const pillX = isCalloutRtl
        ? width - padX - pillW + slideOffset
        : padX - slideOffset;

      ctx.fillStyle = "rgba(2, 6, 23, 0.62)";
      ctx.beginPath();
      ctx.roundRect(pillX, cardY, pillW, pillH, 6 * scaleFactor);
      ctx.fill();

      // Side accent bar
      ctx.fillStyle = palette.accent;
      ctx.fillRect(
        isCalloutRtl ? pillX + pillW - 4 * scaleFactor : pillX + 1.5 * scaleFactor,
        cardY + 6 * scaleFactor,
        3.5 * scaleFactor,
        pillH - 12 * scaleFactor,
      );

      ctx.fillStyle = "#F8FAFC";
      ctx.textAlign = isCalloutRtl ? "right" : "left";
      ctx.textBaseline = "middle";
      ctx.fillText(
        calloutText,
        isCalloutRtl ? pillX + pillW - 16 * scaleFactor : pillX + 16 * scaleFactor,
        cardY + pillH / 2,
      );
      ctx.restore();
    }
  }
  ctx.restore();

  // 5. Real Audio-Reactive Waveform Strip
  const sceneSpan = Math.max(0.1, activeSceneSeg.endSec - activeSceneSeg.startSec);
  const sceneProgress = Math.min(
    1,
    Math.max(0, (timeSec - activeSceneSeg.startSec) / sceneSpan),
  );
  if (config.showWaveform) {
    const waveWidth = width - padX * 2;
    const waveY =
      height -
      (config.showSubtitles
        ? (width > height ? 176 : 256) * scaleFactor
        : 64 * scaleFactor);
    const bars = activeSceneSeg.envelope.length;
    const barGap = waveWidth / bars;
    const activeBin = Math.min(bars - 1, Math.floor(sceneProgress * bars));
    const isSpeaking = timeSec <= activeSceneSeg.audioEndSec;

    ctx.save();
    for (let i = 0; i < bars; i++) {
      const amp = isSpeaking ? activeSceneSeg.envelope[i] : 0.08;
      const distanceFade = Math.max(0.25, 1 - Math.abs(i - activeBin) / 14);
      const h = Math.max(3, amp * 34 * scaleFactor * distanceFade);
      const x = isArabicDoc
        ? width - padX - i * barGap - barGap * 0.5
        : padX + i * barGap + barGap * 0.15;
      ctx.fillStyle =
        i <= activeBin
          ? "rgba(248, 250, 252, 0.72)"
          : "rgba(148, 163, 184, 0.28)";
      ctx.fillRect(x, waveY - h / 2, Math.max(2, barGap * 0.45), h);
    }
    ctx.restore();
  }

  // 6. Bilingual Subtitles (3 Editable Documentary Styles)
  if (config.showSubtitles) {
    const activeCue = activeSceneSeg.subtitleCues.find(
      (cue) => timeSec >= cue.startSec && timeSec <= cue.endSec,
    );
    if (activeCue) {
      drawSubtitleCue(
        ctx,
        activeCue,
        timeSec,
        width,
        height,
        padX,
        scaleFactor,
        palette.accent,
        config.subtitleStyle,
      );
    }
  }
}

function wrapArabicLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

function drawSubtitleCue(
  ctx: CanvasRenderingContext2D,
  cue: SubtitleCue,
  timeSec: number,
  width: number,
  height: number,
  padX: number,
  scaleFactor: number,
  accentColor: string,
  subtitleStyle: SubtitleStyle,
) {
  const isCueRtl = isRtlText(cue.text);
  ctx.save();
  ctx.direction = isCueRtl ? "rtl" : "ltr";
  ctx.textBaseline = "middle";
  const fontSize = isCueRtl
    ? Math.round((width > height ? 31 : 33) * scaleFactor)
    : Math.round((width > height ? 27 : 29) * scaleFactor);
  ctx.font = isCueRtl
    ? `600 ${fontSize}px "Amiri", "IBM Plex Sans Arabic", serif`
    : `600 ${fontSize}px "Inter", "IBM Plex Sans Arabic", system-ui, sans-serif`;
  const maxTextWidth = width - padX * 2.4;
  const lines = wrapArabicLines(ctx, cue.text, maxTextWidth);
  const lineHeight = fontSize * (isCueRtl ? 1.48 : 1.38);
  const boxHeight = lines.length * lineHeight + 28 * scaleFactor;
  const boxBottom = height - (width > height ? 34 : 72) * scaleFactor;
  const boxTop = boxBottom - boxHeight;

  if (subtitleStyle === "classic-scrim" || subtitleStyle === "karaoke-highlight") {
    ctx.fillStyle = "rgba(2, 6, 23, 0.78)";
    const boxW = Math.min(width - padX * 1.4, maxTextWidth + 68 * scaleFactor);
    const boxX = (width - boxW) / 2;
    ctx.beginPath();
    ctx.roundRect(boxX, boxTop, boxW, boxHeight, 12 * scaleFactor);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  if (subtitleStyle === "karaoke-highlight") {
    const cueDur = Math.max(0.1, cue.endSec - cue.startSec);
    const cueProg = Math.min(1, Math.max(0, (timeSec - cue.startSec) / cueDur));
    const totalChars = Math.max(1, lines.reduce((acc, l) => acc + l.length, 0));
    const litChars = cueProg * totalChars;

    ctx.textAlign = "center";
    let charOffset = 0;
    lines.forEach((line, idx) => {
      const y = boxTop + 14 * scaleFactor + lineHeight * (idx + 0.5);
      // Pass 1: full properly-shaped line
      ctx.fillStyle = "#F1F5F9";
      ctx.fillText(line, width / 2, y);

      // Pass 2: RTL or LTR clip reveal on exact same shaped line
      const lineStart = charOffset;
      const lineEnd = charOffset + line.length;
      charOffset = lineEnd;
      const lineFraction = Math.min(
        1,
        Math.max(0, (litChars - lineStart) / Math.max(1, line.length)),
      );
      if (lineFraction > 0) {
        const lineW = ctx.measureText(line).width + 12 * scaleFactor;
        const revealW = lineW * lineFraction;
        const clipX = isCueRtl
          ? width / 2 + lineW / 2 - revealW
          : width / 2 - lineW / 2;
        ctx.save();
        ctx.beginPath();
        ctx.rect(clipX, y - lineHeight * 0.55, revealW, lineHeight * 1.1);
        ctx.clip();
        ctx.fillStyle = accentColor;
        ctx.fillText(line, width / 2, y);
        ctx.restore();
      }
    });
  } else {
    ctx.textAlign = "center";
    lines.forEach((line, idx) => {
      const y = boxTop + 14 * scaleFactor + lineHeight * (idx + 0.5);
      if (subtitleStyle === "kinetic-minimal") {
        ctx.fillStyle = "rgba(2, 6, 23, 0.88)";
        ctx.fillText(line, width / 2 + 2 * scaleFactor, y + 3 * scaleFactor);
      }
      ctx.fillStyle = "#F8FAFC";
      ctx.fillText(line, width / 2, y);
    });
  }
  ctx.restore();
}

async function loadImageMap(
  scenes: StoryScene[],
): Promise<Record<string, HTMLImageElement>> {
  const map: Record<string, HTMLImageElement> = {};
  const jobs: Array<Promise<void>> = [];

  const enqueue = (key: string, dataUrl?: string) => {
    if (!dataUrl) return;
    jobs.push(
      new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          map[key] = img;
          resolve();
        };
        img.onerror = () => resolve();
        img.src = dataUrl;
      }),
    );
  };

  for (const s of scenes) {
    enqueue(s.id, s.customImageDataUrl);
    for (const sh of s.shots ?? []) {
      enqueue(sh.id, sh.customImageDataUrl);
    }
  }

  await Promise.all(jobs);
  return map;
}

function pickSupportedVideoMimeType(hasAudioTrack: boolean): {
  mimeType: string;
  fileExt: string;
} {
  const candidates = hasAudioTrack
    ? [
        { mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", fileExt: "mp4" },
        { mimeType: "video/mp4", fileExt: "mp4" },
        { mimeType: "video/webm;codecs=vp9,opus", fileExt: "webm" },
        { mimeType: "video/webm;codecs=vp8,opus", fileExt: "webm" },
        { mimeType: "video/webm", fileExt: "webm" },
      ]
    : [
        { mimeType: "video/mp4;codecs=avc1.42E01E", fileExt: "mp4" },
        { mimeType: "video/mp4", fileExt: "mp4" },
        { mimeType: "video/webm;codecs=vp9", fileExt: "webm" },
        { mimeType: "video/webm;codecs=vp8", fileExt: "webm" },
        { mimeType: "video/webm", fileExt: "webm" },
      ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: "", fileExt: "webm" };
}

async function pickWebCodecsAvcConfig(
  width: number,
  height: number,
  bitrate: number,
  framerate: number,
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    return null;
  }
  const codecCandidates =
    width * height > 1280 * 720
      ? ["avc1.640028", "avc1.4d0028", "avc1.420028"]
      : ["avc1.4d001f", "avc1.42001f", "avc1.64001f", "avc1.640028", "avc1.4d0028"];

  for (const codec of codecCandidates) {
    const candidateConfig: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate,
      bitrateMode: "variable",
      latencyMode: "quality",
      hardwareAcceleration: "no-preference",
    };
    try {
      const support = await VideoEncoder.isConfigSupported(candidateConfig);
      if (support.supported) {
        return support.config ?? candidateConfig;
      }
    } catch {
      // Try next codec profile
    }
  }
  return null;
}

async function pickWebCodecsAacConfig(
  sampleRate: number,
  numberOfChannels: number,
  bitrate: number,
): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") {
    return null;
  }
  const candidateConfig: AudioEncoderConfig = {
    codec: "mp4a.40.2",
    sampleRate,
    numberOfChannels,
    bitrate,
  };
  try {
    const support = await AudioEncoder.isConfigSupported(candidateConfig);
    return support.supported ? (support.config ?? candidateConfig) : null;
  } catch {
    return null;
  }
}

async function tryRenderMp4WithWebCodecs(options: {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeline: VideoTimeline;
  storyTitle: string;
  config: VideoEditConfig;
  loadedImages: Record<string, HTMLImageElement>;
  mixedBuffer: AudioBuffer | null;
  profile: VideoEncodingProfile;
  onProgress: (progressRatio: number, currentLabel: string) => void;
  signal?: AbortSignal;
}): Promise<Blob | null> {
  const {
    canvas,
    ctx,
    width,
    height,
    timeline,
    storyTitle,
    config,
    loadedImages,
    mixedBuffer,
    profile,
    onProgress,
    signal,
  } = options;

  const videoConfig = await pickWebCodecsAvcConfig(
    width,
    height,
    profile.videoBps,
    profile.fps,
  );
  if (!videoConfig) return null;

  let audioConfig: AudioEncoderConfig | null = null;
  if (mixedBuffer) {
    audioConfig = await pickWebCodecsAacConfig(
      mixedBuffer.sampleRate,
      mixedBuffer.numberOfChannels,
      profile.audioBps,
    );
    if (!audioConfig) return null;
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: "avc",
      width,
      height,
    },
    ...(mixedBuffer
      ? {
          audio: {
            codec: "aac",
            numberOfChannels: mixedBuffer.numberOfChannels,
            sampleRate: mixedBuffer.sampleRate,
          },
        }
      : {}),
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  let encodeError: unknown = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err;
    },
  });

  const audioEncoder = mixedBuffer
    ? new AudioEncoder({
        output: (chunk, meta) => {
          muxer.addAudioChunk(chunk, meta);
        },
        error: (err) => {
          encodeError = err;
        },
      })
    : null;

  try {
    videoEncoder.configure(videoConfig);
    if (audioEncoder && audioConfig) {
      audioEncoder.configure(audioConfig);
    }

    const totalFrames = Math.max(1, Math.ceil(timeline.totalDurationSec * profile.fps));
    const frameDurationUs = Math.round(1_000_000 / profile.fps);
    const keyframeIntervalFrames = profile.fps * 2;
    const videoProgressShare = mixedBuffer ? 0.9 : 0.97;

    let lastYieldMs = performance.now();

    for (let f = 0; f < totalFrames; f++) {
      if (signal?.aborted) {
        throw new Error("تم إلغاء إنشاء الفيديو.");
      }
      if (encodeError) {
        throw encodeError instanceof Error ? encodeError : new Error("WebCodecs video error");
      }

      const timeSec = Math.min(timeline.totalDurationSec, f / profile.fps);
      drawDocumentaryFrame(ctx, {
        width,
        height,
        timeSec,
        timeline,
        storyTitle,
        config,
        loadedImages,
      });

      while (videoEncoder.encodeQueueSize > 8) {
        if (signal?.aborted) throw new Error("تم إلغاء إنشاء الفيديو.");
        await new Promise((r) => setTimeout(r, 10));
      }

      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((f / profile.fps) * 1_000_000),
        duration: frameDurationUs,
      });
      videoEncoder.encode(frame, { keyFrame: f % keyframeIntervalFrames === 0 });
      frame.close();

      if (f % 4 === 0 || f === totalFrames - 1 || performance.now() - lastYieldMs > 60) {
        const currentShot =
          timeline.allShots.find(
            (sh) => timeSec >= sh.startSec && timeSec <= sh.endSec,
          ) ?? timeline.allShots[timeline.allShots.length - 1];
        const label = currentShot
          ? `${currentShot.scene.title} — ${currentShot.shot.title}`
          : "";
        onProgress(((f + 1) / totalFrames) * videoProgressShare, label);
        await new Promise((r) => setTimeout(r, 0));
        lastYieldMs = performance.now();
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();

    if (mixedBuffer && audioEncoder) {
      onProgress(0.93, "ترميز الصوت ودمجه بصيغة MP4 مضغوطة...");
      const chunkFrames = 4096;
      const totalSamples = mixedBuffer.length;
      const channels = mixedBuffer.numberOfChannels;

      for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
        if (signal?.aborted) throw new Error("تم إلغاء إنشاء الفيديو.");
        if (encodeError) {
          throw encodeError instanceof Error ? encodeError : new Error("WebCodecs audio error");
        }
        const len = Math.min(chunkFrames, totalSamples - offset);
        const planar = new Float32Array(len * channels);
        for (let ch = 0; ch < channels; ch++) {
          planar.set(mixedBuffer.getChannelData(ch).subarray(offset, offset + len), ch * len);
        }
        const audioData = new AudioData({
          format: "f32-planar",
          sampleRate: mixedBuffer.sampleRate,
          numberOfFrames: len,
          numberOfChannels: channels,
          timestamp: Math.round((offset / mixedBuffer.sampleRate) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();

        while (audioEncoder.encodeQueueSize > 8) {
          await new Promise((r) => setTimeout(r, 8));
        }
      }

      await audioEncoder.flush();
      audioEncoder.close();
    }

    if (encodeError) {
      throw encodeError instanceof Error ? encodeError : new Error("WebCodecs mux error");
    }

    onProgress(0.98, "تجهيز ملف MP4 النهائي...");
    muxer.finalize();
    return new Blob([target.buffer], { type: "video/mp4" });
  } catch (err) {
    try {
      if (videoEncoder.state !== "closed") videoEncoder.close();
    } catch {
      // Ignore cleanup
    }
    try {
      if (audioEncoder && audioEncoder.state !== "closed") audioEncoder.close();
    } catch {
      // Ignore cleanup
    }
    if (err instanceof Error && err.message === "تم إلغاء إنشاء الفيديو.") {
      throw err;
    }
    return null;
  }
}

export async function transcodeBlobToMp4OnServer(options: {
  blob: Blob;
  qualityPreset: VideoQualityPreset;
  resolution: VideoResolution;
  fps: number;
  hasAudio: boolean;
  onProgress?: (progressRatio: number, label: string) => void;
  signal?: AbortSignal;
}): Promise<Blob> {
  const { blob, qualityPreset, resolution, fps, hasAudio, onProgress, signal } = options;

  onProgress?.(0.84, "بدء ضغط الفيديو وتحويله إلى MP4...");
  const startRes = await fetch("/api/video/mp4/start", {
    method: "POST",
    signal,
  });
  if (!startRes.ok) {
    throw new Error("تعذّر بدء جلسة تحويل الفيديو إلى MP4.");
  }
  const { sessionId } = (await startRes.json()) as { sessionId: string };

  const chunkSize = 4 * 1024 * 1024;
  const totalChunks = Math.max(1, Math.ceil(blob.size / chunkSize));
  for (let i = 0; i < totalChunks; i++) {
    const start = i * chunkSize;
    const end = Math.min(blob.size, start + chunkSize);
    const slice = blob.slice(start, end);
    const chunkRes = await fetch(`/api/video/mp4/${sessionId}/chunk`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: slice,
      signal,
    });
    if (!chunkRes.ok) {
      throw new Error("فشل رفع جزء من الفيديو للضغط.");
    }
    onProgress?.(
      0.84 + ((i + 1) / totalChunks) * 0.08,
      "جارٍ إرسال اللقطات لضغط MP4...",
    );
  }

  onProgress?.(0.94, "ضغط الفيديو بصيغة MP4 وتصغير الحجم...");
  const transcodeRes = await fetch(`/api/video/mp4/${sessionId}/transcode`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ qualityPreset, resolution, fps, hasAudio }),
    signal,
  });

  if (!transcodeRes.ok) {
    let errMsg = "تعذّر تحويل الفيديو إلى صيغة MP4.";
    try {
      const errData = (await transcodeRes.json()) as { error?: string };
      if (errData.error) errMsg = errData.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(errMsg);
  }

  const mp4Blob = await transcodeRes.blob();
  onProgress?.(1, "اكتمل تصدير ملف MP4 المضغوط!");
  return mp4Blob;
}

export async function renderCompleteVideo(options: {
  scenes: StoryScene[];
  clipsBySceneId: Record<string, GeneratedClip>;
  storyTitle: string;
  pacing: PacingPreset;
  config?: VideoEditConfig;
  onProgress: (progressRatio: number, currentLabel: string) => void;
  signal?: AbortSignal;
}): Promise<RenderedVideoResult> {
  const {
    scenes,
    clipsBySceneId,
    storyTitle,
    pacing,
    config = DEFAULT_VIDEO_EDIT_CONFIG,
    onProgress,
    signal,
  } = options;

  if (typeof document !== "undefined" && "fonts" in document) {
    await document.fonts.ready;
  }

  const timeline = buildVideoTimeline(
    scenes,
    clipsBySceneId,
    storyTitle,
    pacing,
    config.aspectRatio,
  );
  if (timeline.segments.length === 0 || timeline.totalDurationSec <= 0) {
    throw new Error("لا توجد مشاهد صالحة لإنشاء الفيديو.");
  }

  const qualityPreset: VideoQualityPreset = config.qualityPreset ?? "compact";
  const profile = getEncodingProfile(config.resolution, qualityPreset);
  const { width, height } = getVideoDimensions(config.aspectRatio, config.resolution);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("تعذّر تهيئة محرّك الرسم لإنشاء الفيديو.");
  }

  const loadedImages = await loadImageMap(scenes);
  const hasNarration = timeline.readyAudioCount > 0;

  let narrationWavBytes: Uint8Array | null = null;
  if (hasNarration) {
    narrationWavBytes = mergeTimelineAudioToWav(
      timeline.segments.map((seg) => ({
        sceneId: seg.scene.id,
        startSec: seg.startSec,
        endSec: seg.endSec,
      })),
      timeline.totalDurationSec,
      clipsBySceneId,
    );
  }

  const cutTimestamps = timeline.allShots
    .slice(1)
    .map((sh) => ({
      timeSec: sh.startSec,
      isSceneStart: sh.shotIndexInScene === 0,
    }));

  const needsAudioStream =
    hasNarration || config.musicMood !== "none" || config.sfxEnabled;

  let audioCtx: AudioContext | null = null;
  let mixedBuffer: AudioBuffer | null = null;

  if (needsAudioStream) {
    audioCtx = new AudioContext();
    if (audioCtx.state === "suspended") {
      await audioCtx.resume();
    }
    mixedBuffer = await renderMixedAudioBuffer({
      targetAudioCtx: audioCtx,
      narrationWavBytes,
      totalDurationSec: timeline.totalDurationSec,
      musicMood: config.musicMood,
      musicVolume: config.musicVolume,
      narrationVolume: config.narrationVolume,
      sfxEnabled: config.sfxEnabled,
      cutTimestamps,
    });
  }

  // Fast offline path: encode H.264 + AAC directly to a small, crisp MP4 via WebCodecs + mp4-muxer
  try {
    const fastMp4Blob = await tryRenderMp4WithWebCodecs({
      canvas,
      ctx,
      width,
      height,
      timeline,
      storyTitle,
      config,
      loadedImages,
      mixedBuffer,
      profile,
      onProgress,
      signal,
    });

    if (fastMp4Blob) {
      if (audioCtx) {
        void audioCtx.close();
      }
      onProgress(1, "اكتمل تصدير ملف MP4!");
      const url = URL.createObjectURL(fastMp4Blob);
      return {
        blob: fastMp4Blob,
        url,
        mimeType: "video/mp4",
        fileExt: "mp4",
        durationSec: timeline.totalDurationSec,
        hasAudio: Boolean(mixedBuffer),
        sizeBytes: fastMp4Blob.size,
      };
    }
  } catch (err) {
    if (err instanceof Error && err.message === "تم إلغاء إنشاء الفيديو.") {
      if (audioCtx) void audioCtx.close();
      throw err;
    }
    // Fall through to MediaRecorder + FFmpeg MP4 transcoding
  }

  // Fallback path: MediaRecorder capture + server-side FFmpeg compact MP4 transcoding
  let audioSource: AudioBufferSourceNode | null = null;
  const videoStream = canvas.captureStream(profile.fps);
  const combinedStream = new MediaStream([...videoStream.getVideoTracks()]);

  if (mixedBuffer && audioCtx) {
    const dest = audioCtx.createMediaStreamDestination();
    audioSource = audioCtx.createBufferSource();
    audioSource.buffer = mixedBuffer;
    audioSource.connect(dest);
    dest.stream.getAudioTracks().forEach((track) => combinedStream.addTrack(track));
  }

  const hasAudioTrack = combinedStream.getAudioTracks().length > 0;
  const picked = pickSupportedVideoMimeType(hasAudioTrack);
  let activeMimeType = picked.mimeType || "video/webm";
  const chunks: Blob[] = [];

  let recorder: MediaRecorder;
  try {
    const recOpts: MediaRecorderOptions = {
      videoBitsPerSecond: Math.max(profile.videoBps, 850_000),
    };
    if (picked.mimeType) recOpts.mimeType = picked.mimeType;
    if (hasAudioTrack) recOpts.audioBitsPerSecond = profile.audioBps;
    recorder = new MediaRecorder(combinedStream, recOpts);
  } catch {
    recorder = new MediaRecorder(combinedStream);
    activeMimeType = recorder.mimeType || activeMimeType;
  }

  const recordedBlobPromise = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => reject(new Error("فشل تسجيل ملف الفيديو في المتصفح."));
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: activeMimeType }));
    };
  });

  drawDocumentaryFrame(ctx, {
    width,
    height,
    timeSec: 0,
    timeline,
    storyTitle,
    config,
    loadedImages,
  });

  recorder.start(250);
  const startWallMs = performance.now();
  if (audioSource && audioCtx) {
    audioSource.start(audioCtx.currentTime);
  }

  let timerId: ReturnType<typeof setInterval> | null = null;
  let aborted = false;

  const cleanup = () => {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    try {
      if (audioSource) audioSource.stop();
    } catch {
      // Ignore already-stopped source
    }
    combinedStream.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      void audioCtx.close();
    }
  };

  if (signal) {
    signal.addEventListener(
      "abort",
      () => {
        aborted = true;
        if (recorder.state !== "inactive") recorder.stop();
        cleanup();
      },
      { once: true },
    );
  }

  const frameIntervalMs = Math.round(1000 / profile.fps);

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const tick = () => {
      if (settled) return;
      if (aborted) {
        settled = true;
        reject(new Error("تم إلغاء إنشاء الفيديو."));
        return;
      }

      const elapsedSec = (performance.now() - startWallMs) / 1000;
      const clampedSec = Math.min(timeline.totalDurationSec, elapsedSec);

      drawDocumentaryFrame(ctx, {
        width,
        height,
        timeSec: clampedSec,
        timeline,
        storyTitle,
        config,
        loadedImages,
      });

      const currentShot =
        timeline.allShots.find(
          (sh) => clampedSec >= sh.startSec && clampedSec <= sh.endSec,
        ) ?? timeline.allShots[timeline.allShots.length - 1];

      const label = currentShot
        ? `${currentShot.scene.title} — ${currentShot.shot.title}`
        : "";

      onProgress(
        Math.min(0.82, (clampedSec / Math.max(0.1, timeline.totalDurationSec)) * 0.82),
        label,
      );

      if (elapsedSec >= timeline.totalDurationSec) {
        settled = true;
        if (timerId !== null) {
          clearInterval(timerId);
          timerId = null;
        }
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
        resolve();
      }
    };

    timerId = setInterval(tick, frameIntervalMs);
    tick();
  }).catch((err) => {
    cleanup();
    throw err;
  });

  const rawBlob = await recordedBlobPromise;
  cleanup();

  // Always transcode via server FFmpeg so the final download is guaranteed compact H.264 MP4
  let finalBlob = rawBlob;
  let finalMime = activeMimeType;
  let finalExt = picked.fileExt;

  try {
    finalBlob = await transcodeBlobToMp4OnServer({
      blob: rawBlob,
      qualityPreset,
      resolution: config.resolution,
      fps: profile.fps,
      hasAudio: Boolean(mixedBuffer),
      onProgress,
      signal,
    });
    finalMime = "video/mp4";
    finalExt = "mp4";
  } catch (err) {
    if (err instanceof Error && err.message === "تم إلغاء إنشاء الفيديو.") {
      throw err;
    }
    // If native MediaRecorder already produced mp4, keep it; otherwise rethrow so user sees clear error
    if (finalExt !== "mp4") {
      throw err;
    }
  }

  const url = URL.createObjectURL(finalBlob);

  return {
    blob: finalBlob,
    url,
    mimeType: finalMime,
    fileExt: finalExt,
    durationSec: timeline.totalDurationSec,
    hasAudio: Boolean(mixedBuffer),
    sizeBytes: finalBlob.size,
  };
}
