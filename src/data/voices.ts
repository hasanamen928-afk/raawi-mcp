import type { DeliveryStyle, NarratorVoiceProfile, PacingPreset } from "../types/narration";

export const NARRATOR_VOICES: NarratorVoiceProfile[] = [
  {
    id: "Charon",
    arabicName: "حكيم",
    roleLabel: "راوٍ وثائقي جهوري",
    timbre: "رخيم · وقور · عميق",
    bestFor: "السير النبوية والقصص التاريخية والوثائقيات الرصينة",
    stylePromptEn:
      "Deep, resonant, dignified Arabic documentary narrator with warm chest resonance and timeless authority",
    sampleText:
      "قَبْلَ أَنْ يُسْلِمَ... سَافَرَ سِنِينَ طَوِيلَةً، خَلْفَ نَبِيٍّ لَمْ يَرَهُ.",
  },
  {
    id: "Fenrir",
    arabicName: "صادق",
    roleLabel: "راوٍ درامي مؤثّر",
    timbre: "حماسي · مسرحي · حادّ الحضور",
    bestFor: "نقاط التحوّل الدرامية والمشاهد الملحمية المؤثّرة",
    stylePromptEn:
      "Rich, dramatic, emotionally evocative Arabic storyteller with commanding presence and poised intensity",
    sampleText:
      "فَتَرَكَ دِينَ آبَائِهِ، وَخَرَجَ مِنْ بَيْتِهِ بَاحِثًا عَنِ الْحَقِّ.",
  },
  {
    id: "Kore",
    arabicName: "أمين",
    roleLabel: "راوٍ فصيح متّزن",
    timbre: "واضح · متوازن · هادئ",
    bestFor: "تلاوة الآيات المضمّنة والسرد التعليمي والتأمّلي الواضح",
    stylePromptEn:
      "Clear, articulate, serene Classical Arabic narrator with impeccable pronunciation and calm contemplative poise",
    sampleText:
      "وَهُنَاكَ رَأَى الْعَلَامَاتِ الَّتِي وُصِفَتْ لَهُ، فَآمَنَ.",
  },
  {
    id: "Puck",
    arabicName: "فارس",
    roleLabel: "راوٍ سردي متدفّق",
    timbre: "حيوي · سلس · قريب",
    bestFor: "القصص السريعة ومقاطع الفيديو القصيرة والريلز",
    stylePromptEn:
      "Engaging, fluid, crisp Arabic narrative voice with natural warmth and captivating conversational momentum",
    sampleText:
      "تَنَقَّلَ بَيْنَ الْبِلَادِ، يَصْحَبُ الْعُبَّادَ وَالرُّهْبَانَ.",
  },
  {
    id: "Zephyr",
    arabicName: "نسيم",
    roleLabel: "راوٍ وجداني عذب",
    timbre: "دافئ · حميم · خاشع",
    bestFor: "الحكم الختامية والقصص الروحانية والمقاطع الوجدانية",
    stylePromptEn:
      "Gentle, warm, heartfelt Arabic narrator with tranquil sincerity and subtle spiritual depth",
    sampleText:
      "لَمْ تَكُنْ رِحْلَتُهُ سَهْلَةً، لَكِنَّ مَنْ صَدَقَ فِي طَلَبِ الْحَقِّ، هَدَاهُ اللَّهُ إِلَيْهِ.",
  },
];

export const DELIVERY_STYLE_LABELS: Record<
  DeliveryStyle,
  { label: string; cueEn: string }
> = {
  suspense: {
    label: "تشويق ومفتتح",
    cueEn: "Intriguing, measured documentary hook with deliberate dramatic pause",
  },
  calm: {
    label: "سرد تاريخي متّزن",
    cueEn: "Steady, composed historical narrative tone with clear articulation",
  },
  dramatic: {
    label: "تأثّر وتحوّل",
    cueEn: "Heightened emotional gravity emphasizing struggle, betrayal, and patience",
  },
  sorrow: {
    label: "محنة وشجن",
    cueEn: "Sorrowful, empathetic undertone reflecting hardship and perseverance",
  },
  serene: {
    label: "طمأنينة ويقين",
    cueEn: "Luminous, relieved, and deeply peaceful revelation tone",
  },
  quranic: {
    label: "ضبط قرآني رصين",
    cueEn: "Reverent, deliberate recitation with full Tajweed vowel clarity and calm dignity",
  },
  wisdom: {
    label: "خاتمة وحكمة",
    cueEn: "Profound, conclusive, lingering wisdom with warm final cadence",
  },
};

export const PACING_OPTIONS: Array<{
  id: PacingPreset;
  label: string;
  hint: string;
}> = [
  { id: "slow", label: "وقور بطيء", hint: "مناسب للوثائقيات العميقة والآيات" },
  { id: "medium", label: "سردي متزن", hint: "الإيقاع القياسي للقصص القصيرة" },
  { id: "flowing", label: "متدفق حيوي", hint: "أسرع قليلًا للريلز والمقاطع" },
];
