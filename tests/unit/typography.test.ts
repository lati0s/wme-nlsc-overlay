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

function parseFontSizes(cssText: string): Array<{ selector: string; sizePx: number }> {
  const results: Array<{ selector: string; sizePx: number }> = [];
  const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, "");
  const ruleRe = /([^{}]+)\{([^{}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = ruleRe.exec(stripped))) {
    const selector = m[1].trim();
    const decls = m[2];
    const sizeMatch = /font-size:\s*([0-9.]+)(px|em|rem)\b/i.exec(decls);
    if (sizeMatch) {
      expect(sizeMatch[2].toLowerCase()).toBe("px");
      results.push({ selector, sizePx: Number(sizeMatch[1]) });
    }
  }
  return results;
}

describe("tiered typography scale", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("enforces tiered font sizes (>=16px reading, 15px UI, >=13px secondary, >=11px badges)", () => {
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
      ...parseFontSizes(sidebarCss),
      ...parseFontSizes(floatboxCss),
      ...parseFontSizes(termsCss),
    ];
    const bySelector = new Map(allSizes.map((r) => [r.selector, r.sizePx]));

    // Reading content & headings
    expect(bySelector.get(".nlsc-modal-body")).toBe(16);
    expect(bySelector.get(".nlsc-modal-body h3")).toBeGreaterThanOrEqual(16);
    expect(bySelector.get(".nlsc-modal-title")).toBeGreaterThanOrEqual(16);
    expect(bySelector.get(".nlsc-panel h4")).toBe(16);

    // Primary UI controls
    expect(bySelector.get(".nlsc-panel")).toBe(15);
    expect(bySelector.get(".nlsc-floatbox")).toBe(15);
    expect(bySelector.get(".nlsc-select")).toBe(15);
    expect(bySelector.get(".nlsc-btn-primary")).toBe(15);
    expect(bySelector.get(".nlsc-eyecare-btn")).toBe(15);
    expect(bySelector.get(".nlsc-floatbox-mode")).toBe(15);
    expect(bySelector.get(".nlsc-popover-label")).toBe(15);

    // Floor check: >=11px for uppercase badges, >=13px for all other text
    for (const { selector, sizePx } of allSizes) {
      if (selector === ".nlsc-dev-badge" || selector === ".nlsc-floatbox-dev") {
        expect(sizePx).toBeGreaterThanOrEqual(11);
      } else {
        expect(sizePx, `${selector} should be >= 13px`).toBeGreaterThanOrEqual(13);
      }
    }
  });
});
