// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderSidebar } from "../../src/sidebar";
import { createFloatingBox } from "../../src/floatbox";
import { openTermsDialog } from "../../src/terms";
import { NlscController } from "../../src/controller";
import type { NlscLayer } from "../../src/layers";
import type { NlscState } from "../../src/state";

const makeLayer = (code: string): NlscLayer => ({
  code,
  name: `${code} · jpeg · ${code}`,
  title: code,
  format: "jpeg",
  minZoom: 0,
  maxZoom: 19,
  attribution: "NLSC",
  defaultOpacity: 0.5,
});

const makeState = (): NlscState => ({
  visible: {},
  opacity: {},
  color: {},
  aboveCode: null,
  userLayers: [],
  removedDefaults: [],
  layerOrder: ["EMAP5"],
  floatBox: { enabled: true, opacity: 0.9, x: null, y: null },
  eyeCareMode: "off",
});

function parseFontSizes(cssText: string, basePx = 15): Array<{ selector: string; sizePx: number }> {
  const results: Array<{ selector: string; sizePx: number }> = [];
  const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, "");
  const ruleRe = /([^{}]+)\{([^{}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = ruleRe.exec(stripped))) {
    const selector = m[1].trim();
    const decls = m[2];
    const declMatch = /font-size:\s*([^;]+);/i.exec(decls);
    if (!declMatch) continue;
    const expr = declMatch[1].trim();
    const literalMatch = /^([0-9.]+)px$/i.exec(expr);
    const varMatch = /^var\(--nlsc-font-base,\s*([0-9.]+)px\)$/i.exec(expr);
    const calcMatch = /^calc\(var\(--nlsc-font-base,\s*([0-9.]+)px\)\s*\*\s*([0-9.]+)\)$/i.exec(expr);
    if (literalMatch) {
      results.push({ selector, sizePx: Number(literalMatch[1]) });
    } else if (varMatch) {
      expect(Number(varMatch[1])).toBe(15);
      results.push({ selector, sizePx: basePx });
    } else if (calcMatch) {
      expect(Number(calcMatch[1])).toBe(15);
      results.push({ selector, sizePx: Math.round(basePx * Number(calcMatch[2])) });
    } else {
      throw new Error(`Unexpected font-size expression for ${selector}: ${expr}`);
    }
  }
  return results;
}

describe("tiered typography scale", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    document.documentElement.style.removeProperty("--nlsc-font-base");
  });

  it("enforces proportional tiered font sizes driven by --nlsc-font-base", () => {
    const layer = makeLayer("EMAP5");
    const state = makeState();
    const controller = new NlscController(state, [
      {
        layer,
        setLayerVisible: vi.fn(),
        setLayerOpacity: vi.fn(),
        setLayerColor: vi.fn(),
      },
    ]);

    const tabLabel = document.createElement("div");
    const tabPane = document.createElement("div");
    document.body.appendChild(tabPane);

    renderSidebar(tabLabel, tabPane, [layer], controller, state, {
      catalog: [layer],
      addUserLayer: vi.fn(),
      removeUserLayer: vi.fn(),
    });
    createFloatingBox({
      controller,
      state,
      getLayer: () => layer,
      root: document.createElement("div"),
    });
    openTermsDialog();

    const sidebarCss = document.getElementById("nlsc-styles")?.textContent ?? "";
    const floatboxCss = document.getElementById("nlsc-floatbox-styles")?.textContent ?? "";
    const termsCss = document.getElementById("nlsc-terms-styles")?.textContent ?? "";

    expect(sidebarCss).toBeTruthy();
    expect(floatboxCss).toBeTruthy();
    expect(termsCss).toBeTruthy();

    const allSizes = [
      ...parseFontSizes(sidebarCss, 15),
      ...parseFontSizes(floatboxCss, 15),
      ...parseFontSizes(termsCss, 15),
    ];
    const bySelector = new Map(allSizes.map((r) => [r.selector, r.sizePx]));

    // Reading content & headings (base 15px)
    expect(bySelector.get(".nlsc-modal-body")).toBe(16);
    expect(bySelector.get(".nlsc-modal-body h3")).toBeGreaterThanOrEqual(16);
    expect(bySelector.get(".nlsc-modal-title")).toBeGreaterThanOrEqual(16);
    expect(bySelector.get(".nlsc-panel h4")).toBe(16);

    // Primary UI controls
    expect(bySelector.get(".nlsc-panel")).toBe(15);
    expect(bySelector.get(".nlsc-floatbox")).toBe(13);
    expect(bySelector.get(".nlsc-select")).toBe(15);
    expect(bySelector.get(".nlsc-btn-primary")).toBe(15);
    expect(bySelector.get(".nlsc-eyecare-btn, .nlsc-lang-btn")).toBe(15);
    expect(bySelector.get(".nlsc-floatbox-mode")).toBe(13);
    expect(bySelector.get(".nlsc-popover-label")).toBe(15);

    // Floor check: >=11px for uppercase badges, >=13px for all other text
    for (const { selector, sizePx } of allSizes) {
      if (selector === ".nlsc-dev-badge" || selector === ".nlsc-floatbox-dev") {
        expect(sizePx).toBeGreaterThanOrEqual(11);
      } else {
        expect(sizePx, `${selector} should be >= 13px`).toBeGreaterThanOrEqual(13);
      }
    }

    // Live proportional font scaling via sidebar slider & controller
    expect(document.documentElement.style.getPropertyValue("--nlsc-font-base")).toBe("15px");
    const fontSlider = tabPane.querySelector(".nlsc-font-slider") as HTMLInputElement;
    const fontValue = tabPane.querySelector(".nlsc-font-value") as HTMLElement;
    expect(fontSlider).not.toBeNull();
    expect(fontSlider.value).toBe("15");
    expect(fontValue.textContent).toBe("15px");

    fontSlider.value = "18";
    fontSlider.dispatchEvent(new Event("input"));
    expect(controller.getFontSize()).toBe(18);
    expect(state.fontSize).toBe(18);
    expect(fontValue.textContent).toBe("18px");
    expect(document.documentElement.style.getPropertyValue("--nlsc-font-base")).toBe("18px");

    controller.setFontSize(16);
    expect(fontSlider.value).toBe("16");
    expect(fontValue.textContent).toBe("16px");
    expect(document.documentElement.style.getPropertyValue("--nlsc-font-base")).toBe("16px");

    // Double-click resets back to 15px default.
    fontValue.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(controller.getFontSize()).toBe(15);
    expect(document.documentElement.style.getPropertyValue("--nlsc-font-base")).toBe("15px");
  });
});
