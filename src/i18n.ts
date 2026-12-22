import type { EyeCareMode } from "./eyecare";
import type { NlscLayer } from "./layers";

export type LanguagePref = "auto" | "zh-TW" | "en";
export type ResolvedLocale = "zh-TW" | "en";

export const LANGUAGE_PREFS: readonly LanguagePref[] = ["auto", "zh-TW", "en"];

const VALID_LANGUAGE_PREFS = new Set<string>(LANGUAGE_PREFS);

export function isLanguagePref(value: unknown): value is LanguagePref {
  return typeof value === "string" && VALID_LANGUAGE_PREFS.has(value);
}

/**
 * Resolve the effective UI locale from user preference + detected WME locale.
 * Standalone environments (no WME host, null/undefined detectedLocale) fall back
 * to `"zh-TW"` to preserve backward-compatible defaults.
 */
export function resolveLocale(
  pref: LanguagePref | undefined,
  detectedLocale?: string | null,
): ResolvedLocale {
  if (pref === "zh-TW") return "zh-TW";
  if (pref === "en") return "en";
  if (typeof detectedLocale === "string") {
    const trimmed = detectedLocale.trim();
    if (trimmed.length > 0) {
      return /^zh\b/i.test(trimmed) ? "zh-TW" : "en";
    }
  }
  return "zh-TW";
}

/**
 * Safely probe the active WME / browser locale string.
 */
export function detectWmeLocale(sdk?: any, pageWindow?: any): string {
  try {
    const sdkLocale = sdk?.Settings?.getLocale?.()?.localeCode;
    if (typeof sdkLocale === "string" && sdkLocale.trim()) {
      return sdkLocale.trim();
    }
  } catch {
    // sdk.Settings may be unavailable in mock harnesses or early boot.
  }

  const win =
    pageWindow ?? (typeof window !== "undefined" ? window : undefined);
  try {
    const i18n = win?.I18n;
    const i18nLocale =
      typeof i18n?.currentLocale === "function"
        ? i18n.currentLocale()
        : i18n?.locale;
    if (typeof i18nLocale === "string" && i18nLocale.trim()) {
      return i18nLocale.trim();
    }
  } catch {
    // ignore
  }

  try {
    const pathname = win?.location?.pathname;
    if (typeof pathname === "string") {
      const m = /^\/([a-z]{2,3}(?:-[a-zA-Z0-9]+)*)\/editor\b/i.exec(pathname);
      if (m) return m[1];
    }
  } catch {
    // ignore
  }

  try {
    const htmlLang = win?.document?.documentElement?.lang;
    if (typeof htmlLang === "string" && htmlLang.trim()) {
      return htmlLang.trim();
    }
  } catch {
    // ignore
  }

  try {
    const navLang = win?.navigator?.language;
    if (typeof navLang === "string" && navLang.trim()) {
      return navLang.trim();
    }
  } catch {
    // ignore
  }

  return "zh-TW";
}

/** English display names for known NLSC WMTS layers (Approach A). */
export const NLSC_EN_LAYER_TITLES: Readonly<Record<string, string>> = {
  EMAP: "Taiwan e-Map",
  EMAP01: "Taiwan e-Map (Grayscale)",
  EMAP1: "Taiwan e-Map (Classic)",
  EMAP2: "Taiwan e-Map (Transparent Roads)",
  EMAP5: "Taiwan e-Map (Contours + House Numbers)",
  EMAP5_OPENDATA: "Taiwan e-Map Open Data (97m)",
  EMAP6: "Taiwan e-Map (No Contours)",
  EMAP6_OPENDATA: "Taiwan e-Map Open Data (No Contours, 97m)",
  EMAP7: "Taiwan e-Map (Contours, No House Numbers)",
  EMAP8: "Taiwan e-Map (English)",
  EMAP9: "Taiwan e-Map (Roads & Rail Only)",
  EMAP12: "Taiwan e-Map (High Contrast)",
  EMAP15: "Taiwan e-Map (Simplified)",
  EMAP16: "Taiwan e-Map (No Contours or House Numbers)",
  PHOTO2: "Orthoimagery (Aerial Photo)",
  PHOTO_MIX: "Orthoimagery (Hybrid)",
  CITY: "County / City Boundaries",
  TOWN: "Township / District Boundaries",
  Village: "Village Boundaries",
  LANDSECT: "Cadastral Section Boundaries",
  LANDSECT2: "Cadastral Section Boundaries (Alt)",
  LUIMAP: "Land Use Investigation Map",
  SCHOOL: "School District Boundaries",
  ConvenienceStore: "Convenience Stores",
  B5000: "1/5,000 Basic Topographic Map",
  MB5000: "1/5,000 Monochrome Topographic Map",
  B25000: "1/25,000 Topographic Map",
  B50000: "1/50,000 Topographic Map",
  B100000: "1/100,000 Topographic Map",
  DMAPS: "Disaster Potential Maps",
};

export function formatLayerTitle(
  layer: Pick<NlscLayer, "code" | "title">,
  locale: ResolvedLocale,
): string {
  if (locale === "zh-TW") return layer.title;
  return NLSC_EN_LAYER_TITLES[layer.code] ?? layer.title;
}

export function formatLayerTooltip(
  layer: Pick<NlscLayer, "code" | "title">,
  locale: ResolvedLocale,
): string {
  if (locale === "zh-TW") return layer.title;
  const en = NLSC_EN_LAYER_TITLES[layer.code];
  if (en && layer.title && layer.title !== en && layer.title !== layer.code) {
    return `${en} (${layer.title})`;
  }
  return en ?? layer.title;
}

