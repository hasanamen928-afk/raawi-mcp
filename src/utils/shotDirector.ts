import type {
  CameraMotion,
  ColorGradePreset,
  MusicMood,
  ShotDensity,
  ShotTransition,
  ShotVisualType,
  StoryScene,
  SubtitleStyle,
  VideoEditConfig,
  VideoQualityPreset,
  VideoShot,
} from "../types/narration";

export const DEFAULT_VIDEO_EDIT_CONFIG: VideoEditConfig = {
  aspectRatio: "16:9",
  resolution: "720p",
  qualityPreset: "compact",
  shotDensity: "dense",
  showSubtitles: true,
  subtitleStyle: "karaoke-highlight",
  showTitleCards: true,
  showWaveform: true,
  musicMood: "epic-pulse",
  musicVolume: 0.24,
  narrationVolume: 1.0,
  sfxEnabled: true,
  filmGrain: true,
  vignetteStrength: 0.55,
};

export const SHOT_DENSITY_LABELS: Record<ShotDensity, string> = {
  dense: "لقطات مكثّفة (كل ٣–٤ ثوانٍ)",
  balanced: "لقطات متوازنة (كل ٥–٦ ثوانٍ)",
  cinematic: "لقطات ممتدّة (كل ٨–١٠ ثوانٍ)",
};

export const VIDEO_QUALITY_LABELS: Record<VideoQualityPreset, string> = {
  compact: "MP4 مضغوط (حجم أصغر)",
  balanced: "MP4 متوازن (جودة وحجم)",
  high: "MP4 جودة عالية",
};

export const SHOT_VISUAL_LABELS: Record<
  ShotVisualType,
  { label: string; short: string; accentHex: string }
> = {
  "orbital-wide": { label: "لقطة مدارية شاملة للكواكب", short: "مدار", accentHex: "#38BDF8" },
  "gravity-well": { label: "شبكة الجاذبية وتشوه الزمكان", short: "جاذبية", accentHex: "#0EA5E9" },
  "black-hole": { label: "ثقب أسود وقرص التراكم", short: "ثقب أسود", accentHex: "#F97316" },
  "earth-closeup": { label: "لقطة قريبة لأفق الأرض والشفق", short: "الأرض", accentHex: "#2563EB" },
  "lunar-eclipse": { label: "القمر والفوهات والمدار", short: "القمر", accentHex: "#E2E8F0" },
  "ocean-surge": { label: "أمواج ومحيطات هائجة", short: "محيطات", accentHex: "#06B6D4" },
  "city-skyline": { label: "أبراج ومدن تحت الضغط", short: "مدن", accentHex: "#F59E0B" },
  "forest-life": { label: "غابات وطبيعة حيوية", short: "طبيعة", accentHex: "#10B981" },
  "human-silhouette": { label: "جسم الإنسان ومقياس الثقل", short: "الجسم", accentHex: "#F43F5E" },
  "heart-pulse": { label: "نبض القلب والشرايين", short: "القلب", accentHex: "#FB7185" },
  "heritage-arch": { label: "أقواس تاريخية وأعمدة نور", short: "تاريخي", accentHex: "#D97706" },
  "desert-night": { label: "صحراء ومجرة ليلية", short: "صحراء", accentHex: "#8B5CF6" },
  "abstract-pulse": { label: "حلقات طاقة وموجات تردد", short: "تردد", accentHex: "#14B8A6" },
  "split-comparison": { label: "مقارنة بصرية ومؤشر قياس", short: "مقارنة", accentHex: "#EC4899" },
  "clock-timeline": { label: "ساعة زمنية وتسارع الوقت", short: "زمن", accentHex: "#6366F1" },
  "atmosphere-layers": { label: "طبقات الغلاف الجوي والرياح", short: "غلاف جوي", accentHex: "#0284C7" },
  "micro-particles": { label: "لقطة مجهرية للذرات والطاقة", short: "مجهري", accentHex: "#A855F7" },
  "horizon-sunset": { label: "أفق الشمس والانعكاسات الضوئية", short: "أفق", accentHex: "#FB923C" },
  "deep-well-cave": { label: "بئر عميق وشعاع نور متسلل", short: "بئر ونفق", accentHex: "#FBBF24" },
  "throne-palace": { label: "بهو قصر وأعمدة مهيبة", short: "قصر وعرش", accentHex: "#EAB308" },
  "starburst-nova": { label: "انفجار نجمي وموجة صدمة", short: "صدمة كونية", accentHex: "#EF4444" },
  "fire-embers": { label: "نار وألسنة لهب وشرارات", short: "نار ولهب", accentHex: "#F97316" },
  "tank-silhouette": { label: "دبابات شبحية وتمويه ميداني", short: "دبابات", accentHex: "#84CC16" },
  "binoculars-recon": { label: "منظار استطلاع وضباب الحدود", short: "استطلاع", accentHex: "#38BDF8" },
  "radar-radio": { label: "إشارات لاسلكية وموجات تشفير", short: "لاسلكي", accentHex: "#22D3EE" },
  "sound-speakers": { label: "مكبرات صوت عملاقة وموجات ضجيج", short: "مكبرات", accentHex: "#F59E0B" },
  "tactical-map": { label: "خريطة عسكرية ومسار نهر الراين", short: "خريطة", accentHex: "#10B981" },
  "classified-dossier": { label: "ملف وسجلات تاريخية موثقة", short: "سجلات", accentHex: "#EF4444" },
  "medieval-cobblestone": { label: "أزقة ستراسبورغ الحجرية (١٥١٨)", short: "أزقة ١٥١٨", accentHex: "#F59E0B" },
  "dancing-plague-crowd": { label: "طاعون الرقص وجموع الساحات", short: "رقص جماعي", accentHex: "#FB7185" },
  "ergot-rye-spores": { label: "فطر الإرغوت وحبوب الشيلم", short: "فطر الإرغوت", accentHex: "#A855F7" },
  "mind-fracture": { label: "صدمة العقل والهستيريا الجماعية", short: "صدمة العقل", accentHex: "#F43F5E" },
  "molasses-tank": { label: "خزان الدبس العملاق وإجهاد الفولاذ", short: "خزان ١٩١٩", accentHex: "#D97706" },
  "dark-tsunami": { label: "تسونامي الدبس الأسود والدمار", short: "موجة الدبس", accentHex: "#F59E0B" },
  "blueprint-stress": { label: "مخططات هندسية وفحص الضغط", short: "مخطط هندسي", accentHex: "#38BDF8" },
  "gavel-courthouse": { label: "المحكمة الفيدرالية وقوانين السلامة", short: "قضاء وقانون", accentHex: "#EAB308" },
  "vacuum-suction-vortex": { label: "قوة الشفط الإعصارية وتنظيف المنزل", short: "شفط فائق", accentHex: "#38BDF8" },
  "wet-dry-waves": { label: "تقنية التنظيف الجاف والمبلل", short: "جاف ومبلل", accentHex: "#06B6D4" },
  "hepa-filter-wheels": { label: "فلتر متطور وعجلات حركة انسيابية", short: "فلتر وعجلات", accentHex: "#10B981" },
  "warranty-badge-cta": { label: "شعار الضمان الذهبي (سنة كاملة)", short: "ضمان سنة", accentHex: "#F59E0B" },
  "exoplanet-telescope": { label: "تلسكوب فضائي ورصد الكواكب الخارجية", short: "تلسكوب رصد", accentHex: "#F59E0B" },
  "magnetic-shield": { label: "المجال المغناطيسي والحماية من الإشعاع", short: "درع مغناطيسي", accentHex: "#22D3EE" },
  "archipelago-seas": { label: "مياه ضحلة وجزر وأنظمة بيئية متنوعة", short: "جزر ومياه", accentHex: "#10B981" },
  "aircraft-carrier-deck": { label: "حاملة الطائرات هورنيت وإقلاع القاذفات", short: "حاملة طائرات", accentHex: "#38BDF8" },
  "bomber-night-flight": { label: "تحليق قاذفات B-25 الليلي ونفاد الوقود", short: "قاذفات ليلية", accentHex: "#F59E0B" },
  "naval-patrol-sea": { label: "زورق الدورية الياباني وإشارات الرصد البحري", short: "رصد بحري", accentHex: "#EF4444" },
  "ghost-galleon-sea": { label: "سفينة شبحية بأشرعة مرفوعة في المحيط", short: "السفينة الشبحية", accentHex: "#38BDF8" },
  "ship-cargo-pump": { label: "عنبر البراميل والمضخة المفككة", short: "العنبر والمضخة", accentHex: "#F59E0B" },
  "compass-logbook": { label: "بوصلة الملاحة وأوراق السجل المفقود", short: "الملاحة والسجل", accentHex: "#EAB308" },
};

