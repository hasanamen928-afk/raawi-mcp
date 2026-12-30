import type { MusicMood } from "../types/narration";

const MOOD_FREQS: Record<
  Exclude<MusicMood, "none">,
  { rootHz: number; fifthHz: number; thirdHz: number; pulseSec: number; filterHz: number }
> = {
  "space-drone": {
    rootHz: 55, // A1
    fifthHz: 82.41, // E2
    thirdHz: 130.81, // C3
    pulseSec: 3.2,
    filterHz: 460,
  },
  "epic-pulse": {
    rootHz: 65.41, // C2
    fifthHz: 98.0, // G2
    thirdHz: 155.56, // Eb3
    pulseSec: 1.5,
    filterHz: 680,
  },
  "warm-reflection": {
    rootHz: 73.42, // D2
    fifthHz: 110.0, // A2
    thirdHz: 185.0, // F#3
    pulseSec: 2.6,
    filterHz: 540,
  },
  "deep-mystery": {
    rootHz: 58.27, // Bb1
    fifthHz: 87.31, // F2
    thirdHz: 138.59, // Db3
    pulseSec: 2.2,
    filterHz: 490,
  },
};

function createNoiseBuffer(ctx: BaseAudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function scheduleWhoosh(
  ctx: BaseAudioContext,
  destination: AudioNode,
  noiseBuffer: AudioBuffer,
  atTimeSec: number,
  isMajorSceneCut: boolean,
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = isMajorSceneCut ? 2.4 : 3.2;
  filter.frequency.setValueAtTime(160, atTimeSec);
  filter.frequency.exponentialRampToValueAtTime(isMajorSceneCut ? 950 : 620, atTimeSec + 0.16);
  filter.frequency.exponentialRampToValueAtTime(140, atTimeSec + 0.42);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, atTimeSec);
  gain.gain.linearRampToValueAtTime(isMajorSceneCut ? 0.18 : 0.09, atTimeSec + 0.14);
  gain.gain.exponentialRampToValueAtTime(0.0001, atTimeSec + 0.44);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  src.start(atTimeSec);
  src.stop(atTimeSec + 0.46);

  if (isMajorSceneCut) {
    // Soft cinematic sub-boom on scene transition
    const subOsc = ctx.createOscillator();
    subOsc.type = "sine";
    subOsc.frequency.setValueAtTime(92, atTimeSec + 0.04);
    subOsc.frequency.exponentialRampToValueAtTime(38, atTimeSec + 0.42);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, atTimeSec);
    subGain.gain.linearRampToValueAtTime(0.22, atTimeSec + 0.08);
    subGain.gain.exponentialRampToValueAtTime(0.0001, atTimeSec + 0.55);

    subOsc.connect(subGain);
    subGain.connect(destination);
    subOsc.start(atTimeSec);
    subOsc.stop(atTimeSec + 0.58);
  }
}

