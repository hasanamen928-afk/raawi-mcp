import { useEffect, useRef } from "react";
import { SHOT_VISUAL_LABELS } from "../utils/shotDirector";
import type { VideoTimeline } from "../utils/videoComposer";
import { formatDuration } from "../utils/wavAudio";

interface VideoTimelineCanvasProps {
  timeline: VideoTimeline;
  currentTimeSec: number;
  selectedShotId: string | null;
  onSeek: (timeSec: number) => void;
  onSelectShot: (sceneId: string, shotId: string) => void;
}

export function VideoTimelineCanvas({
  timeline,
  currentTimeSec,
  selectedShotId,
  onSeek,
  onSelectShot,
}: VideoTimelineCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef<boolean>(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width));
    const cssH = 148;
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background slate-950
    ctx.fillStyle = "#090D16";
    ctx.fillRect(0, 0, cssW, cssH);

    const totalDur = Math.max(0.1, timeline.totalDurationSec);
    const padX = 10;
    const trackW = cssW - padX * 2;
    const timeToX = (t: number) => padX + (t / totalDur) * trackW;

    // 1. Time Ruler (top 22px)
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, cssW, 22);
    ctx.strokeStyle = "#1F2937";
    ctx.beginPath();
    ctx.moveTo(0, 22);
    ctx.lineTo(cssW, 22);
    ctx.stroke();

    const stepSec = totalDur > 90 ? 15 : totalDur > 40 ? 10 : 5;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillStyle = "#94A3B8";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    for (let t = 0; t <= totalDur; t += stepSec) {
      const x = timeToX(t);
      ctx.strokeStyle = "#334155";
      ctx.beginPath();
      ctx.moveTo(x, 15);
      ctx.lineTo(x, 22);
      ctx.stroke();
      if (x < cssW - 36) {
        ctx.fillText(formatDuration(t), x + 3, 11);
      }
    }

    // 2. Scenes Track (y: 28..54)
    timeline.segments.forEach((seg, idx) => {
      const x1 = timeToX(seg.startSec);
      const x2 = timeToX(seg.endSec);
      const w = Math.max(4, x2 - x1 - 2);
      ctx.fillStyle = idx % 2 === 0 ? "#1E293B" : "#172033";
      ctx.beginPath();
      ctx.roundRect(x1, 28, w, 26, 4);
      ctx.fill();
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1;
      ctx.stroke();

      if (w > 46) {
        const isSceneRtl = /[\u0600-\u06FF]/.test(seg.scene.title);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x1 + 4, 28, w - 8, 26);
        ctx.clip();
        ctx.font = '600 11px "IBM Plex Sans Arabic", sans-serif';
        ctx.fillStyle = "#E2E8F0";
        ctx.textAlign = isSceneRtl ? "right" : "left";
        ctx.textBaseline = "middle";
        ctx.direction = isSceneRtl ? "rtl" : "ltr";
        ctx.fillText(seg.scene.title, isSceneRtl ? x1 + w - 6 : x1 + 6, 41);
        ctx.restore();
      }
    });

    // 3. Multi-Shot Track (y: 60..98)
    timeline.allShots.forEach((shotSeg) => {
      const x1 = timeToX(shotSeg.startSec);
      const x2 = timeToX(shotSeg.endSec);
      const w = Math.max(4, x2 - x1 - 2);
      const isSelected = shotSeg.shot.id === selectedShotId;
      const isActive =
        currentTimeSec >= shotSeg.startSec && currentTimeSec <= shotSeg.endSec;
      const info = SHOT_VISUAL_LABELS[shotSeg.shot.visualType];

      ctx.fillStyle = isSelected ? "#0F766E" : isActive ? "#134E4A" : "#162032";
      ctx.beginPath();
      ctx.roundRect(x1, 60, w, 38, 5);
      ctx.fill();

      // Top color bar indicating shot visual world
      ctx.fillStyle = info.accentHex;
      ctx.fillRect(x1 + 1, 60, Math.max(2, w - 2), 3);

      ctx.strokeStyle = isSelected ? "#2DD4BF" : isActive ? "#14B8A6" : "#334155";
      ctx.lineWidth = isSelected ? 1.8 : 1;
      ctx.beginPath();
      ctx.roundRect(x1, 60, w, 38, 5);
      ctx.stroke();

      if (w > 42) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x1 + 4, 63, w - 8, 34);
        ctx.clip();
        ctx.font = '600 11px "IBM Plex Sans Arabic", sans-serif';
        ctx.fillStyle = "#F8FAFC";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.direction = "rtl";
        ctx.fillText(info.short, x1 + w - 6, 74);

        ctx.font = '400 9px "IBM Plex Mono", monospace';
        ctx.fillStyle = "#94A3B8";
        ctx.textAlign = "left";
        ctx.direction = "ltr";
        ctx.fillText(
          `${(shotSeg.endSec - shotSeg.startSec).toFixed(1)}s`,
          x1 + 5,
          89,
        );
        ctx.restore();
      }
    });

    // 4. Audio Waveform Track (y: 104..140)
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(padX, 104, trackW, 36);
    timeline.segments.forEach((seg) => {
      const x1 = timeToX(seg.startSec);
      const x2 = timeToX(seg.audioEndSec);
      const spanW = Math.max(2, x2 - x1);
      const bins = seg.envelope.length;
      const stepW = spanW / bins;
      for (let i = 0; i < bins; i++) {
        const amp = seg.envelope[i];
        const barH = Math.max(2, amp * 28);
        const bx = x1 + i * stepW;
        ctx.fillStyle = seg.hasAudio
          ? "rgba(45, 212, 191, 0.72)"
          : "rgba(100, 116, 139, 0.35)";
        ctx.fillRect(bx, 122 - barH / 2, Math.max(1.2, stepW * 0.7), barH);
      }
    });

    // 5. Playhead Line & Handle
    const playX = timeToX(Math.min(totalDur, Math.max(0, currentTimeSec)));
    ctx.strokeStyle = "#F43F5E";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, cssH);
    ctx.stroke();

    ctx.fillStyle = "#F43F5E";
    ctx.beginPath();
    ctx.moveTo(playX - 6, 0);
    ctx.lineTo(playX + 6, 0);
    ctx.lineTo(playX, 10);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }, [currentTimeSec, selectedShotId, timeline]);

  function handlePointerAt(clientX: number, selectClickedShot: boolean) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padX = 10;
    const trackW = Math.max(1, rect.width - padX * 2);
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left - padX) / trackW));
    const timeSec = ratio * Math.max(0.1, timeline.totalDurationSec);
    onSeek(timeSec);

    if (selectClickedShot) {
      const hit =
        timeline.allShots.find((s) => timeSec >= s.startSec && timeSec <= s.endSec) ??
        timeline.allShots[0];
      if (hit) {
        onSelectShot(hit.scene.id, hit.shot.id);
      }
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5 text-[11px] text-slate-400">
        <span>الخط الزمني التفاعلي (المشاهد · اللقطات · مسار الصوت)</span>
        <span className="font-mono tabular-nums">
          {timeline.allShots.length} لقطة متحركة
        </span>
      </div>
      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          handlePointerAt(e.clientX, true);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) {
            handlePointerAt(e.clientX, false);
          }
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        className="h-[148px] w-full cursor-ew-resize block touch-none"
      />
    </div>
  );
}