export const CAMERA_MOTION_LABELS: Record<CameraMotion, string> = {
  "zoom-in": "تقريب تدريجي (Zoom In)",
  "zoom-out": "تبعيد تدريجي (Zoom Out)",
  "pan-left": "تحريك أفقي يسارًا",
  "pan-right": "تحريك أفقي يمينًا",
  "drift-up": "ارتفاع سينمائي بطيء",
  "shake-impact": "اهتزاز درامي (تأثير صدمة)",
};

export const SHOT_TRANSITION_LABELS: Record<ShotTransition, string> = {
  crossfade: "مزج ناعم (Crossfade)",
  "whip-pan": "انتقال سريع جانبي (Whip Pan)",
  "wipe-rtl": "مسح وثائقي (Wipe)",
  "zoom-flash": "وميض وانتقال قاطع (Flash Cut)",
  "dip-black": "تلاشي عبر السواد (Dip Black)",
};

export const COLOR_GRADE_LABELS: Record<ColorGradePreset, string> = {
  "cinematic-teal": "سينمائي تيل (وثائقي علمي)",
  "deep-cosmos": "أزرق كوني عميق",
  "crimson-tension": "قرمزي تشويقي (خطر وتوتر)",
  "solar-amber": "كهرماني درامي (طاقة وحرارة)",
  "warm-heritage": "ذهبي تراثي دافئ",
  "noir-mono": "تباين داكن (أحادي درامي)",
};

export const MUSIC_MOOD_LABELS: Record<MusicMood, string> = {
  "epic-pulse": "نبض وثائقي مشوّق (Epic Pulse)",
  "space-drone": "عمق فضائي هادئ (Cosmic Drone)",
  "deep-mystery": "غموض وتصاعد درامي (Mystery)",
  "warm-reflection": "تأمل تاريخي وهادئ (Reflective)",
  none: "بدون موسيقى خلفية",
};

export const SUBTITLE_STYLE_LABELS: Record<SubtitleStyle, string> = {
  "karaoke-highlight": "تمييز متزامن للعبارات (تفاعلي)",
  "classic-scrim": "صندوق ترجمة وثائقي كلاسيكي",
  "kinetic-minimal": "ترجمة سينمائية عريضة بظل ناعم",
};

function stripDiacritics(str: string): string {
  return str.replace(/[\u064B-\u065F\u0670]/g, "");
}

