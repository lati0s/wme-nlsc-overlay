/**
 * OGC WMTS `GoogleMapsCompatible` (urn:ogc:def:crs:EPSG::3857) ground
 * resolution at z=0 in meters/pixel (256px tiles):
 *   ScaleDenominator(0) * 0.00028 = 559082264.0287178 * 0.00028 ≈ 156543.0339280410
 */
export const WEB_MERCATOR_RES_Z0 = 156543.0339280410;

/** Deepest zoom level supported by the Waze Map Editor (WME) map view. */
export const WME_MAX_ZOOM = 22;

/**
 * Build the geometric progression `res(z) = WEB_MERCATOR_RES_Z0 / 2^z` for
 * `z = 0..maxZoom` inclusive. Must always start at `z = 0` because OpenLayers
 * 2.x keys `serverResolutions[i]` directly to URL `${z}` index `i`.
 */
export function buildResolutions(maxZoom: number): number[] {
  const out: number[] = [];
  for (let z = 0; z <= maxZoom; z++) {
    out.push(WEB_MERCATOR_RES_Z0 / Math.pow(2, z));
  }
  return out;
}

export interface OlLayerResolutionConfig {
  /** Client zoom resolutions extending down to WME's max zoom (z=0..22). */
  resolutions: number[];
  /** Resolutions actually published by NLSC's WMTS server (z=0..serverMaxZoom). */
  serverResolutions: number[];
  /** Total client zoom levels (`resolutions.length`), overriding OL2 XYZ's default 19. */
  numZoomLevels: number;
  /** Keep layer active across all WME zooms without floating-point boundary drops at z=22. */
  alwaysInRange: true;
}

/**
 * Build the OpenLayers 2.x XYZ resolution config so NLSC tiles remain active
 * and client-upscale cleanly up to WME's zoom 22 without requesting 404 tiles
 * past `serverMaxZoom`.
 */
export function buildLayerResolutionConfig(
  serverMaxZoom: number,
  editorMaxZoom: number = WME_MAX_ZOOM,
): OlLayerResolutionConfig {
  const clientMaxZoom = Math.max(editorMaxZoom, serverMaxZoom);
  const resolutions = buildResolutions(clientMaxZoom);
  const serverResolutions = buildResolutions(serverMaxZoom);
  return {
    resolutions,
    serverResolutions,
    numZoomLevels: resolutions.length,
    alwaysInRange: true,
  };
}
