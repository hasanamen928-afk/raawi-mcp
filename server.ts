import "dotenv/config";
import crypto from "crypto";
import { spawn } from "child_process";
import express from "express";
import fs from "fs";
import fsp from "fs/promises";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";
import { attachMcpEndpoint } from "./mcp.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_VOICES = new Set(["Charon", "Fenrir", "Kore", "Puck", "Zephyr"]);

function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("MISSING_API_KEY");
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// speechMetadata and speechConfig require v1beta (SDK 3.0+ defaults to v1).
let cachedTtsClient: GoogleGenAI | null = null;
function getTtsClient(): GoogleGenAI {
  if (!cachedTtsClient) {
    cachedTtsClient = getGeminiClient("v1beta");
  }
  return cachedTtsClient;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const message = err instanceof Error ? err.message : String(err);
      const isRateLimit =
        message.includes("429") || message.includes("RESOURCE_EXHAUSTED");
      const isServerTransient =
        message.includes("503") ||
        message.includes("500") ||
        message.includes("UNAVAILABLE");

      if (isRateLimit || !isServerTransient || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 900 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function parseRetryAfterSec(raw: string): number {
  const match =
    raw.match(/retryDelay["']?\s*:\s*["']?(\d+)(?:\.\d+)?s?/i) ??
    raw.match(/retry in (\d+(?:\.\d+)?)s/i);
  if (match?.[1]) {
    const parsed = Math.ceil(Number(match[1]));
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(Math.max(parsed, 10), 65);
    }
  }
  return 20;
}

function parseDailyResetHintAr(raw: string): string {
  const hmsMatch = raw.match(/retry in (\d+)h(\d+)m/i);
  if (hmsMatch) {
    const hours = Number(hmsMatch[1]);
    const mins = Number(hmsMatch[2]);
    if (hours > 0) {
      return ` (تتجدّد الحصة المجانية بعد نحو ${hours} ساعة و${mins} دقيقة)`;
    }
    if (mins > 0) {
      return ` (تتجدّد الحصة المجانية بعد نحو ${mins} دقيقة)`;
    }
  }
  const delaySecMatch = raw.match(/retryDelay["']?\s*:\s*["']?(\d+)s/i);
  if (delaySecMatch?.[1]) {
    const totalSec = Number(delaySecMatch[1]);
    if (totalSec >= 3600) {
      const hours = Math.floor(totalSec / 3600);
      const mins = Math.round((totalSec % 3600) / 60);
      return ` (تتجدّد الحصة المجانية بعد نحو ${hours} ساعة و${mins} دقيقة)`;
    }
  }
  return "";
}

function formatGeminiError(err: unknown): {
  status: number;
  message: string;
  retryAfterSec?: number;
  quotaType?: "daily" | "rate_limit";
} {
  if (err instanceof Error && err.message === "MISSING_API_KEY") {
    return {
      status: 500,
      message: "مفتاح Gemini API غير مهيّأ. يرجى التحقق من لوحة Settings > Secrets.",
    };
  }
  const raw = err instanceof Error ? err.message : String(err);

  if (raw.includes("API_KEY_INVALID") || raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    console.warn("[Gemini API] Key/permission issue (403)");
    return {
      status: 403,
      message: "تعذّر التحقق من صلاحية مفتاح API. يرجى مراجعة المفتاح في Settings > Secrets.",
    };
  }

  if (raw.includes("503") || raw.includes("UNAVAILABLE") || raw.toLowerCase().includes("high demand")) {
    console.warn("[Gemini API] Temporary high demand (503)");
    return {
      status: 503,
      message: "نموذج المعالجة يشهد ضغطًا مؤقتًا حاليًا. انتظر بضع ثوانٍ ثم أعد المحاولة.",
    };
  }

  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    const isDailyExhausted =
      /PerDay|RequestsPerDay|limit:\s*0\b/i.test(raw) && !/PerMinute/i.test(raw);
    if (isDailyExhausted) {
      console.warn("[Gemini API] Free tier daily quota exhausted (429)");
      const resetHint = parseDailyResetHintAr(raw);
      return {
        status: 429,
        quotaType: "daily",
        message: `تم استهلاك الحد اليومي المجاني (١٠ طلبات صوتية يوميًا) على هذا المفتاح${resetHint}. يمكنك ربط مفتاح مدفوع من Settings > Secrets للمتابعة فورًا دون حدود.`,
      };
    }

    const retryAfterSec = parseRetryAfterSec(raw);
    console.warn(`[Gemini API] Temporary rate limit (429, retryAfterSec=${retryAfterSec})`);
    return {
      status: 429,
      quotaType: "rate_limit",
      retryAfterSec,
      message: `تم تجاوز حد الطلبات المؤقت (${retryAfterSec} ثانية). انتظر لحظات ثم أعد المحاولة، أو استخدم مفتاحًا مدفوعًا في Settings > Secrets لتوليد أسرع.`,
    };
  }

  console.error("[Gemini API Unexpected Error]", raw);
  return {
    status: 500,
    message: "حدث خطأ غير متوقع أثناء الاتصال بخدمة التوليد. يرجى إعادة المحاولة.",
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: "25mb" }));
  attachMcpEndpoint(app);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/script/enhance", async (req, res) => {
    try {
      const { rawText, mode = "storytelling" } = req.body as {
        rawText?: string;
        mode?: "storytelling" | "quran_check" | "dramatic";
      };

      if (!rawText || typeof rawText !== "string" || !rawText.trim()) {
        res.status(400).json({ error: "يرجى إدخال نص التعليق الصوتي أولًا." });
        return;
      }

      const isArabicInput = /[\u0600-\u06FF]/.test(rawText);
      const ai = getGeminiClient();

      const systemInstruction = isArabicInput
        ? `أنت مخرج تعليق صوتي عربي محترف، ومدقق لغوي متمكّن في النحو والصرف وضبط الآيات القرآنية الكريمة.
مهمتك:
1. الحفاظ على معنى النص وأحداثه بدقة وأمانة، وصياغة تقسيماته بأفضل إيقاع للسرد القصصي الصوتي.
2. ضبط النص بالتشكيل الكامل الصحيح (الفتحة، الضمة، الكسرة، السكون، الشدّة، التنوين) لكي يقرأه المعلّق الصوتي الآلي نطقًا فصيحًا سليمًا 100% دون لحن.
3. إذا احتوى النص على آيات قرآنية كريمة أو أحاديث أو ترضّي (مثل رَضِيَ اللَّهُ عَنْهُ)، تحقق من صحّتها الإملائية وضبطها التام واجعل isQuranic = true للمقطع الذي يتضمن آية قرآنية، واذكر اسم السورة ورقم الآية في quranReference إن وُجدت آية.
4. قسّم النص إلى مقاطع قصصية متماسكة (من 3 إلى 10 مقاطع بحسب طول النص)، وأضف علامات الوقف المناسبة (مثل «...» أو «،» أو «؛») لتحسين التنفّس الإلقائي.
5. ${
            mode === "quran_check"
              ? "ركّز بشدة على استخراج أي آيات قرآنية أو عبارات دينية والتدقيق التام في رسمها وتشكيلها القرآني الصحيح دون أي تحريف، مع الحفاظ على السرد."
              : mode === "dramatic"
                ? "قسّم النص إلى مشاهد سردية درامية مؤثرة مع علامات الوقف الطبيعي والتشكيل الكامل الدقيق وإبراز الذروة والختام."
                : "حوّل النص إلى أفضل تقسيم قصصي احترافي للتعليق الصوتي الوثائقي مع التشكيل الكامل الدقيق وضبط أي آيات كريمة أو أدعية أو عبارات تراثية."
          }`
        : `You are an elite English documentary voiceover director and story editor (Netflix / History Channel / BBC style).
Your mission:
1. Preserve EVERY detail and event of the user's English script faithfully without translating it into Arabic. Keep the narration in natural, polished English with optimal dramatic punctuation (ellipses, em-dashes, commas) for cinematic voiceover breathing.
2. Split the script into 4 to 12 tight, emotionally dynamic documentary scenes (each 60–120 words) with compelling scene titles in English (e.g. "01 · The Foggy Border Illusion").
3. Set isQuranic = false and quranReference = "" for English non-Quranic documentary scenes.
4. Provide crisp English vocal direction (deliveryCueEn) and appropriate dramatic pauseAfterMs (400–1300ms) for each scene.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: rawText.trim(),
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                storyTitle: {
                  type: Type.STRING,
                  description: isArabicInput
                    ? "عنوان موجز وجذاب للقصة بالعربية."
                    : "Compelling concise documentary title in English.",
                },
                linguisticNotes: {
                  type: Type.STRING,
                  description: isArabicInput
                    ? "ملخص موجز للضبط اللغوي وأي آيات كريمة تم تدقيقها وتشكيلها."
                    : "Brief Arabic summary of the English documentary pacing and recommended narrator tone.",
                },
                scenes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: {
                        type: Type.STRING,
                        description: isArabicInput
                          ? "عنوان قصير للمشهد السردي (2 إلى 4 كلمات)."
                          : "Short English documentary chapter title (e.g. '01 · The Foggy Border').",
                      },
                      text: {
                        type: Type.STRING,
                        description: isArabicInput
                          ? "نص المشهد مشكولًا تشكيلًا كاملًا ودقيقًا مع علامات الترقيم والوقف."
                          : "The English narration text for this scene with crisp voiceover punctuation.",
                      },
                      deliveryStyle: {
                        type: Type.STRING,
                        description:
                          "أحد القيم التالية فقط: suspense, calm, dramatic, sorrow, serene, quranic, wisdom",
                      },
                      deliveryCueEn: {
                        type: Type.STRING,
                        description:
                          "Short English vocal direction for the narrator tone in this scene.",
                      },
                      pauseAfterMs: {
                        type: Type.INTEGER,
                        description: "مدة الوقفة الدرامية بعد المقطع بالميلي ثانية (بين 400 و 1400).",
                      },
                      isQuranic: {
                        type: Type.BOOLEAN,
                        description: "true إذا كان المقطع يحتوي على آية قرآنية كريمة.",
                      },
                      quranReference: {
                        type: Type.STRING,
                        description: "اسم السورة ورقم الآية إن كان المقطع قرآنيًا، أو نص فارغ.",
                      },
                    },
                    required: [
                      "title",
                      "text",
                      "deliveryStyle",
                      "deliveryCueEn",
                      "pauseAfterMs",
                      "isQuranic",
                    ],
                  },
                },
              },
              required: ["storyTitle", "linguisticNotes", "scenes"],
            },
          },
        }),
      );

      const jsonText = (response.text ?? "{}").trim();
      const parsed = JSON.parse(jsonText);
      res.json(parsed);
    } catch (err) {
      const { status, message, retryAfterSec, quotaType } = formatGeminiError(err);
      res.status(status).json({
        error: message,
        ...(retryAfterSec ? { retryAfterSec } : {}),
        ...(quotaType ? { quotaType } : {}),
      });
    }
  });

  app.post("/api/tts/generate", async (req, res) => {
    try {
      const {
        text,
        voiceName = "Charon",
        narratorStyleEn = "Warm, authoritative Arabic documentary narrator",
        deliveryCueEn = "",
        pacing = "medium",
        isQuranic = false,
      } = req.body as {
        text?: string;
        voiceName?: string;
        narratorStyleEn?: string;
        deliveryCueEn?: string;
        pacing?: "slow" | "medium" | "flowing";
        isQuranic?: boolean;
      };

      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "النص فارغ، لا يمكن توليد الصوت." });
        return;
      }

      const safeVoice = ALLOWED_VOICES.has(voiceName) ? voiceName : "Charon";
      const isArabicText = /[\u0600-\u06FF]/.test(text);

      let stylePrompt: string;
      if (isArabicText) {
        const isCommercial = /\b(commercial|promo|ad|product|brand)\b/i.test(deliveryCueEn);

        if (isCommercial) {
          const adPacingDirective =
            pacing === "slow"
              ? "Confident, polished commercial pacing with crystal-clear pauses on product benefits."
              : "Upbeat, energetic, charismatic commercial rhythm with tight phrasing and captivating forward momentum.";

          stylePrompt = [
            `Magnetic, attractive Arabic TV and social-media commercial voiceover artist: ${narratorStyleEn}.`,
            "Deliver with charismatic warmth, smiling studio confidence, crisp Modern Standard Arabic Tashkeel clarity, and broadcast-quality commercial polish.",
            "Maintain the exact same vocal identity, bright studio presence, and persuasive energy across every line.",
            adPacingDirective,
            deliveryCueEn ? `Commercial shot direction: ${deliveryCueEn}.` : "",
          ]
            .filter(Boolean)
            .join(" ");
        } else {
          const pacingDirective =
            pacing === "slow"
              ? "Measured, unhurried documentary pacing with clear articulation of every Arabic diacritic and thoughtful pauses."
              : pacing === "flowing"
                ? "Engaging, fluent storytelling rhythm with crisp diction and natural dramatic cadence."
                : "Balanced, captivating classical Arabic storytelling cadence with natural pauses at punctuation.";

          const quranDirective = isQuranic
            ? "Recite any Quranic verse in this segment with utmost reverence, classical Tajweed-aware elongation, and exact vowel precision."
            : "Pronounce all Classical Arabic Tashkeel (case endings, shadda, tanween) with studio-grade clarity.";

          stylePrompt = [
            `Consistent single Arabic narrator voice throughout the entire story: ${narratorStyleEn}.`,
            "Maintain the exact same vocal identity, pitch register, and intimate studio microphone warmth across every segment.",
            pacingDirective,
            quranDirective,
            deliveryCueEn ? `Scene emotion: ${deliveryCueEn}.` : "",
          ]
            .filter(Boolean)
            .join(" ");
        }
      } else {
        const englishStyle = narratorStyleEn.replace(/\b(Classical\s+)?Arabic\b/gi, "English");
        const pacingDirective =
          pacing === "slow"
            ? "Measured, unhurried cinematic documentary cadence with deliberate suspenseful pauses at ellipses and em-dashes."
            : pacing === "flowing"
              ? "Crisp, gripping, forward-moving documentary storytelling rhythm with sharp clarity."
              : "Balanced, authoritative prestige-documentary cadence with natural breath pauses and dramatic emphasis.";

        stylePrompt = [
          `Consistent single native English documentary narrator voice throughout the entire film: ${englishStyle}.`,
          "Speak in clean, broadcast-grade American/international documentary English with warm studio proximity, zero foreign accent, and unwavering vocal continuity across every scene.",
          pacingDirective,
          deliveryCueEn ? `Scene vocal direction: ${deliveryCueEn}.` : "",
        ]
          .filter(Boolean)
          .join(" ");
      }

      const ttsAi = getTtsClient();

      const invokeTtsModel = (model: "gemini-3.8-flash-lite-tts" | "gemini-3.8-flash-tts") =>
        withRetry(() =>
          ttsAi.models.generateContent({
            model,
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: text.trim(),
                    speechMetadata: {
                      style: stylePrompt,
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: safeVoice },
                },
              },
            },
          }),
        );

      let response;
      try {
        response = await invokeTtsModel("gemini-3.8-flash-lite-tts");
      } catch (primaryErr: unknown) {
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        const isQuotaOrRateLimit =
          primaryMsg.includes("429") || primaryMsg.includes("RESOURCE_EXHAUSTED");
        if (!isQuotaOrRateLimit) {
          throw primaryErr;
        }
        console.warn("[Gemini TTS] Falling back to gemini-3.8-flash-tts after 429 on lite TTS");
        response = await invokeTtsModel("gemini-3.8-flash-tts");
      }

      const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!inlineData?.data) {
        res.status(502).json({
          error: "لم يُرجع نموذج الصوت بيانات صوتية لهذا المقطع. يرجى إعادة المحاولة.",
        });
        return;
      }

      res.json({
        audioBase64: inlineData.data,
        mimeType: inlineData.mimeType || "audio/wav",
        voiceName: safeVoice,
      });
    } catch (err) {
      const { status, message, retryAfterSec, quotaType } = formatGeminiError(err);
      res.status(status).json({
        error: message,
        ...(retryAfterSec ? { retryAfterSec } : {}),
        ...(quotaType ? { quotaType } : {}),
      });
    }
  });

  const mp4JobsRoot = path.join(os.tmpdir(), "arabic-voice-mp4-jobs");
  const SAFE_SESSION_RE = /^[a-f0-9-]{8,64}$/i;

  async function cleanupMp4JobDir(jobDir: string) {
    try {
      await fsp.rm(jobDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }

  async function pruneStaleMp4Jobs() {
    try {
      await fsp.mkdir(mp4JobsRoot, { recursive: true });
      const entries = await fsp.readdir(mp4JobsRoot, { withFileTypes: true });
      const now = Date.now();
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const dirPath = path.join(mp4JobsRoot, entry.name);
        const stat = await fsp.stat(dirPath);
        if (now - stat.mtimeMs > 30 * 60 * 1000) {
          await cleanupMp4JobDir(dirPath);
        }
      }
    } catch {
      // Ignore prune errors
    }
  }

  app.post("/api/video/mp4/start", async (_req, res) => {
    try {
      await pruneStaleMp4Jobs();
      const sessionId = crypto.randomUUID();
      const jobDir = path.join(mp4JobsRoot, sessionId);
      await fsp.mkdir(jobDir, { recursive: true });
      await fsp.writeFile(path.join(jobDir, "input.bin"), Buffer.alloc(0));
      res.json({ sessionId });
    } catch {
      res.status(500).json({ error: "تعذّر تهيئة جلسة ضغط الفيديو إلى MP4." });
    }
  });

  app.post(
    "/api/video/mp4/:sessionId/chunk",
    express.raw({ type: "application/octet-stream", limit: "8mb" }),
    async (req, res) => {
      const { sessionId } = req.params;
      if (!SAFE_SESSION_RE.test(sessionId)) {
        res.status(400).json({ error: "معرّف جلسة غير صالح." });
        return;
      }
      const jobDir = path.join(mp4JobsRoot, sessionId);
      const inputPath = path.join(jobDir, "input.bin");
      try {
        const chunk = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (chunk.length === 0) {
          res.status(400).json({ error: "الجزء المرفوع فارغ." });
          return;
        }
        const stat = await fsp.stat(inputPath);
        if (stat.size + chunk.length > 512 * 1024 * 1024) {
          await cleanupMp4JobDir(jobDir);
          res.status(413).json({ error: "تجاوز حجم الفيديو الحد الأقصى للتحويل." });
          return;
        }
        await fsp.appendFile(inputPath, chunk);
        res.json({ ok: true, bytes: stat.size + chunk.length });
      } catch {
        res.status(404).json({ error: "جلسة تحويل الفيديو غير موجودة." });
      }
    },
  );

  app.post("/api/video/mp4/:sessionId/transcode", async (req, res) => {
    const { sessionId } = req.params;
    if (!SAFE_SESSION_RE.test(sessionId)) {
      res.status(400).json({ error: "معرّف جلسة غير صالح." });
      return;
    }
    const jobDir = path.join(mp4JobsRoot, sessionId);
    const inputPath = path.join(jobDir, "input.bin");
    const outputPath = path.join(jobDir, "output.mp4");

    try {
      await fsp.access(inputPath);
    } catch {
      res.status(404).json({ error: "ملف الفيديو المؤقت غير موجود." });
      return;
    }

    const {
      qualityPreset = "compact",
      resolution = "720p",
      fps = 24,
      hasAudio = true,
    } = (req.body ?? {}) as {
      qualityPreset?: "compact" | "balanced" | "high";
      resolution?: "480p" | "720p" | "1080p";
      fps?: number;
      hasAudio?: boolean;
    };

    const crf = qualityPreset === "high" ? "21" : qualityPreset === "balanced" ? "25" : "29";
    const maxRateMap: Record<string, Record<string, string>> = {
      compact: { "480p": "550k", "720p": "900k", "1080p": "1500k" },
      balanced: { "480p": "850k", "720p": "1450k", "1080p": "2400k" },
      high: { "480p": "1400k", "720p": "2500k", "1080p": "4200k" },
    };
    const bufMap: Record<string, Record<string, string>> = {
      compact: { "480p": "1100k", "720p": "1800k", "1080p": "3000k" },
      balanced: { "480p": "1700k", "720p": "2900k", "1080p": "4800k" },
      high: { "480p": "2800k", "720p": "5000k", "1080p": "8400k" },
    };
    const safeQuality = qualityPreset in maxRateMap ? qualityPreset : "compact";
    const safeRes = resolution in maxRateMap[safeQuality] ? resolution : "720p";
    const safeFps = fps === 30 ? "30" : "24";
    const audioBitrate = safeQuality === "high" ? "128k" : safeQuality === "balanced" ? "96k" : "80k";

    const ffmpegArgs = [
      "-y",
      "-i",
      inputPath,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      crf,
      "-maxrate",
      maxRateMap[safeQuality][safeRes],
      "-bufsize",
      bufMap[safeQuality][safeRes],
      "-pix_fmt",
      "yuv420p",
      "-r",
      safeFps,
      "-movflags",
      "+faststart",
      ...(hasAudio ? ["-c:a", "aac", "-b:a", audioBitrate, "-ac", "2"] : ["-an"]),
      outputPath,
    ];

    const child = spawn("ffmpeg", ffmpegArgs, { stdio: ["ignore", "ignore", "pipe"] });
    let stderrTail = "";
    child.stderr.on("data", (d: Buffer) => {
      stderrTail = (stderrTail + d.toString("utf8")).slice(-1200);
    });

    let clientClosed = false;
    req.on("close", () => {
      if (!res.writableEnded) {
        clientClosed = true;
        child.kill("SIGKILL");
      }
    });

    child.on("error", async () => {
      await cleanupMp4JobDir(jobDir);
      if (!res.headersSent) {
        res.status(500).json({ error: "تعذّر تشغيل محوّل MP4 على الخادم." });
      }
    });

    child.on("close", async (code) => {
      if (clientClosed) {
        await cleanupMp4JobDir(jobDir);
        return;
      }
      if (code !== 0) {
        console.warn("[FFmpeg MP4 Error]", stderrTail);
        await cleanupMp4JobDir(jobDir);
        if (!res.headersSent) {
          res.status(500).json({ error: "تعذّر ضغط الفيديو بصيغة MP4." });
        }
        return;
      }
      try {
        const stat = await fsp.stat(outputPath);
        res.setHeader("Content-Type", "video/mp4");
        res.setHeader("Content-Length", String(stat.size));
        const stream = fs.createReadStream(outputPath);
        stream.on("end", () => {
          void cleanupMp4JobDir(jobDir);
        });
        stream.on("error", () => {
          void cleanupMp4JobDir(jobDir);
          if (!res.headersSent) res.status(500).end();
        });
        stream.pipe(res);
      } catch {
        await cleanupMp4JobDir(jobDir);
        if (!res.headersSent) {
          res.status(500).json({ error: "فشل إرسال ملف MP4 المضغوط." });
        }
      }
    });
  });

  app.post(
    "/api/audio/to-mp3",
    express.raw({ type: "audio/wav", limit: "28mb" }),
    (req, res) => {
      const wavBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (wavBuffer.length < 44) {
        res.status(400).json({ error: "ملف الصوت غير صالح لتحويله إلى MP3." });
        return;
      }

      const rawBitrate = Number(req.query.bitrate ?? 96);
      const safeBitrate =
        rawBitrate === 64 || rawBitrate === 128 ? rawBitrate : 96;

      const child = spawn(
        "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "wav",
          "-i",
          "pipe:0",
          "-vn",
          "-c:a",
          "libmp3lame",
          "-b:a",
          `${safeBitrate}k`,
          "-ac",
          "1",
          "-f",
          "mp3",
          "pipe:1",
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
      );

      const mp3Chunks: Buffer[] = [];
      let stderrTail = "";

      child.stdout.on("data", (chunk: Buffer) => {
        mp3Chunks.push(chunk);
      });
      child.stderr.on("data", (d: Buffer) => {
        stderrTail = (stderrTail + d.toString("utf8")).slice(-800);
      });
      child.on("error", () => {
        if (!res.headersSent) {
          res.status(500).json({ error: "تعذّر تشغيل محوّل MP3 على الخادم." });
        }
      });
      child.on("close", (code) => {
        if (code !== 0) {
          console.warn("[FFmpeg MP3 Error]", stderrTail);
          if (!res.headersSent) {
            res.status(500).json({ error: "تعذّر تحويل الصوت إلى صيغة MP3." });
          }
          return;
        }
        const out = Buffer.concat(mp3Chunks);
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", String(out.length));
        res.send(out);
      });

      child.stdin.on("error", () => {
        // Ignore EPIPE if child exited early
      });
      child.stdin.end(wavBuffer);
    },
  );

  app.post("/api/audio/mp3/:sessionId/transcode", async (req, res) => {
    const { sessionId } = req.params;
    if (!SAFE_SESSION_RE.test(sessionId)) {
      res.status(400).json({ error: "معرّف جلسة غير صالح." });
      return;
    }
    const jobDir = path.join(mp4JobsRoot, sessionId);
    const inputPath = path.join(jobDir, "input.bin");
    const outputPath = path.join(jobDir, "output.mp3");

    try {
      await fsp.access(inputPath);
    } catch {
      res.status(404).json({ error: "ملف الصوت المؤقت غير موجود." });
      return;
    }

    const rawBitrate = Number((req.body ?? {}).bitrate ?? 96);
    const safeBitrate =
      rawBitrate === 64 || rawBitrate === 128 ? rawBitrate : 96;

    const child = spawn(
      "ffmpeg",
      [
        "-y",
        "-f",
        "wav",
        "-i",
        inputPath,
        "-vn",
        "-c:a",
        "libmp3lame",
        "-b:a",
        `${safeBitrate}k`,
        "-ac",
        "1",
        outputPath,
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );

    let stderrTail = "";
    child.stderr.on("data", (d: Buffer) => {
      stderrTail = (stderrTail + d.toString("utf8")).slice(-800);
    });

    child.on("error", async () => {
      await cleanupMp4JobDir(jobDir);
      if (!res.headersSent) {
        res.status(500).json({ error: "تعذّر تشغيل محوّل MP3 على الخادم." });
      }
    });

    child.on("close", async (code) => {
      if (code !== 0) {
        console.warn("[FFmpeg Chunked MP3 Error]", stderrTail);
        await cleanupMp4JobDir(jobDir);
        if (!res.headersSent) {
          res.status(500).json({ error: "تعذّر تحويل الصوت إلى MP3." });
        }
        return;
      }
      try {
        const stat = await fsp.stat(outputPath);
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", String(stat.size));
        const stream = fs.createReadStream(outputPath);
        stream.on("end", () => {
          void cleanupMp4JobDir(jobDir);
        });
        stream.on("error", () => {
          void cleanupMp4JobDir(jobDir);
          if (!res.headersSent) res.status(500).end();
        });
        stream.pipe(res);
      } catch {
        await cleanupMp4JobDir(jobDir);
        if (!res.headersSent) {
          res.status(500).json({ error: "فشل إرسال ملف MP3." });
        }
      }
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

createApp();