// Semantically compatible fallback neighbors: ONLY switch to an on-topic visual when avoiding consecutive repeats
const SEMANTIC_NEIGHBORS: Record<ShotVisualType, ShotVisualType[]> = {
  "human-silhouette": ["heart-pulse", "split-comparison", "gravity-well"],
  "heart-pulse": ["human-silhouette", "micro-particles", "abstract-pulse"],
  "gravity-well": ["earth-closeup", "split-comparison", "orbital-wide"],
  "earth-closeup": ["atmosphere-layers", "orbital-wide", "horizon-sunset"],
  "atmosphere-layers": ["earth-closeup", "horizon-sunset", "ocean-surge"],
  "lunar-eclipse": ["orbital-wide", "ocean-surge", "desert-night"],
  "ocean-surge": ["atmosphere-layers", "tactical-map", "earth-closeup"],
  "city-skyline": ["split-comparison", "classified-dossier", "atmosphere-layers"],
  "forest-life": ["horizon-sunset", "atmosphere-layers", "tank-silhouette"],
  "black-hole": ["starburst-nova", "orbital-wide", "gravity-well"],
  "orbital-wide": ["earth-closeup", "lunar-eclipse", "starburst-nova"],
  "starburst-nova": ["black-hole", "fire-embers", "abstract-pulse"],
  "fire-embers": ["deep-well-cave", "starburst-nova", "horizon-sunset"],
  "deep-well-cave": ["heritage-arch", "desert-night", "fire-embers"],
  "throne-palace": ["heritage-arch", "clock-timeline", "horizon-sunset"],
  "heritage-arch": ["throne-palace", "desert-night", "deep-well-cave"],
  "desert-night": ["horizon-sunset", "heritage-arch", "orbital-wide"],
  "horizon-sunset": ["earth-closeup", "desert-night", "atmosphere-layers"],
  "clock-timeline": ["classified-dossier", "split-comparison", "abstract-pulse"],
  "split-comparison": ["gravity-well", "human-silhouette", "clock-timeline"],
  "micro-particles": ["abstract-pulse", "atmosphere-layers", "orbital-wide"],
  "abstract-pulse": ["micro-particles", "radar-radio", "clock-timeline"],
  "tank-silhouette": ["binoculars-recon", "tactical-map", "sound-speakers"],
  "binoculars-recon": ["atmosphere-layers", "tactical-map", "radar-radio"],
  "radar-radio": ["sound-speakers", "tactical-map", "classified-dossier"],
  "sound-speakers": ["radar-radio", "abstract-pulse", "tank-silhouette"],
  "tactical-map": ["binoculars-recon", "radar-radio", "clock-timeline"],
  "classified-dossier": ["clock-timeline", "tactical-map", "city-skyline"],
  "medieval-cobblestone": ["heritage-arch", "dancing-plague-crowd", "horizon-sunset"],
  "dancing-plague-crowd": ["human-silhouette", "medieval-cobblestone", "mind-fracture"],
  "ergot-rye-spores": ["micro-particles", "forest-life", "mind-fracture"],
  "mind-fracture": ["human-silhouette", "starburst-nova", "heart-pulse"],
  "molasses-tank": ["blueprint-stress", "dark-tsunami", "fire-embers"],
  "dark-tsunami": ["ocean-surge", "city-skyline", "starburst-nova"],
  "blueprint-stress": ["molasses-tank", "split-comparison", "classified-dossier"],
  "gavel-courthouse": ["heritage-arch", "classified-dossier", "blueprint-stress"],
  "vacuum-suction-vortex": ["wet-dry-waves", "hepa-filter-wheels", "starburst-nova"],
  "wet-dry-waves": ["vacuum-suction-vortex", "hepa-filter-wheels", "ocean-surge"],
  "hepa-filter-wheels": ["vacuum-suction-vortex", "wet-dry-waves", "abstract-pulse"],
  "warranty-badge-cta": ["starburst-nova", "vacuum-suction-vortex", "horizon-sunset"],
  "exoplanet-telescope": ["orbital-wide", "radar-radio", "split-comparison"],
  "magnetic-shield": ["atmosphere-layers", "earth-closeup", "micro-particles"],
  "archipelago-seas": ["ocean-surge", "forest-life", "earth-closeup"],
  "aircraft-carrier-deck": ["bomber-night-flight", "naval-patrol-sea", "tactical-map"],
  "bomber-night-flight": ["aircraft-carrier-deck", "atmosphere-layers", "tactical-map"],
  "naval-patrol-sea": ["radar-radio", "ocean-surge", "tactical-map"],
  "ghost-galleon-sea": ["ocean-surge", "compass-logbook", "atmosphere-layers"],
  "ship-cargo-pump": ["ghost-galleon-sea", "classified-dossier", "compass-logbook"],
  "compass-logbook": ["classified-dossier", "tactical-map", "ghost-galleon-sea"],
};

