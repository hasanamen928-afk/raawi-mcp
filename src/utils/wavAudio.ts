import JSZip from "jszip";
import type { SavedNarratorTake, StoryScene } from "../types/narration";

export interface ParsedWav {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  pcmData: Uint8Array;
  durationSec: number;
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Parses a RIFF/WAV buffer dynamically to locate fmt and data subchunks.
 */
export function parseWavBytes(bytes: Uint8Array): ParsedWav {
  if (bytes.length < 44) {
    throw new Error("Invalid WAV file: too small");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataStart = 44;
  let dataSize = bytes.length - 44;

  // Walk RIFF chunks starting after "RIFF" (4) + size (4) + "WAVE" (4) = 12
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3],
    );
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === "fmt " && offset + 8 + 16 <= bytes.length) {
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === "data") {
      dataStart = offset + 8;
      dataSize = Math.min(chunkSize, bytes.length - dataStart);
      break;
    }

    offset += 8 + chunkSize + (chunkSize % 2);
  }

  const pcmData = bytes.subarray(dataStart, dataStart + dataSize);
  const bytesPerSecond = sampleRate * numChannels * (bitsPerSample / 8);
  const durationSec = bytesPerSecond > 0 ? pcmData.length / bytesPerSecond : 0;

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    pcmData,
    durationSec,
  };
}

export function getWavDurationFromBase64(base64: string): number {
  try {
    const bytes = base64ToUint8Array(base64);
    return parseWavBytes(bytes).durationSec;
  } catch {
    return 0;
  }
}

