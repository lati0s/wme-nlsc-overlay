import { filterForColor } from "./tint";

export type EyeCareMode = "off" | "paper" | "muted" | "soft-dark";

export interface EyeCareModeDef {
  readonly id: EyeCareMode;
  readonly label: string;
  readonly description: string;
}

export const EYE_CARE_MODES: readonly EyeCareModeDef[] = [
  { id: "off", label: "原色", description: "國土測繪中心原始圖磚配色" },
  { id: "paper", label: "暖紙", description: "柔和米紙色，降低白底刺眼藍光" },
  { id: "muted", label: "霧灰", description: "低彩度霧灰，避免與 WME 彩色道路撞色" },
  { id: "soft-dark", label: "柔暗", description: "深炭灰底色，保留水系藍與綠地色相" },
];

const VALID_MODES = new Set<string>(EYE_CARE_MODES.map((m) => m.id));

export function isEyeCareMode(value: unknown): value is EyeCareMode {
  return typeof value === "string" && VALID_MODES.has(value);
}

/**
 * Aerial / orthophoto layers (`PHOTO*`, `TOPO*PHOTO*`, `Asrs_*`) are real-world
 * imagery: dim gently instead of applying sepia or luminance inversion.
 */
export function isPhotoLayer(code: string): boolean {
  return /PHOTO/i.test(code) || /^Asrs_/i.test(code);
}

export function eyeCareFilter(code: string, mode: EyeCareMode): string {
  if (mode === "off") return "";
  if (isPhotoLayer(code)) {
    switch (mode) {
      case "paper":
        return "brightness(0.84) contrast(1.04)";
      case "muted":
        return "brightness(0.82) contrast(1.05)";
      case "soft-dark":
        return "brightness(0.80) contrast(1.05)";
    }
  }
  switch (mode) {
    case "paper":
      return "brightness(0.90) contrast(1.03) sepia(24%) saturate(0.75)";
    case "muted":
      return "brightness(0.82) contrast(1.08) saturate(0.25)";
    case "soft-dark":
      return "invert(88%) hue-rotate(180deg) brightness(0.96) contrast(1.08) saturate(0.55)";
  }
}

export const EYE_CARE_STYLE_ID = "nlsc-eyecare-styles";

const NLSC_IMG = 'img[src*="://wmts.nlsc.gov.tw/wmts/"]';
const PHOTO_SELECTORS = [
  `${NLSC_IMG}[src*="PHOTO"]`,
  `${NLSC_IMG}[src*="photo"]`,
  `${NLSC_IMG}[src*="Photo"]`,
  `${NLSC_IMG}[src*="/wmts/Asrs_"]`,
  `${NLSC_IMG}[src*="/wmts/ASRS_"]`,
  `${NLSC_IMG}[src*="/wmts/asrs_"]`,
];

export type LayerColorInput =
  | ReadonlyMap<string, string | null | undefined>
  | Record<string, string | null | undefined>;

function escapeCssAttrValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function collectLayerColorEntries(
  layerColors?: LayerColorInput,
): Array<[string, string | null | undefined]> {
  if (!layerColors) return [];
  const entries: Array<[string, string | null | undefined]> =
    layerColors instanceof Map
      ? Array.from(layerColors.entries())
      : Object.entries(layerColors);
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Build a stylesheet targeting individual 256x256 NLSC WMTS `<img>` tiles
 * instead of `tileLayer.div` so Chromium never allocates an oversized offscreen
 * filter texture on panned OL2 layers or flashes unfiltered `olBackBuffer` tiles.
 */
export function buildEyeCareCss(
  mode: EyeCareMode,
  layerColors?: LayerColorInput,
): string {
  const rules: string[] = [];

  if (mode !== "off") {
    const mapFilter = eyeCareFilter("EMAP5", mode);
    if (mapFilter) {
      rules.push(`${NLSC_IMG} { filter: ${mapFilter} !important; }`);
    }
    const photoFilter = eyeCareFilter("PHOTO2", mode);
    if (photoFilter) {
      rules.push(`${PHOTO_SELECTORS.join(",\n")} {\n  filter: ${photoFilter} !important;\n}`);
    }
  }

  for (const [code, color] of collectLayerColorEntries(layerColors)) {
    const tint = filterForColor(code, color ?? null);
    if (!tint) continue;
    const escaped = escapeCssAttrValue(code);
    rules.push(
      `${NLSC_IMG}[src*="/wmts/${escaped}/"] { filter: ${tint} !important; }`,
    );
  }

  return rules.join("\n");
}

/**
 * Synchronize `<style id="nlsc-eyecare-styles">` in `doc` with the active
 * eye-care mode and per-layer tint colors. Idempotent when unchanged.
 */
export function syncEyeCareStyles(
  mode: EyeCareMode,
  layerColors?: LayerColorInput,
  doc: Document = document,
): HTMLStyleElement {
  let styleEl = doc.getElementById(EYE_CARE_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = doc.createElement("style");
    styleEl.id = EYE_CARE_STYLE_ID;
    (doc.head ?? doc.documentElement).appendChild(styleEl);
  }
  const css = buildEyeCareCss(mode, layerColors);
  if (styleEl.textContent !== css) {
    styleEl.textContent = css;
  }
  return styleEl;
}

/**
 * Resolve the effective CSS `filter` for a layer `<div>`:
 * - If the user explicitly assigned a custom tint color (`#RRGGBB`), preserve
 *   that SVG color-matrix tint without inverting or desaturating it.
 * - Otherwise apply the global eye-care filter for `mode`.
 */
export function resolveLayerFilter(
  code: string,
  color: string | null,
  mode: EyeCareMode,
): string {
  const tint = filterForColor(code, color);
  if (tint) return tint;
  return eyeCareFilter(code, mode);
}