function classifyBeatVisual(
  beatText: string,
  storyTitle: string,
  scene: StoryScene,
): { visualType: ShotVisualType; colorGrade: ColorGradePreset } {
  const cleanAll = stripDiacritics(`${storyTitle} ${scene.title} ${beatText}`);
  const cleanBeat = stripDiacritics(beatText);
  const cleanSceneTitle = stripDiacritics(scene.title);

  // 0. English-language documentary beat classification (WWII / science / history / espionage)
  const isArabicBeat = /[\u0600-\u06FF]/.test(beatText);
  if (!isArabicBeat) {
    const b = beatText.toLowerCase();
    const st = scene.title.toLowerCase();

    if (/\b(court|trial|legal|lawsuit|liability|witnesses|experts|damages|ruling|safety laws|laws|anarchists|victims' families|court hearings)\b/.test(b)) {
      return { visualType: "gavel-courthouse", colorGrade: "warm-heritage" };
    }
    if (/\b(blueprint|blueprints|architect|structural engineer|engineers|licensed engineers|specifications|stress tests|testing standards|half as thick|defective|treasurer|steel plates|pressure|expand)\b/.test(b)) {
      return { visualType: "blueprint-stress", colorGrade: "cinematic-teal" };
    }
    if (/\b(tsunami|25 feet|35 miles per hour|black wave|dark lake|surged outward|elevated railway|girders|wagons|wooden houses|foundations|boston harbor|stained brown|sank|sticky liquid|dense mass|thickened)\b/.test(b)) {
      return { visualType: "dark-tsunami", colorGrade: "solar-amber" };
    }
    if (/\b(molasses|storage tank|giant tank|tank|50 feet|two million gallons|rivets|seams|leaks|leaking|sweet drips|painted brown|oozing|pumped|groaned|rattled|purity distilling)\b/.test(b)) {
      return { visualType: "molasses-tank", colorGrade: "solar-amber" };
    }
    if (/\b(ergot|fungus|rye|grain|damp seasons)\b/.test(b)) {
      return { visualType: "ergot-rye-spores", colorGrade: "deep-cosmos" };
    }
    if (/\b(psychogenic|psychological|collective mind|human mind|mind|trauma|hallucinations|terror|despair|screaming|pleading|eerie truth|invisible strings|frozen in terror|lost control)\b/.test(b)) {
      return { visualType: "mind-fracture", colorGrade: "crimson-tension" };
    }
    if (/\b(dance|dancing|danced|dancer|dancers|wooden|platforms|dance floor|keep them from falling|stay in motion|wildly|limbs moved|contagion)\b/.test(b)) {
      return { visualType: "dancing-plague-crowd", colorGrade: "crimson-tension" };
    }
    if (/\b(strasbourg|alley|cobblestones|cobblestone|narrow alley|squares|open mass graves|streets of the city|streets)\b/.test(b)) {
      return { visualType: "medieval-cobblestone", colorGrade: "warm-heritage" };
    }
    if (/\b(church|churches|clergy|holy water|prayed)\b/.test(b)) {
      return { visualType: "heritage-arch", colorGrade: "warm-heritage" };
    }
    if (/\b(heart attacks|strokes|humors|physicians|doctors|medicine|diagnosis|exhaustion|collapsed|collapsing|paralysis)\b/.test(b)) {
      return { visualType: "heart-pulse", colorGrade: "crimson-tension" };
    }
    if (/\b(hot blood|cooled down|wildfire|sweat|hot morning|munitions|explosives|industrial alcohol|distill|warm|temperatures jumped|temperature contrast|40 degrees|bomb|burning villages)\b/.test(b)) {
      return { visualType: "fire-embers", colorGrade: "solar-amber" };
    }
    if (/\b(lsd|chemical|compounds|poisoned|poisoning|spasms|syphilis|smallpox|famine|poverty|outbreaks|disease and starvation)\b/.test(b)) {
      return { visualType: "micro-particles", colorGrade: "deep-cosmos" };
    }
    if (/\b(classified|declassified|secrecy|secret|1996|cold war|soviet|headlines|spouses|agreements|files|documented|municipal records|historical records|eyewitnesses|history recorded|investigations|warning signs|inspectors|signed off|smithsonian|national wwii museum|historians|cites the same figure|untold story|prison camps)\b/.test(b)) {
      return { visualType: "classified-dossier", colorGrade: "noir-mono" };
    }
    if (/\b(aircraft carrier|carrier deck|carrier|hornet|moving deck|launch from a carrier|fleet|pacific fleet|midway)\b/.test(b)) {
      return { visualType: "aircraft-carrier-deck", colorGrade: "cinematic-teal" };
    }
    if (/\b(picket boat|patrol vessel|nittō maru|nitto maru|70-ton|tiny boat|steaming secretly|task force 16|open water|ocean)\b/.test(b)) {
      return { visualType: "naval-patrol-sea", colorGrade: "crimson-tension" };
    }
    if (/\b(b-25|b-25b|mitchell|bombers|bomber|airmen|fuel|tanks crammed|airframe|aircraft|gallons|nautical miles|airfield|airfields|parachute|bail out|crash-landed|crashed|rear guns|broomsticks|fighter escort|flying west|13 hours|thirteen hours)\b/.test(b)) {
      return { visualType: "bomber-night-flight", colorGrade: "solar-amber" };
    }
    if (/\b(loudspeaker|loudspeakers|speaker|speakers|acoustic|sound|roaring|clanking|recorded|recordings|broadcasting|15 miles|musicians|music|commotion|machine-gun|deep roar|muffled cries)\b/.test(b)) {
      return { visualType: "sound-speakers", colorGrade: "solar-amber" };
    }
    if (/\b(radio|radioed|radio beacon|encrypted|transmissions|transmitted|operators|rhythm|signals|false positions)\b/.test(b)) {
      return { visualType: "radar-radio", colorGrade: "deep-cosmos" };
    }
    if (/\b(binoculars|reconnaissance|recon|spotted|sighted|plane|pilot|pilots|flew low|cameras|valley)\b/.test(b)) {
      return { visualType: "binoculars-recon", colorGrade: "cinematic-teal" };
    }
    if (/\b(tank|tanks|sherman|artillery|cannons|inflatable|rubber|40 kilograms|30 tons|treads|deflated|upside down|midair|600|aircraft)\b/.test(b)) {
      return { visualType: "tank-silhouette", colorGrade: "solar-amber" };
    }
    if (/\b(rhine|river|d-day|amphibious|invasion|border|crossing|crossed|strategic positions|high-risk|operations|ninth army|europe|barrier|germany|switzerland|netherlands|middle ages|caribbean|united states|tokyo|japan|china|honshu|nagoya|osaka|kobe|pearl harbor|vladivostok|soviet union|pacific)\b/.test(b)) {
      return { visualType: "tactical-map", colorGrade: "cinematic-teal" };
    }
    if (/\b(glare|sun|sunlight|blinded|morning|evening fell)\b/.test(b)) {
      return { visualType: "horizon-sunset", colorGrade: "solar-amber" };
    }
    if (/\b(fog|foggy|wind|gust|air-filled|winter|freezing|middle of winter)\b/.test(b)) {
      return { visualType: "atmosphere-layers", colorGrade: "deep-cosmos" };
    }
    if (/\b(trees|camouflage|camouflaged)\b/.test(b)) {
      return { visualType: "forest-life", colorGrade: "cinematic-teal" };
    }
    if (/\b(cafe|cafes|towns|waiter|stranger|jeeps|new york|advertising|fashion|art schools|painter|designer|theater|boston|north end|neighborhood)\b/.test(b)) {
      return { visualType: "city-skyline", colorGrade: "warm-heritage" };
    }
    if (/\b(slaughter|battle|wiped out|disaster|deadliest|fire|firing|firing squad|executed|guns|casualties|tragedy|deadly|catastrophic|catastrophes|bullets|burst|crushed|crushing|flattened|wreckage|retaliation|vengeful)\b/.test(b)) {
      return { visualType: "starburst-nova", colorGrade: "crimson-tension" };
    }
    if (/\b(lives|chinese lives|civilians|breath|save|saved|spies|commander|soldiers|troops|recruits|1,100|men|officers|frau troffea|troffea|woman|body twisted|feet bled|final breath|strong men|neighbors|pedestrians|firefighters|rescue crews|children|survivors|victims)\b/.test(b)) {
      return { visualType: "human-silhouette", colorGrade: "crimson-tension" };
    }
    if (/\b(1944|1945|1942|1941|1919|1915|1518|april|december|july|january|summer|12:30|half a century|five centuries|minutes|seconds|hours|six full days|six years|two days|end of the week|end of the month|two months|months|night|early|moment|every era|dawn)\b/.test(b)) {
      return { visualType: "clock-timeline", colorGrade: "deep-cosmos" };
    }
    if (/\b(thirty thousand|30,000|15,000|250,000|quarter of a million|thirty people|400|21|150|80|16|eight|fifteen|three|hundreds|dozens|four methods|two main|first possibility|second possibility|numbers|strongest weapon|convince|deception|mathematics)\b/.test(b)) {
      return { visualType: "split-comparison", colorGrade: "cinematic-teal" };
    }

    // Scene-title fallback for English chapters
    if (/launch|carrier|setup/.test(st)) return { visualType: "aircraft-carrier-deck", colorGrade: "cinematic-teal" };
    if (/tokyo|hours|dark|vanishing/.test(st)) return { visualType: "bomber-night-flight", colorGrade: "solar-amber" };
    if (/hunt/.test(st)) return { visualType: "classified-dossier", colorGrade: "crimson-tension" };
    if (/changed|closing|hook/.test(st)) return { visualType: "tactical-map", colorGrade: "cinematic-teal" };
    if (/visual|tank|airborne/.test(st)) return { visualType: "tank-silhouette", colorGrade: "solar-amber" };
    if (/acoustic/.test(st)) return { visualType: "sound-speakers", colorGrade: "solar-amber" };
    if (/radio/.test(st)) return { visualType: "radar-radio", colorGrade: "deep-cosmos" };
    if (/acting|spies/.test(st)) return { visualType: "city-skyline", colorGrade: "warm-heritage" };
    if (/rhine|theater|europe/.test(st)) return { visualType: "tactical-map", colorGrade: "cinematic-teal" };
    if (/declassified|secret|records/.test(st)) return { visualType: "classified-dossier", colorGrade: "noir-mono" };
    if (/border|foggy/.test(st)) return { visualType: "binoculars-recon", colorGrade: "cinematic-teal" };
    if (/sunlight|victory/.test(st)) return { visualType: "horizon-sunset", colorGrade: "solar-amber" };
    if (/ergot|rye/.test(st)) return { visualType: "ergot-rye-spores", colorGrade: "deep-cosmos" };
    if (/trauma|mind|terror|truth/.test(st)) return { visualType: "mind-fracture", colorGrade: "crimson-tension" };
    if (/dancers|stage|contagion|stopping/.test(st)) return { visualType: "dancing-plague-crowd", colorGrade: "crimson-tension" };
    if (/1518|strasbourg|troffea/.test(st)) return { visualType: "medieval-cobblestone", colorGrade: "warm-heritage" };
    if (/church|holy/.test(st)) return { visualType: "heritage-arch", colorGrade: "warm-heritage" };
    if (/physicians|blood/.test(st)) return { visualType: "heart-pulse", colorGrade: "crimson-tension" };
    if (/court|trial|laws/.test(st)) return { visualType: "gavel-courthouse", colorGrade: "warm-heritage" };
    if (/flawed|thermal|expansion|blueprint/.test(st)) return { visualType: "blueprint-stress", colorGrade: "cinematic-teal" };
    if (/tsunami|harbor|destruction/.test(st)) return { visualType: "dark-tsunami", colorGrade: "solar-amber" };
    if (/molasses|groaning|rupture|wartime/.test(st)) return { visualType: "molasses-tank", colorGrade: "solar-amber" };
    return { visualType: "tactical-map", colorGrade: "cinematic-teal" };
  }

  // 0b. Commercial product & appliance visual beats (Arabic) — placed above generic word fallbacks like "سنة"
  if (/ضمان|سنة كاملة|كفالة/.test(cleanBeat)) {
    return { visualType: "warranty-badge-cta", colorGrade: "warm-heritage" };
  }
  if (/اطلبها|اطلب الآن|اطلب الان/.test(cleanBeat)) {
    return { visualType: "starburst-nova", colorGrade: "solar-amber" };
  }
  if (/فلتر|متطور|عجلات|حركة اسهل|انسياب/.test(cleanBeat)) {
    return { visualType: "hepa-filter-wheels", colorGrade: "cinematic-teal" };
  }
  if (/(?:^|\s)(?:ال|و)?جاف(?:\s|[،.!؟]|$)|مبلل/.test(cleanBeat)) {
    return { visualType: "wet-dry-waves", colorGrade: "cinematic-teal" };
  }
  if (/جنرال|جالاكسي|تنظيف|بشفط|سعة كبيرة|منزل اكثر نظافة/.test(cleanBeat)) {
    return { visualType: "vacuum-suction-vortex", colorGrade: "deep-cosmos" };
  }

  // 0c. Mary Celeste (1872) maritime mystery beats (Arabic) — placed before exoplanet astronomy to keep ship sightings nautical
  if (/محكمة|جبل طارق|تحقيق|فرضية|فرضيات|مكاف[اأ]ة|قرصنة|تمرد|[اأإآ]حتيال|ت[اأإآ]مين/.test(cleanBeat)) {
    return { visualType: "gavel-courthouse", colorGrade: "warm-heritage" };
  }
  if (/براميل|برميل|كحول|حمولة|مضخة|فتحات|عنبر|شحن|عصا قياس|مؤونة|ستة اشهر|ثلاثة اقدام/.test(cleanBeat)) {
    return { visualType: "ship-cargo-pump", colorGrade: "solar-amber" };
  }
  if (/[اأإآ]وراق السفينة|[اأإآ]دوات الملاحة|ملاحة|لوح اليوميات|لوحة اليوميات|لوح تسجيل|سجل السفينة|تدوين|الخامس والعشرين|خامسة صباح|غرينتش|كرونومتر|سدس/.test(cleanBeat)) {
    return { visualType: "compass-logbook", colorGrade: "warm-heritage" };
  }
  if (/سفينة|سفن|ماري سيليست|دي غراتيا|[اأإآ]شرعة|قارب النجاة|قارب|دفة|متن|قبطان|[اأإآ]بحار|[اأإآ]بحرت|صعود|تطفو|طاقم|بحار/.test(cleanBeat)) {
    return { visualType: "ghost-galleon-sea", colorGrade: "cinematic-teal" };
  }
  if (/[اأإآ]غراض|شخصية|سميثسونيان|وثائق|شهادة|متحف|تقرير|لوحة [اأإآ]دلة|غليون|ممتلكات/.test(cleanBeat)) {
    return { visualType: "classified-dossier", colorGrade: "noir-mono" };
  }
  if (/خارق|حبار|دوامات|[اأإآ]بخرة/.test(cleanBeat)) {
    return { visualType: "deep-well-cave", colorGrade: "deep-cosmos" };
  }
  if (/[اأإآ]زور|جزر ال[اأإآ]زور|نيويورك|جنوا|[اأإآ]يطاليا|ميناء/.test(cleanBeat)) {
    return { visualType: "tactical-map", colorGrade: "cinematic-teal" };
  }

  // 0d. Superhabitable exoplanets & deep-space astronomy beats (Arabic)
  if (/تلسكوب|تلسكوبات|فلكيون|[اأإآ]شارات دقيقة|نماذج علمية|رؤيته مباشرة|(?:رصد(?![^.]*(?:سفينة|قارب|دي غراتيا|ماري سيليست)))/.test(cleanBeat)) {
    return { visualType: "exoplanet-telescope", colorGrade: "deep-cosmos" };
  }
  if (/مغناطيسي|مغناطيسيا|[اأإآ]شعاعات|[اأإآ]شعاع|يحمي سطحه/.test(cleanBeat)) {
    return { visualType: "magnetic-shield", colorGrade: "cinematic-teal" };
  }
  if (/مياه ضحلة|الضحلة|(?:جزر(?![^.]*[اأإآ]زور))|الجزر|[اأإآ]نظمة بيئية|تنوع البيئات/.test(cleanBeat)) {
    return { visualType: "archipelago-seas", colorGrade: "cinematic-teal" };
  }

  // 1. Strong explicit visual subjects inside the exact spoken beat (Arabic)
  if (/(?:^|\s)(?:ال|و|ب|ك)?قلب(?:\s|[،.!؟]|$)|قلوب|(?:^|\s)(?:ال|و|ب|ك)?دم(?:\s|[،.!؟]|$)|دماء|دماغ|شرايين|نبض|تتعب|مرضى|كبار السن|[اإأآ]جهاد/.test(cleanBeat)) {
    return { visualType: "heart-pulse", colorGrade: "crimson-tension" };
  }
  if (/نار|احترق|اخدود|حفر|لهب|تغلي|ملتهب|(?:حرارة(?![^.]*(?:متوازن|دون تطرف|غلاف)))/.test(cleanBeat)) {
    return { visualType: "fire-embers", colorGrade: "crimson-tension" };
  }
  if (/جسد|جسم|واقف|وزن|كيلو|عظام|طيار|مقاتل|رضيع|غلام|طفل|بشر|عضلات/.test(cleanBeat)) {
    return { visualType: "human-silhouette", colorGrade: "crimson-tension" };
  }
  if (/بئر|جب|سجن|ظلام|قاع|مظلمة|غار|نفق/.test(cleanBeat)) {
    return { visualType: "deep-well-cave", colorGrade: "warm-heritage" };
  }
  if (/عرش|(?:^|\s)(?:ال|و)?ملك(?:\s|[،.!؟]|$)|قصر|حاكم|عزيز|مصر|فرعون|سليمان|خزائن|سلطان/.test(cleanBeat)) {
    return { visualType: "throne-palace", colorGrade: "warm-heritage" };
  }
  if (/بحر|بحار|محيط|(?:^|\s)(?:ال|و)?مد(?:\s|$)|(?:^|\s)(?:ال|و)?جزر(?:\s|$)|(?:^|\s)(?:ال|و|ب|ك)?ماء(?:\s|[،.!؟]|$)|مياه|موج|امواج|انهار|سواحل|غرق/.test(cleanBeat)) {
    return { visualType: "ocean-surge", colorGrade: "cinematic-teal" };
  }
  if (/مبنى|مباني|ابراج|جسور|عمارة|بيت|مدن|خرسان|سقف|انهارت/.test(cleanBeat)) {
    return { visualType: "city-skyline", colorGrade: "solar-amber" };
  }
  if (/اشجار|نبات|غاب|حيوان|زراف|فيل|حشر|سلاحف|مرجان|دابة|نخل|عصافير|طيور|زراعة/.test(cleanBeat)) {
    return { visualType: "forest-life", colorGrade: "cinematic-teal" };
  }
  if (/ثقب|ثقوب سوداء|ثقب اسود|مجرة|اندماج/.test(cleanBeat)) {
    return { visualType: "black-hole", colorGrade: "solar-amber" };
  }
  if (/انفجار|تصادم|تنهار|صدمة|اهتز|زلزال|كارثة/.test(cleanBeat)) {
    return { visualType: "starburst-nova", colorGrade: "crimson-tension" };
  }
  if (/قمر|هلال|خسوف|كسوف|بدر/.test(cleanBeat)) {
    return { visualType: "lunar-eclipse", colorGrade: "deep-cosmos" };
  }
  if (/غلاف|هواء|ضغط|رياح|سحب|عواصف|مناخ|نسمة|اكسجين|جوي|جويا/.test(cleanBeat)) {
    return { visualType: "atmosphere-layers", colorGrade: "cinematic-teal" };
  }
  if (/سبعين|مئة|اربعين|اضعاف|مليار|مليون|نصف|ثلاثمئة|مقارنة|اكبر|اقوى|اضعف|فرق|تضاعفت|نسخة|متوسطة|تتفوق|فائقة القابلية/.test(cleanBeat)) {
    return { visualType: "split-comparison", colorGrade: "cinematic-teal" };
  }
  if (/ثانية|دقيقة|ساعة|يوم|اسبوع|سنين|سنة|قرون|فجاة|بضع|عمر|مرت|تاريخ|لحظة|مليارات|الزمن الكوني/.test(cleanBeat)) {
    return { visualType: "clock-timeline", colorGrade: "deep-cosmos" };
  }
  if (/ذرة|جزيئ|شعاع|ضوء|نور|اشعاع|طاقة|سحري|معجزة|موجات|راديو/.test(cleanBeat)) {
    return { visualType: "micro-particles", colorGrade: "deep-cosmos" };
  }
  if (/شمس|غروب|فجر|شروق|افق|نهار|سطوع|نجم|نجوم اهدا/.test(cleanBeat)) {
    return { visualType: "horizon-sunset", colorGrade: "solar-amber" };
  }
  if (/جاذبية|ثقل|سقوط|تشد|مدار/.test(cleanBeat)) {
    return { visualType: "gravity-well", colorGrade: "deep-cosmos" };
  }
  if (/ارض|كوكب|قارات|عالم|عوالم/.test(cleanBeat)) {
    return { visualType: "earth-closeup", colorGrade: "cinematic-teal" };
  }
  if (/نجوم|سماء|فلك|كواكب|(?:^|\s)(?:ال|و)?كون(?:\s|[،.!؟]|$)|فضاء/.test(cleanBeat)) {
    return { visualType: "orbital-wide", colorGrade: "deep-cosmos" };
  }
  if (/صحراء|قافلة|(?:^|\s)(?:ال|و)?رحل(?:\s|[،.!؟]|$)|تيه|رمل|مسافر|تاجر/.test(cleanBeat)) {
    return { visualType: "desert-night", colorGrade: "warm-heritage" };
  }

  // 2. Fallback to the exact scene title theme (so it stays cohesive with the active chapter!)
  if (/جسد|قلب|انسان/.test(cleanSceneTitle)) {
    return { visualType: "human-silhouette", colorGrade: "crimson-tension" };
  }
  if (/مباني|مدن|ابراج/.test(cleanSceneTitle)) {
    return { visualType: "city-skyline", colorGrade: "solar-amber" };
  }
  if (/بحار|بحر|مد|جزر/.test(cleanSceneTitle)) {
    return { visualType: "ocean-surge", colorGrade: "cinematic-teal" };
  }
  if (/حيوان|طبيع|اشجار/.test(cleanSceneTitle)) {
    return { visualType: "forest-life", colorGrade: "cinematic-teal" };
  }
  if (/قمر/.test(cleanSceneTitle)) {
    return { visualType: "lunar-eclipse", colorGrade: "deep-cosmos" };
  }
  if (/سماء|فضاء|ثقب|رقصة/.test(cleanSceneTitle)) {
    return { visualType: "orbital-wide", colorGrade: "deep-cosmos" };
  }
  if (/غلاف|هواء/.test(cleanSceneTitle)) {
    return { visualType: "atmosphere-layers", colorGrade: "cinematic-teal" };
  }
  if (scene.isQuranic || /نبي|موسى|يوسف|ايوب|محمد|سلمان|راهب|غلام|قرآن|مؤمن/.test(cleanAll)) {
    return scene.deliveryStyle === "dramatic" || scene.deliveryStyle === "sorrow"
      ? { visualType: "heritage-arch", colorGrade: "crimson-tension" }
      : { visualType: "heritage-arch", colorGrade: "warm-heritage" };
  }
  if (/جاذبية/.test(cleanAll)) {
    return { visualType: "gravity-well", colorGrade: "cinematic-teal" };
  }
  return { visualType: "abstract-pulse", colorGrade: "cinematic-teal" };
}

function splitTextIntoShotBeats(text: string, density: ShotDensity): string[] {
  const targetWordsPerBeat =
    density === "dense" ? 10 : density === "balanced" ? 16 : 25;

  const rawClauses = text
    .split(/(?<=[.!?؟؛،…—])\s+|\.\.\.\s*|\s*—\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const beats: string[] = [];
  let buffer = "";

  for (const clause of rawClauses) {
    const candidate = buffer ? `${buffer} ${clause}` : clause;
    const candidateWords = candidate.split(/\s+/).filter(Boolean).length;

    if (buffer && candidateWords > targetWordsPerBeat) {
      beats.push(buffer);
      buffer = clause;
    } else {
      buffer = candidate;
    }

    const bufWords = buffer.split(/\s+/).filter(Boolean);
    if (bufWords.length >= targetWordsPerBeat * 1.65) {
      const mid = Math.ceil(bufWords.length / 2);
      beats.push(bufWords.slice(0, mid).join(" "));
      buffer = bufWords.slice(mid).join(" ");
    }
  }
  if (buffer) beats.push(buffer);

  return beats.length > 0 ? beats : [text];
}

function buildOverlayCallout(
  beatText: string,
  sceneTitle: string,
  shotIndex: number,
): string {
  const clean = beatText.replace(/[«»"()]/g, "").trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (shotIndex === 0) {
    const strippedTitle = sceneTitle
      .replace(/^[٠-٩0-9]+[)\-.\s·]+/, "")
      .trim();
    if (strippedTitle.length > 0 && strippedTitle.length <= 36) {
      return strippedTitle;
    }
  }
  const slice = words.slice(0, Math.min(4, words.length)).join(" ");
  return slice.length > 34 ? `${slice.slice(0, 32)}…` : slice;
}

const CAMERA_SEQUENCE: CameraMotion[] = [
  "zoom-in",
  "pan-right",
  "zoom-out",
  "drift-up",
  "pan-left",
  "shake-impact",
];

const TRANSITION_SEQUENCE: ShotTransition[] = [
  "whip-pan",
  "crossfade",
  "wipe-rtl",
  "zoom-flash",
  "dip-black",
];

const GRADE_SEQUENCE: ColorGradePreset[] = [
  "cinematic-teal",
  "deep-cosmos",
  "solar-amber",
  "crimson-tension",
  "warm-heritage",
];

export function generateShotsForScene(
  scene: StoryScene,
  storyTitle: string,
  sceneIndex: number,
  density: ShotDensity = "dense",
  recentHistory: ShotVisualType[] = [],
): VideoShot[] {
  const text = scene.text.trim();
  if (!text) {
    return [
      {
        id: `${scene.id}-shot-1`,
        title: "لقطة رئيسية",
        beatText: "",
        visualType: "abstract-pulse",
        cameraMotion: "zoom-in",
        transitionIn: sceneIndex === 0 ? "dip-black" : "crossfade",
        colorGrade: "cinematic-teal",
        durationWeight: 2,
        overlayTitle: scene.title,
      },
    ];
  }

  const beats = splitTextIntoShotBeats(text, density);

  return beats.map((beatText, shotIdx) => {
    const picked = classifyBeatVisual(beatText, storyTitle, scene);
    let visualType = picked.visualType;

    // Only swap when the immediate previous shot or last 2 shots used this exact visual,
    // and ONLY pick from semantically compatible neighbors so every shot matches the audio!
    const lastTwo = recentHistory.slice(-2);
    if (lastTwo.includes(visualType)) {
      const neighbors = SEMANTIC_NEIGHBORS[visualType] ?? [];
      const compatible =
        neighbors.find((n) => !lastTwo.includes(n)) ??
        neighbors.find((n) => n !== recentHistory[recentHistory.length - 1]);
      if (compatible) {
        visualType = compatible;
      }
    }
    recentHistory.push(visualType);

    const isDramatic =
      scene.deliveryStyle === "dramatic" ||
      scene.deliveryStyle === "suspense" ||
      /[!؟]/.test(beatText);

    const cameraMotion =
      isDramatic && /انفجار|صدمة|تنهار|ثقل|سقوط|زلزال/.test(stripDiacritics(beatText))
        ? "shake-impact"
        : CAMERA_SEQUENCE[(sceneIndex * 3 + shotIdx) % (CAMERA_SEQUENCE.length - 1)];

    const transitionIn: ShotTransition =
      sceneIndex === 0 && shotIdx === 0
        ? "dip-black"
        : shotIdx === 0
          ? TRANSITION_SEQUENCE[(sceneIndex + 2) % TRANSITION_SEQUENCE.length]
          : TRANSITION_SEQUENCE[(sceneIndex + shotIdx) % (TRANSITION_SEQUENCE.length - 1)];

    const colorGrade =
      shotIdx % 2 === 0
        ? picked.colorGrade
        : GRADE_SEQUENCE[(sceneIndex + shotIdx) % GRADE_SEQUENCE.length];

    // Precise spoken-duration weighting: word count + pause punctuation bonus
    const wordCount = Math.max(2, beatText.split(/\s+/).filter(Boolean).length);
    const pauseMarks = (beatText.match(/[.!?؟؛،…]/g) ?? []).length;
    const spokenWeight = Math.round((wordCount + pauseMarks * 1.2) * 10) / 10;
    const visualInfo = SHOT_VISUAL_LABELS[visualType];

    return {
      id: `${scene.id}-shot-${shotIdx + 1}-${Math.random().toString(36).slice(2, 6)}`,
      title: `لقطة ${shotIdx + 1} · ${visualInfo.short}`,
      beatText,
      visualType,
      cameraMotion,
      transitionIn,
      colorGrade,
      durationWeight: spokenWeight,
      overlayTitle: buildOverlayCallout(beatText, scene.title, shotIdx),
      customImageDataUrl: shotIdx === 0 ? scene.customImageDataUrl : undefined,
    };
  });
}

export function ensureSceneShots(
  scenes: StoryScene[],
  storyTitle: string,
  density: ShotDensity = "dense",
): StoryScene[] {
  const recentHistory: ShotVisualType[] = [];
  return scenes.map((scene, idx) => {
    if (scene.shots && scene.shots.length > 0) {
      scene.shots.forEach((s) => recentHistory.push(s.visualType));
      return scene;
    }
    return {
      ...scene,
      shots: generateShotsForScene(scene, storyTitle, idx, density, recentHistory),
    };
  });
}

export function directAllSceneShots(
  scenes: StoryScene[],
  storyTitle: string,
  density: ShotDensity = "dense",
): StoryScene[] {
  const recentHistory: ShotVisualType[] = [];
  return scenes.map((scene, idx) => ({
    ...scene,
    shots: generateShotsForScene(scene, storyTitle, idx, density, recentHistory),
  }));
}

export function recommendMusicMood(storyTitle: string, scenes: StoryScene[]): MusicMood {
  const allText = stripDiacritics(
    `${storyTitle} ${scenes.map((s) => s.title).join(" ")}`,
  );
  if (/ماري سيليست|سفينة بلا طاقم|mary celeste/i.test(allText)) {
    return "deep-mystery";
  }
  if (/ghost|1944|1945|1942|doolittle|tokyo|hornet|raid|carrier|rhine|deception|war|army|boston|molasses|1919|tsunami|تضاعف|جاذبية|خطر|كارثة|سقوط|جنرال|جالاكسي|تنظيف|اطلبها/i.test(allText)) {
    return "epic-pulse";
  }
  if (/قمر|ثقب|فضاء|مجر|نجوم|كواكب|فائقة القابلية/.test(allText)) return "space-drone";
  if (/نبي|انبياء|يوسف|موسى|سليمان|فرعون|سلمان|اخدود/.test(allText))
    return "warm-reflection";
  return "deep-mystery";
}