export function formatLayerOptionText(
  layer: Pick<NlscLayer, "code" | "format" | "name" | "title">,
  locale: ResolvedLocale,
): string {
  if (locale === "zh-TW") return layer.name;
  const en = NLSC_EN_LAYER_TITLES[layer.code];
  return en ? `${layer.code} · ${layer.format} · ${en}` : layer.name;
}

export interface UiMessages {
  devModeTitle: string;
  selectPlaceholder: string;
  addBtn: string;
  dragToReorder: string;
  showHide: string;
  showHideLayer: (title: string) => string;
  colorTitle: string;
  originalColorTitle: string;
  customColorLabel: string;
  pinAboveTitle: string;
  removeLayerTitle: string;
  layerOpacityTitle: string;
  eyeCareHeading: string;
  floatBoxHeading: string;
  floatBoxToggleTitle: string;
  floatBoxShowLabel: string;
  floatBoxOpacityTitle: string;
  floatBoxCloseTitle: string;
  floatBoxResizeTitle: string;
  floatBoxEmpty: string;
  languageHeading: string;
  fontSizeHeading: string;
  fontSizeSliderTitle: string;
  langAutoLabel: string;
  langAutoTitle: string;
  langZhTwLabel: string;
  langEnLabel: string;
  termsLink: string;
  termsClose: string;
}

const MESSAGES: Record<ResolvedLocale, UiMessages> = {
  "zh-TW": {
    devModeTitle: "開發測試模式 (Dev Mode)",
    selectPlaceholder: "選擇圖層…",
    addBtn: "新增",
    dragToReorder: "拖曳調整順序",
    showHide: "顯示／隱藏",
    showHideLayer: (title) => `顯示／隱藏 ${title}`,
    colorTitle: "顏色",
    originalColorTitle: "原色",
    customColorLabel: "自訂",
    pinAboveTitle: "置於物件之上",
    removeLayerTitle: "移除圖層",
    layerOpacityTitle: "圖層不透明度",
    eyeCareHeading: "護眼模式",
    floatBoxHeading: "懸浮視窗",
    floatBoxToggleTitle: "顯示／隱藏懸浮視窗",
    floatBoxShowLabel: "顯示懸浮視窗",
    floatBoxOpacityTitle: "懸浮視窗透明度",
    floatBoxCloseTitle: "關閉懸浮視窗",
    floatBoxResizeTitle: "拖曳調整大小（雙擊重設）",
    floatBoxEmpty: "目前沒有已加入的圖層",
    languageHeading: "介面語言",
    fontSizeHeading: "文字大小",
    fontSizeSliderTitle: "等比調整介面文字大小（雙擊重設）",
    langAutoLabel: "自動",
    langAutoTitle: "自動跟隨 WME 介面語言",
    langZhTwLabel: "繁體中文",
    langEnLabel: "English",
    termsLink: "服務使用條款",
    termsClose: "關閉",
  },
  en: {
    devModeTitle: "Development / Test Mode",
    selectPlaceholder: "Select a layer…",
    addBtn: "Add",
    dragToReorder: "Drag to reorder",
    showHide: "Show / Hide",
    showHideLayer: (title) => `Show / Hide ${title}`,
    colorTitle: "Tint color",
    originalColorTitle: "Original color",
    customColorLabel: "Custom",
    pinAboveTitle: "Pin above WME objects",
    removeLayerTitle: "Remove layer",
    layerOpacityTitle: "Layer opacity",
    eyeCareHeading: "Eye-Care Mode",
    floatBoxHeading: "Floating Panel",
    floatBoxToggleTitle: "Show / Hide floating panel",
    floatBoxShowLabel: "Show floating panel",
    floatBoxOpacityTitle: "Floating panel opacity",
    floatBoxCloseTitle: "Close floating panel",
    floatBoxResizeTitle: "Drag to resize (double-click to reset)",
    floatBoxEmpty: "No layers added",
    languageHeading: "Language",
    fontSizeHeading: "Font Size",
    fontSizeSliderTitle: "Scale UI font size proportionally (double-click to reset)",
    langAutoLabel: "Auto",
    langAutoTitle: "Follow WME interface language",
    langZhTwLabel: "繁體中文",
    langEnLabel: "English",
    termsLink: "Terms of Service",
    termsClose: "Close",
  },
};

export function getMessages(locale: ResolvedLocale): UiMessages {
  return MESSAGES[locale];
}

export interface EyeCareText {
  label: string;
  description: string;
}

const EYE_CARE_TEXT: Record<
  ResolvedLocale,
  Record<EyeCareMode, EyeCareText>
> = {
  "zh-TW": {
    off: { label: "原色", description: "國土測繪中心原始圖磚配色" },
    paper: { label: "暖紙", description: "柔和米紙色，降低白底刺眼藍光" },
    muted: { label: "霧灰", description: "低彩度霧灰，避免與 WME 彩色道路撞色" },
    "soft-dark": { label: "柔暗", description: "深炭灰底色，保留水系藍與綠地色相" },
  },
  en: {
    off: { label: "Off", description: "Original NLSC map tile colors" },
    paper: {
      label: "Paper",
      description: "Warm paper tone to reduce bright white glare",
    },
    muted: {
      label: "Muted",
      description: "Low-saturation gray so WME road colors stand out",
    },
    "soft-dark": {
      label: "Dark",
      description: "Soft charcoal dark theme preserving water and park hues",
    },
  },
};

export function getEyeCareText(
  mode: EyeCareMode,
  locale: ResolvedLocale,
): EyeCareText {
  return EYE_CARE_TEXT[locale][mode];
}