export async function renderMixedAudioBuffer(options: {
  targetAudioCtx: AudioContext;
  narrationWavBytes: Uint8Array | null;
  totalDurationSec: number;
  musicMood: MusicMood;
  musicVolume: number;
  narrationVolume: number;
  sfxEnabled: boolean;
  cutTimestamps: Array<{ timeSec: number; isSceneStart: boolean }>;
}): Promise<AudioBuffer | null> {
  const {
    targetAudioCtx,
    narrationWavBytes,
    totalDurationSec,
    musicMood,
    musicVolume,
    narrationVolume,
    sfxEnabled,
    cutTimestamps,
  } = options;

  const hasNarration = Boolean(narrationWavBytes && narrationWavBytes.byteLength > 44);
  const hasMusic = musicMood !== "none" && musicVolume > 0.01;
  const hasSfx = sfxEnabled && cutTimestamps.length > 0;

  if (!hasNarration && !hasMusic && !hasSfx) {
    return null;
  }

  let decodedNarration: AudioBuffer | null = null;
  if (hasNarration && narrationWavBytes) {
    decodedNarration = await targetAudioCtx.decodeAudioData(
      narrationWavBytes.buffer.slice(0) as ArrayBuffer,
    );
  }

  const sampleRate =
    targetAudioCtx.sampleRate >= 44100 ? targetAudioCtx.sampleRate : 48000;
  const durationSec = Math.max(
    totalDurationSec,
    decodedNarration?.duration ?? 0,
    0.5,
  );
  const frameCount = Math.ceil(durationSec * sampleRate);

  const offline = new OfflineAudioContext(2, frameCount, sampleRate);

  // Master compressor to keep narration + music + SFX smooth without clipping
  const masterComp = offline.createDynamicsCompressor();
  masterComp.threshold.value = -12;
  masterComp.knee.value = 18;
  masterComp.ratio.value = 3;
  masterComp.attack.value = 0.01;
  masterComp.release.value = 0.2;
  masterComp.connect(offline.destination);

  // 1. Voiceover narration track
  if (decodedNarration) {
    const voiceSrc = offline.createBufferSource();
    voiceSrc.buffer = decodedNarration;
    const voiceGain = offline.createGain();
    voiceGain.gain.value = Math.max(0, Math.min(1.5, narrationVolume));
    voiceSrc.connect(voiceGain);
    voiceGain.connect(masterComp);
    voiceSrc.start(0);
  }

  // 2. Procedural Documentary Ambient Bed
  if (hasMusic) {
    const spec = MOOD_FREQS[musicMood];
    const musicBus = offline.createGain();
    // Auto-duck slightly when narration exists so voice stays crystal clear
    const baseLevel = hasNarration ? musicVolume * 0.42 : musicVolume * 0.72;
    musicBus.gain.setValueAtTime(0.0001, 0);
    musicBus.gain.linearRampToValueAtTime(baseLevel, Math.min(1.6, durationSec * 0.25));
    if (durationSec > 2.2) {
      musicBus.gain.setValueAtTime(baseLevel, durationSec - 1.5);
    }
    musicBus.gain.linearRampToValueAtTime(0.0001, durationSec);

    const lowpass = offline.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = spec.filterHz;
    lowpass.Q.value = 1.2;

    // Gentle LFO breathing on the filter cutoff
    const lfo = offline.createOscillator();
    lfo.frequency.value = 1 / spec.pulseSec;
    const lfoGain = offline.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain);
    lfoGain.connect(lowpass.frequency);
    lfo.start(0);
    lfo.stop(durationSec);

    lowpass.connect(musicBus);
    musicBus.connect(masterComp);

    const voices: Array<{ freq: number; type: OscillatorType; level: number }> = [
      { freq: spec.rootHz, type: "sine", level: 0.48 },
      { freq: spec.fifthHz, type: "triangle", level: 0.26 },
      { freq: spec.thirdHz, type: "sine", level: 0.18 },
      { freq: spec.rootHz * 2, type: "triangle", level: 0.12 },
    ];

    voices.forEach((v) => {
      const osc = offline.createOscillator();
      osc.type = v.type;
      osc.frequency.value = v.freq;
      const g = offline.createGain();
      g.gain.value = v.level;
      osc.connect(g);
      g.connect(lowpass);
      osc.start(0);
      osc.stop(durationSec);
    });

    // Subtle documentary pulse notes on epic-pulse / deep-mystery
    if (musicMood === "epic-pulse" || musicMood === "deep-mystery") {
      const step = spec.pulseSec;
      for (let t = 0.2; t < durationSec - 0.6; t += step) {
        const pulseOsc = offline.createOscillator();
        pulseOsc.type = "triangle";
        pulseOsc.frequency.setValueAtTime(spec.rootHz * 2, t);
        const pulseGain = offline.createGain();
        pulseGain.gain.setValueAtTime(0.0001, t);
        pulseGain.gain.linearRampToValueAtTime(0.22, t + 0.05);
        pulseGain.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(step * 0.85, 1.1));
        pulseOsc.connect(pulseGain);
        pulseGain.connect(lowpass);
        pulseOsc.start(t);
        pulseOsc.stop(t + step);
      }
    }
  }

  // 3. Shot & Scene Transition Whoosh/Sub SFX
  if (hasSfx) {
    const noiseBuf = createNoiseBuffer(offline, 0.5);
    const sfxBus = offline.createGain();
    sfxBus.gain.value = 0.65;
    sfxBus.connect(masterComp);

    for (const cut of cutTimestamps) {
      if (cut.timeSec > 0.25 && cut.timeSec < durationSec - 0.5) {
        scheduleWhoosh(
          offline,
          sfxBus,
          noiseBuf,
          Math.max(0, cut.timeSec - 0.16),
          cut.isSceneStart,
        );
      }
    }
  }

  return offline.startRendering();
}

export interface LivePreviewSynth {
  update: (mood: MusicMood, volume: number) => void;
  stop: () => void;
}

export function startLiveMusicPreview(
  initialMood: MusicMood,
  initialVolume: number,
): LivePreviewSynth | null {
  if (initialMood === "none" || initialVolume <= 0.01) return null;
  try {
    const ctx = new AudioContext();
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const spec = MOOD_FREQS[initialMood];
    const masterGain = ctx.createGain();
    masterGain.gain.value = initialVolume * 0.35;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = spec.filterHz;
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    const oscs: OscillatorNode[] = [];
    const freqs = [spec.rootHz, spec.fifthHz, spec.thirdHz];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 1 ? "triangle" : "sine";
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = idx === 0 ? 0.5 : 0.24;
      osc.connect(g);
      g.connect(filter);
      osc.start();
      oscs.push(osc);
    });

    return {
      update(mood: MusicMood, volume: number) {
        if (mood === "none") {
          masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
          return;
        }
        const nextSpec = MOOD_FREQS[mood];
        masterGain.gain.setTargetAtTime(volume * 0.35, ctx.currentTime, 0.08);
        filter.frequency.setTargetAtTime(nextSpec.filterHz, ctx.currentTime, 0.15);
        oscs[0]?.frequency.setTargetAtTime(nextSpec.rootHz, ctx.currentTime, 0.15);
        oscs[1]?.frequency.setTargetAtTime(nextSpec.fifthHz, ctx.currentTime, 0.15);
        oscs[2]?.frequency.setTargetAtTime(nextSpec.thirdHz, ctx.currentTime, 0.15);
      },
      stop() {
        oscs.forEach((o) => {
          try {
            o.stop();
          } catch {
            // ignore
          }
        });
        void ctx.close();
      },
    };
  } catch {
    return null;
  }
}