export function buildWavFromPcm(
  pcmChunks: Uint8Array[],
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16,
): Uint8Array {
  const totalDataLength = pcmChunks.reduce((sum, c) => sum + c.length, 0);
  const buffer = new ArrayBuffer(44 + totalDataLength);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;

  writeString(0, "RIFF");
  view.setUint32(4, 36 + totalDataLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, "data");
  view.setUint32(40, totalDataLength, true);

  const out = new Uint8Array(buffer);
  let cursor = 44;
  for (const chunk of pcmChunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

export function mergeSceneAudioToWav(
  scenes: StoryScene[],
  clipsBySceneId: Record<string, { audioBase64: string }>,
): { wavBytes: Uint8Array; totalDurationSec: number } {
  const pcmChunks: Uint8Array[] = [];
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let hasHeaderInfo = false;

  const readyScenes = scenes.filter((s) => Boolean(clipsBySceneId[s.id]?.audioBase64));

  readyScenes.forEach((scene, index) => {
    const clip = clipsBySceneId[scene.id];
    const parsed = parseWavBytes(base64ToUint8Array(clip.audioBase64));

    if (!hasHeaderInfo) {
      sampleRate = parsed.sampleRate;
      numChannels = parsed.numChannels;
      bitsPerSample = parsed.bitsPerSample;
      hasHeaderInfo = true;
    }

    pcmChunks.push(parsed.pcmData);

    // Insert dramatic silence between scenes (not after the very last clip)
    if (index < readyScenes.length - 1 && scene.pauseAfterMs > 0) {
      const bytesPerSample = numChannels * (bitsPerSample / 8);
      const silenceSamples = Math.round((sampleRate * scene.pauseAfterMs) / 1000);
      const silenceBytes = new Uint8Array(silenceSamples * bytesPerSample);
      pcmChunks.push(silenceBytes);
    }
  });

  const wavBytes = buildWavFromPcm(pcmChunks, sampleRate, numChannels, bitsPerSample);
  const bytesPerSec = sampleRate * numChannels * (bitsPerSample / 8);
  const totalData = wavBytes.length - 44;
  const totalDurationSec = bytesPerSec > 0 ? totalData / bytesPerSec : 0;

  return { wavBytes, totalDurationSec };
}

export function mergeTimelineAudioToWav(
  segments: Array<{
    sceneId: string;
    startSec: number;
    endSec: number;
  }>,
  totalDurationSec: number,
  clipsBySceneId: Record<string, { audioBase64: string }>,
): Uint8Array | null {
  const readySegs = segments.filter((s) => Boolean(clipsBySceneId[s.sceneId]?.audioBase64));
  if (readySegs.length === 0 || totalDurationSec <= 0) {
    return null;
  }

  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;

  const firstParsed = parseWavBytes(
    base64ToUint8Array(clipsBySceneId[readySegs[0].sceneId].audioBase64),
  );
  sampleRate = firstParsed.sampleRate;
  numChannels = firstParsed.numChannels;
  bitsPerSample = firstParsed.bitsPerSample;

  const bytesPerSample = numChannels * (bitsPerSample / 8);
  const totalSamples = Math.max(1, Math.ceil(totalDurationSec * sampleRate));
  const fullPcm = new Uint8Array(totalSamples * bytesPerSample);

  for (const seg of readySegs) {
    const parsed = parseWavBytes(
      base64ToUint8Array(clipsBySceneId[seg.sceneId].audioBase64),
    );
    const startSample = Math.max(0, Math.round(seg.startSec * sampleRate));
    const byteOffset = startSample * bytesPerSample;
    if (byteOffset >= fullPcm.length) continue;
    const maxCopy = Math.min(parsed.pcmData.length, fullPcm.length - byteOffset);
    fullPcm.set(parsed.pcmData.subarray(0, maxCopy), byteOffset);
  }

  return buildWavFromPcm([fullPcm], sampleRate, numChannels, bitsPerSample);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export type Mp3Bitrate = 64 | 96 | 128;

export function estimateMp3SizeLabel(
  durationSec: number,
  bitrateKbps: Mp3Bitrate = 96,
): string {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return "0 MB";
  const bytes = ((bitrateKbps * 1000) / 8) * durationSec;
  const mb = bytes / (1024 * 1024);
  if (mb < 1) {
    return `~${Math.max(10, Math.round(bytes / 1024))} KB`;
  }
  return `~${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

export async function convertWavBytesToMp3(
  wavBytes: Uint8Array,
  bitrate: Mp3Bitrate = 96,
): Promise<Blob> {
  const safeCopy = wavBytes.slice().buffer;

  // Fast single-request path for files up to 18 MB (~6.5+ minutes of 24kHz mono WAV)
  if (wavBytes.byteLength <= 18 * 1024 * 1024) {
    const res = await fetch(`/api/audio/to-mp3?bitrate=${bitrate}`, {
      method: "POST",
      headers: { "Content-Type": "audio/wav" },
      body: safeCopy,
    });
    if (!res.ok) {
      let msg = "تعذّر تحويل الملف الصوتي إلى MP3.";
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) msg = data.error;
      } catch {
        // Ignore parse error
      }
      throw new Error(msg);
    }
    return await res.blob();
  }

  // Chunked upload fallback for very long narrations (>18 MB WAV)
  const startRes = await fetch("/api/video/mp4/start", { method: "POST" });
  if (!startRes.ok) {
    throw new Error("تعذّر تهيئة جلسة تحويل الملف الصوتي إلى MP3.");
  }
  const { sessionId } = (await startRes.json()) as { sessionId: string };

  const blob = new Blob([safeCopy], { type: "audio/wav" });
  const chunkSize = 4 * 1024 * 1024;
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    const slice = blob.slice(offset, Math.min(blob.size, offset + chunkSize));
    const chunkRes = await fetch(`/api/video/mp4/${sessionId}/chunk`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: slice,
    });
    if (!chunkRes.ok) {
      throw new Error("فشل رفع جزء من الصوت للتحويل إلى MP3.");
    }
  }

  const transcodeRes = await fetch(`/api/audio/mp3/${sessionId}/transcode`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bitrate }),
  });
  if (!transcodeRes.ok) {
    throw new Error("تعذّر تحويل التسجيل الطويل إلى MP3.");
  }
  return await transcodeRes.blob();
}

export async function downloadMp3FromBase64(
  base64: string,
  filename: string,
  bitrate: Mp3Bitrate = 96,
): Promise<void> {
  const bytes = base64ToUint8Array(base64);
  const mp3Blob = await convertWavBytesToMp3(bytes, bitrate);
  triggerBlobDownload(mp3Blob, filename);
}

export async function downloadMergedNarrationMp3(
  scenes: StoryScene[],
  clipsBySceneId: Record<string, { audioBase64: string }>,
  filename: string,
  bitrate: Mp3Bitrate = 96,
): Promise<Blob> {
  const { wavBytes } = mergeSceneAudioToWav(scenes, clipsBySceneId);
  const mp3Blob = await convertWavBytesToMp3(wavBytes, bitrate);
  triggerBlobDownload(mp3Blob, filename);
  return mp3Blob;
}

export function downloadWavBase64(base64: string, filename: string): void {
  const bytes = base64ToUint8Array(base64);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" });
  triggerBlobDownload(blob, filename);
}

export function downloadMergedNarration(
  scenes: StoryScene[],
  clipsBySceneId: Record<string, { audioBase64: string }>,
  filename: string,
): void {
  const { wavBytes } = mergeSceneAudioToWav(scenes, clipsBySceneId);
  const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: "audio/wav" });
  triggerBlobDownload(blob, filename);
}

export async function downloadAllClipsAsZip(
  storyTitle: string,
  voiceLabel: string,
  scenes: StoryScene[],
  clipsBySceneId: Record<string, { audioBase64: string }>,
  bitrate: Mp3Bitrate = 96,
): Promise<void> {
  const zip = new JSZip();

  const { wavBytes: masterWav } = mergeSceneAudioToWav(scenes, clipsBySceneId);
  const masterMp3 = await convertWavBytesToMp3(masterWav, bitrate);
  zip.file("00-التعليق-الكامل-المجمع.mp3", masterMp3);

  const segmentsFolder = zip.folder("المقاطع-المجزأة");
  const scriptLines: string[] = [
    `العنوان: ${storyTitle}`,
    `صوت الراوي: ${voiceLabel}`,
    `عدد المقاطع: ${scenes.length}`,
    "========================================",
    "",
  ];

  for (let index = 0; index < scenes.length; index++) {
    const scene = scenes[index];
    const num = String(index + 1).padStart(2, "0");
    scriptLines.push(`[${num}] ${scene.title} (وقفة: ${scene.pauseAfterMs}ms)`);
    scriptLines.push(scene.text);
    scriptLines.push("");

    const clip = clipsBySceneId[scene.id];
    if (clip?.audioBase64 && segmentsFolder) {
      const safeTitle = scene.title.replace(/[\\/:*?"<>|]/g, "-");
      const mp3Blob = await convertWavBytesToMp3(
        base64ToUint8Array(clip.audioBase64),
        bitrate,
      );
      segmentsFolder.file(`${num}-${safeTitle}.mp3`, mp3Blob);
    }
  }

  zip.file("النص-المشكول.txt", scriptLines.join("\n"));

  const blob = await zip.generateAsync({ type: "blob" });
  const safeBase = voiceLabel.replace(/\s+/g, "-");
  triggerBlobDownload(blob, `تعليق-صوتي-mp3-${safeBase}.zip`);
}

export async function downloadAllTakesAsZip(
  takes: SavedNarratorTake[],
  bitrate: Mp3Bitrate = 96,
): Promise<void> {
  const zip = new JSZip();

  for (let takeIdx = 0; takeIdx < takes.length; takeIdx++) {
    const take = takes[takeIdx];
    const folderName = `${String(takeIdx + 1).padStart(2, "0")}-صوت-${take.voiceNameAr}-${take.voiceId}`;
    const folder = zip.folder(folderName);
    if (!folder) continue;

    const { wavBytes: masterWav } = mergeSceneAudioToWav(
      take.scenes,
      take.clipsBySceneId,
    );
    const masterMp3 = await convertWavBytesToMp3(masterWav, bitrate);
    folder.file("00-التعليق-الكامل-المجمع.mp3", masterMp3);

    for (let idx = 0; idx < take.scenes.length; idx++) {
      const scene = take.scenes[idx];
      const clip = take.clipsBySceneId[scene.id];
      if (clip?.audioBase64) {
        const num = String(idx + 1).padStart(2, "0");
        const safeTitle = scene.title.replace(/[\\/:*?"<>|]/g, "-");
        const mp3Blob = await convertWavBytesToMp3(
          base64ToUint8Array(clip.audioBase64),
          bitrate,
        );
        folder.file(`${num}-${safeTitle}.mp3`, mp3Blob);
      }
    }
  }

  const blob = await zip.generateAsync({ type: "blob" });
  triggerBlobDownload(blob, "كل-التعليقات-الصوتية-mp3.zip");
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
