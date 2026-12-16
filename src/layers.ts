// NLSC WMTS template: https://wmts.nlsc.gov.tw/wmts/{LAYER}/default/GoogleMapsCompatible/{z}/{y}/{x}  (note: {y} before {x} — WMTS axis order, NOT slippy)

/** Metadata for a single NLSC WMTS layer. */
export interface NlscLayer {
  /** NLSC WMTS layer identifier (e.g., "EMAP"). */
  code: string;
  /** Human-readable display name shown in the WME sidebar dropdown. */
  name: string;
  /** WMTS layer Title (display only). */
  title: string;
  /** Tile image format, lowercase short form: "jpeg" or "png". */
  format: "jpeg" | "png";
  /** Minimum zoom level the server publishes tiles for. */
  minZoom: number;
  /**
   * Maximum zoom level the server publishes tiles for. WME's editor map zooms
   * down to z=22 on close-up views; the OL layer combines `resolutions`
   * extending to z=22 with `serverResolutions` capped at `maxZoom`, so OL stays
   * in range and upscales the deepest server tile instead of issuing 404s or
   * dropping out of range at z=20..22.
   *
   * NLSC's shared `GoogleMapsCompatible` TileMatrixSet in `WMTSCapabilities.xml`
   * declares z=0..19 without per-layer `<TileMatrixSetLimits>`, so known
   * per-layer caps from `Wmts_ajax_main.jsp` are recorded in
   * `NLSC_MAX_ZOOM_BY_CODE` and applied to both seed defaults and catalog layers.
   */
  maxZoom: number;
  /** Attribution text shown on the map. */
  attribution: string;
  /** Initial opacity, 0.0–1.0. */
  defaultOpacity: number;
}

const NLSC_ATTRIBUTION = "© 內政部國土測繪中心 NLSC";

/**
 * Official per-layer native maximum zoom levels published by NLSC at
 * https://maps.nlsc.gov.tw/S09SOA/pro/Wmts_ajax_main.jsp.
 * Because `WMTSCapabilities.xml` omits per-layer `<TileMatrixSetLimits>` and
 * points every layer to `GoogleMapsCompatible` (0..19), clamping against this
 * map keeps layers like CITY/TOWN (17) from requesting blank tiles past their
 * native cap and lets OpenLayers client-upscale them up to WME z=22.
 */
export const NLSC_MAX_ZOOM_BY_CODE: Readonly<Record<string, number>> = {
  EMAP: 19,
  EMAP5: 19,
  EMAP6: 19,
  EMAP5_OPENDATA: 15,
  EMAP6_OPENDATA: 15,
  EMAP2: 19,
  EMAP8: 19,
  LANDSECT: 18,
  LUIMAP: 18,
  MB5000: 16,
  PHOTO2: 19,
  SCHOOL: 19,
  ConvenienceStore: 19,
  CITY: 17,
  TOWN: 17,
  Village: 19,
  B5000: 18,
  B25000: 16,
  B50000: 15,
  B100000: 14,
  DMAPS: 19,
};

/**
 * First-install seed layers. Pre-registered on a fresh state, but user-removable
 * via the sidebar ✕ button. Once removed, they can be re-added from the catalog
 * dropdown like any other catalog layer.
 */
export const NLSC_LAYERS: readonly NlscLayer[] = [
  {
    code: "EMAP5",
    title: "臺灣通用電子地圖(等高線+門牌)",
    format: "jpeg",
    name: "EMAP5 · jpeg · 臺灣通用電子地圖(等高線+門牌)",
    minZoom: 0,
    maxZoom: NLSC_MAX_ZOOM_BY_CODE.EMAP5,
    attribution: NLSC_ATTRIBUTION,
    defaultOpacity: 0.5,
  },
  {
    code: "TOWN",
    title: "鄉鎮區界",
    format: "png",
    name: "TOWN · png · 鄉鎮區界",
    minZoom: 0,
    maxZoom: NLSC_MAX_ZOOM_BY_CODE.TOWN,
    attribution: NLSC_ATTRIBUTION,
    defaultOpacity: 0.7,
  },
  {
    code: "CITY",
    title: "縣市界",
    format: "png",
    name: "CITY · png · 縣市界",
    minZoom: 0,
    maxZoom: NLSC_MAX_ZOOM_BY_CODE.CITY,
    attribution: NLSC_ATTRIBUTION,
    defaultOpacity: 0.7,
  },
];

export { NLSC_ATTRIBUTION };
