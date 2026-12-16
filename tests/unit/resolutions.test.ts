import { describe, expect, it } from "vitest";
import {
  WEB_MERCATOR_RES_Z0,
  WME_MAX_ZOOM,
  buildLayerResolutionConfig,
  buildResolutions,
} from "../../src/resolutions";

describe("resolutions", () => {
  it("matches OGC WMTS GoogleMapsCompatible z=0 resolution", () => {
    const ogcScaleDenomZ0 = 559082264.0287178;
    const ogcPixelSizeM = 0.00028;
    expect(WEB_MERCATOR_RES_Z0).toBeCloseTo(ogcScaleDenomZ0 * ogcPixelSizeM, 10);
  });

  it("buildResolutions generates 0..maxZoom inclusive", () => {
    const res = buildResolutions(3);
    expect(res).toHaveLength(4);
    expect(res[0]).toBe(WEB_MERCATOR_RES_Z0);
    expect(res[3]).toBe(WEB_MERCATOR_RES_Z0 / 8);
  });

  it("buildLayerResolutionConfig(19) extends client resolutions to WME z=22 while capping serverResolutions at 19", () => {
    const cfg = buildLayerResolutionConfig(19);
    expect(WME_MAX_ZOOM).toBe(22);
    expect(cfg.serverResolutions).toHaveLength(20); // z=0..19
    expect(cfg.resolutions).toHaveLength(23); // z=0..22
    expect(cfg.numZoomLevels).toBe(23);
    expect(cfg.alwaysInRange).toBe(true);
    expect(cfg.resolutions[22]).toBe(WEB_MERCATOR_RES_Z0 / Math.pow(2, 22));
    expect(cfg.serverResolutions[19]).toBe(WEB_MERCATOR_RES_Z0 / Math.pow(2, 19));
  });

  it("extends client resolutions when serverMaxZoom exceeds WME_MAX_ZOOM", () => {
    const cfg = buildLayerResolutionConfig(23);
    expect(cfg.serverResolutions).toHaveLength(24);
    expect(cfg.resolutions).toHaveLength(24);
    expect(cfg.numZoomLevels).toBe(24);
  });
});
