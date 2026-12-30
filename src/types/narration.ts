export type VoiceId = "Charon" | "Fenrir" | "Kore" | "Puck" | "Zephyr";

export type DeliveryStyle =
  | "suspense"
  | "calm"
  | "dramatic"
  | "sorrow"
  | "serene"
  | "quranic"
  | "wisdom";

export type PacingPreset = "slow" | "medium" | "flowing";

export interface NarratorVoiceProfile {
  id: VoiceId;
  arabicName: string;
  roleLabel: string;
  timbre: string;
  bestFor: string;
  stylePromptEn: string;
  sampleText: string;
}

export type VideoAspectRatio = "16:9" | "9:16";

export type VideoResolution = "480p" | "720p" | "1080p";

export type VideoQualityPreset = "compact" | "balanced" | "high";

export type ShotVisualType =
  | "orbital-wide"
  | "gravity-well"
  | "black-hole"
  | "earth-closeup"
  | "lunar-eclipse"
  | "ocean-surge"
  | "city-skyline"
  | "forest-life"
  | "human-silhouette"
  | "heart-pulse"
  | "heritage-arch"
  | "desert-night"
  | "abstract-pulse"
  | "split-comparison"
  | "clock-timeline"
  | "atmosphere-layers"
  | "micro-particles"
  | "horizon-sunset"
  | "deep-well-cave"
  | "throne-palace"
  | "starburst-nova"
  | "fire-embers"
  | "tank-silhouette"
  | "binoculars-recon"
  | "radar-radio"
  | "sound-speakers"
  | "tactical-map"
  | "classified-dossier"
  | "medieval-cobblestone"
  | "dancing-plague-crowd"
  | "ergot-rye-spores"
  | "mind-fracture"
  | "molasses-tank"
  | "dark-tsunami"
  | "blueprint-stress"
  | "gavel-courthouse"
  | "vacuum-suction-vortex"
  | "wet-dry-waves"
  | "hepa-filter-wheels"
  | "warranty-badge-cta"
  | "exoplanet-telescope"
  | "magnetic-shield"
  | "archipelago-seas"
  | "aircraft-carrier-deck"
  | "bomber-night-flight"
  | "naval-patrol-sea"
  | "ghost-galleon-sea"
  | "ship-cargo-pump"
  | "compass-logbook";

export type ShotDensity = "dense" | "balanced" | "cinematic";

export type CameraMotion =
  | "zoom-in"
  | "zoom-out"
  | "pan-left"
  | "pan-right"
  | "drift-up"
  | "shake-impact";

export type ShotTransition =
  | "crossfade"
  | "dip-black"
  | "whip-pan"
  | "zoom-flash"
  | "wipe-rtl";

export type ColorGradePreset =
  | "cinematic-teal"
  | "solar-amber"
  | "deep-cosmos"
  | "crimson-tension"
  | "warm-heritage"
  | "noir-mono";

export type MusicMood =
  | "none"
  | "space-drone"
  | "epic-pulse"
  | "warm-reflection"
  | "deep-mystery";

export type SubtitleStyle =
  | "classic-scrim"
  | "karaoke-highlight"
  | "kinetic-minimal";

export interface VideoShot {
  id: string;
  title: string;
  beatText?: string;
  visualType: ShotVisualType;
  cameraMotion: CameraMotion;
  transitionIn: ShotTransition;
  colorGrade: ColorGradePreset;
  durationWeight: number;
  overlayTitle?: string;
  customImageDataUrl?: string;
}

export interface VideoEditConfig {
  aspectRatio: VideoAspectRatio;
  resolution: VideoResolution;
  qualityPreset: VideoQualityPreset;
  shotDensity: ShotDensity;
  showSubtitles: boolean;
  subtitleStyle: SubtitleStyle;
  showTitleCards: boolean;
  showWaveform: boolean;
  musicMood: MusicMood;
  musicVolume: number;
  narrationVolume: number;
  sfxEnabled: boolean;
  filmGrain: boolean;
  vignetteStrength: number;
}

export interface StoryScene {
  id: string;
  title: string;
  text: string;
  deliveryStyle: DeliveryStyle;
  deliveryCueEn: string;
  pauseAfterMs: number;
  isQuranic: boolean;
  quranReference?: string;
  customImageDataUrl?: string;
  shots?: VideoShot[];
}

export interface GeneratedClip {
  sceneId: string;
  voiceId: VoiceId;
  audioBase64: string;
  durationSec: number;
  createdAt: number;
  textSnapshot?: string;
}

export interface SavedNarratorTake {
  id: string;
  voiceId: VoiceId;
  voiceNameAr: string;
  pacing: PacingPreset;
  storyTitle: string;
  createdAt: number;
  scenes: StoryScene[];
  clipsBySceneId: Record<string, GeneratedClip>;
}
