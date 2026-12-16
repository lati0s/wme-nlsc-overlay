// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  EYE_CARE_MODES,
  EYE_CARE_STYLE_ID,
  buildEyeCareCss,
  eyeCareFilter,
  isEyeCareMode,
  isPhotoLayer,
  resolveLayerFilter,
  syncEyeCareStyles,
} from "../../src/eyecare";

describe("eyecare", () => {
  it("exposes the four eye-care modes in order", () => {
    expect(EYE_CARE_MODES.map((m) => m.id)).toEqual([
      "off",
      "paper",
      "muted",
      "soft-dark",
    ]);
    expect(EYE_CARE_MODES.map((m) => m.label)).toEqual([
      "原色",
      "暖紙",
      "霧灰",
      "柔暗",
    ]);
  });

  it("validates eye-care mode identifiers", () => {
    for (const m of EYE_CARE_MODES) {
      expect(isEyeCareMode(m.id)).toBe(true);
    }
    expect(isEyeCareMode("night-blue")).toBe(false);
    expect(isEyeCareMode("invalid")).toBe(false);
    expect(isEyeCareMode(null)).toBe(false);
    expect(isEyeCareMode(123)).toBe(false);
  });

  it("identifies aerial / orthophoto layers so they are not inverted", () => {
    expect(isPhotoLayer("PHOTO2")).toBe(true);
    expect(isPhotoLayer("PHOTO_MIX")).toBe(true);
    expect(isPhotoLayer("TOPO05KPHOTO_115")).toBe(true);
    expect(isPhotoLayer("Asrs_20251004_1")).toBe(true);

    expect(isPhotoLayer("EMAP5")).toBe(false);
    expect(isPhotoLayer("TOWN")).toBe(false);
    expect(isPhotoLayer("CITY")).toBe(false);
  });

  it("computes CSS filters per mode and dims photo layers without inverting", () => {
    expect(eyeCareFilter("EMAP5", "off")).toBe("");
    expect(eyeCareFilter("PHOTO2", "off")).toBe("");

    expect(eyeCareFilter("EMAP5", "paper")).toContain("sepia");
    expect(eyeCareFilter("EMAP5", "muted")).toContain("saturate");
    expect(eyeCareFilter("EMAP5", "soft-dark")).toContain("invert");

    for (const mode of ["paper", "muted", "soft-dark"] as const) {
      const f = eyeCareFilter("PHOTO2", mode);
      expect(f).toContain("brightness");
      expect(f).not.toContain("invert");
      expect(f).not.toContain("sepia");
    }
  });

  it("preserves explicit custom tint color over eye-care filter", () => {
    if (typeof globalThis.CSS === "undefined") {
      (globalThis as unknown as { CSS: { escape: (s: string) => string } }).CSS = {
        escape: (s: string) => s,
      };
    }
    const tinted = resolveLayerFilter("TOWN", "#ff3b30", "soft-dark");
    expect(tinted).toBe("url(#nlsc-tint-TOWN)");

    const untinted = resolveLayerFilter("TOWN", null, "soft-dark");
    expect(untinted).toBe(eyeCareFilter("TOWN", "soft-dark"));
  });

  describe("per-tile stylesheet generation", () => {
    beforeEach(() => {
      document.head.innerHTML = "";
      document.body.innerHTML = "";
      if (typeof globalThis.CSS === "undefined") {
        (globalThis as unknown as { CSS: { escape: (s: string) => string } }).CSS = {
          escape: (s: string) => s,
        };
      }
    });

    it("produces empty CSS for mode 'off' without tints and only tint rules when tinted", () => {
      expect(buildEyeCareCss("off")).toBe("");
      expect(buildEyeCareCss("off", { TOWN: null })).toBe("");

      const tintedOnly = buildEyeCareCss("off", { TOWN: "#ff3b30" });
      expect(tintedOnly).toContain('img[src*="://wmts.nlsc.gov.tw/wmts/"][src*="/wmts/TOWN/"]');
      expect(tintedOnly).toContain("filter: url(#nlsc-tint-TOWN) !important;");
      expect(tintedOnly).not.toContain("invert(");
    });

    it("emits general map, photo dimming, and per-layer tint rules for soft-dark", () => {
      const css = buildEyeCareCss("soft-dark", new Map([["TOWN", "#ff3b30"]]));
      const style = document.createElement("style");
      style.textContent = css;
      document.head.appendChild(style);

      const mkImg = (code: string) => {
        const img = document.createElement("img");
        img.src = `https://wmts.nlsc.gov.tw/wmts/${code}/default/GoogleMapsCompatible/15/14023/27431`;
        document.body.appendChild(img);
        return img;
      };

      const emap = mkImg("EMAP5");
      const photo2 = mkImg("PHOTO2");
      const topoPhoto = mkImg("TOPO05KPHOTO_115");
      const asrs = mkImg("Asrs_20251004_1");
      const town = mkImg("TOWN");
      const other = document.createElement("img");
      other.src = "https://tile.openstreetmap.org/15/1/2.png";
      document.body.appendChild(other);

      expect(getComputedStyle(emap).filter).toBe(eyeCareFilter("EMAP5", "soft-dark"));
      expect(getComputedStyle(photo2).filter).toBe(eyeCareFilter("PHOTO2", "soft-dark"));
      expect(getComputedStyle(topoPhoto).filter).toBe(eyeCareFilter("TOPO05KPHOTO_115", "soft-dark"));
      expect(getComputedStyle(asrs).filter).toBe(eyeCareFilter("Asrs_20251004_1", "soft-dark"));
      expect(getComputedStyle(town).filter).toBe("url(#nlsc-tint-TOWN)");
      expect(getComputedStyle(other).filter).toBe("");
    });

    it("does not let EMAP5 tint selector match EMAP5_OPENDATA", () => {
      const css = buildEyeCareCss("off", { EMAP5: "#34c759" });
      const style = document.createElement("style");
      style.textContent = css;
      document.head.appendChild(style);

      const emap5 = document.createElement("img");
      emap5.src = "https://wmts.nlsc.gov.tw/wmts/EMAP5/default/GoogleMapsCompatible/15/14023/27431";
      const opendata = document.createElement("img");
      opendata.src = "https://wmts.nlsc.gov.tw/wmts/EMAP5_OPENDATA/default/GoogleMapsCompatible/15/14023/27431";
      document.body.append(emap5, opendata);

      expect(getComputedStyle(emap5).filter).toBe("url(#nlsc-tint-EMAP5)");
      expect(getComputedStyle(opendata).filter).toBe("");
    });

    it("creates, updates idempotently, and clears <style id='nlsc-eyecare-styles'>", () => {
      const el1 = syncEyeCareStyles("paper");
      expect(el1.id).toBe(EYE_CARE_STYLE_ID);
      expect(document.head.contains(el1)).toBe(true);
      expect(el1.textContent).toContain("sepia(24%)");

      const el2 = syncEyeCareStyles("paper");
      expect(el2).toBe(el1);

      const el3 = syncEyeCareStyles("off");
      expect(el3).toBe(el1);
      expect(el3.textContent).toBe("");
    });
  });
});
