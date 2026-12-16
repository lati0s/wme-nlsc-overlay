// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  detectWmeLocale,
  formatLayerOptionText,
  formatLayerTitle,
  formatLayerTooltip,
  resolveLocale,
} from "../../src/i18n";
import { NlscController } from "../../src/controller";
import type { NlscLayer } from "../../src/layers";
import type { NlscState } from "../../src/state";
import { renderSidebar } from "../../src/sidebar";
import { createFloatingBox } from "../../src/floatbox";

const makeLayer = (
  code: string,
  title: string,
  format: "jpeg" | "png" = "jpeg",
): NlscLayer => ({
  code,
  title,
  format,
  name: `${code} · ${format} · ${title}`,
  minZoom: 0,
  maxZoom: 19,
  attribution: "NLSC",
  defaultOpacity: 0.5,
});

const makeState = (language: NlscState["language"] = "auto"): NlscState => ({
  visible: { EMAP5: true, CUSTOM_115: false },
  opacity: {},
  color: {},
  aboveCode: null,
  userLayers: [],
  removedDefaults: [],
  layerOrder: ["EMAP5", "CUSTOM_115"],
  floatBox: { enabled: true, opacity: 0.9, x: null, y: null },
  eyeCareMode: "off",
  language,
});

describe("i18n", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    localStorage.clear();
  });

  it("resolves locale from user preference and detected WME locale", () => {
    expect(resolveLocale("zh-TW", "en-US")).toBe("zh-TW");
    expect(resolveLocale("en", "zh-TW")).toBe("en");

    expect(resolveLocale("auto", "zh-TW")).toBe("zh-TW");
    expect(resolveLocale("auto", "zh-Hant")).toBe("zh-TW");
    expect(resolveLocale("auto", "en-US")).toBe("en");
    expect(resolveLocale("auto", "ja")).toBe("en");

    // Standalone tests/environments default safely to zh-TW.
    expect(resolveLocale("auto", undefined)).toBe("zh-TW");
    expect(resolveLocale(undefined, null)).toBe("zh-TW");
    expect(resolveLocale("auto", "")).toBe("zh-TW");
  });

  it("detects WME locale in priority order and tolerates missing SDK modules", () => {
    expect(
      detectWmeLocale(
        { Settings: { getLocale: () => ({ localeCode: "en-US" }) } },
        { I18n: { currentLocale: () => "zh-TW" } },
      ),
    ).toBe("en-US");

    expect(
      detectWmeLocale(
        {
          Settings: {
            getLocale: () => {
              throw new Error("unavailable");
            },
          },
        },
        { I18n: { currentLocale: () => "en" } },
      ),
    ).toBe("en");

    expect(
      detectWmeLocale(undefined, {
        location: { pathname: "/en-US/editor" },
      }),
    ).toBe("en-US");

    expect(
      detectWmeLocale(undefined, {
        location: { pathname: "/zh-TW/editor" },
      }),
    ).toBe("zh-TW");

    expect(
      detectWmeLocale(undefined, {
        navigator: { language: "en-GB" },
      }),
    ).toBe("en-GB");
  });

  it("uses Approach A for layer names: English for known codes, Chinese fallback for dynamic catalog layers", () => {
    const emap5 = makeLayer("EMAP5", "臺灣通用電子地圖(等高線+門牌)");
    const town = makeLayer("TOWN", "鄉鎮區界", "png");
    const custom = makeLayer("CUSTOM_115", "115年專案正射影像");

    expect(formatLayerTitle(emap5, "zh-TW")).toBe("臺灣通用電子地圖(等高線+門牌)");
    expect(formatLayerTitle(emap5, "en")).toBe("Taiwan e-Map (Contours + House Numbers)");
    expect(formatLayerTooltip(town, "en")).toBe("Township / District Boundaries (鄉鎮區界)");
    expect(formatLayerOptionText(emap5, "en")).toBe(
      "EMAP5 · jpeg · Taiwan e-Map (Contours + House Numbers)",
    );

    // Unknown catalog layer falls back to official Chinese title.
    expect(formatLayerTitle(custom, "en")).toBe("115年專案正射影像");
    expect(formatLayerTooltip(custom, "en")).toBe("115年專案正射影像");
    expect(formatLayerOptionText(custom, "en")).toBe(custom.name);
  });

  it("live-switches Sidebar, Floating Box, and Terms Dialog between English and Traditional Chinese", () => {
    const emap5 = makeLayer("EMAP5", "臺灣通用電子地圖(等高線+門牌)");
    const town = makeLayer("TOWN", "鄉鎮區界", "png");
    const custom = makeLayer("CUSTOM_115", "115年專案正射影像");
    const allLayers = [emap5, town, custom];
    const byCode = new Map(allLayers.map((l) => [l.code, l]));

    const state = makeState("auto");
    const controller = new NlscController(
      state,
      allLayers.map((layer) => ({
        layer,
        setLayerVisible: vi.fn(),
        setLayerOpacity: vi.fn(),
        setLayerColor: vi.fn(),
      })),
      "zh-TW",
    );

    const floatRoot = document.createElement("div");
    const box = createFloatingBox({
      controller,
      state,
      getLayer: (code) => byCode.get(code),
      root: floatRoot,
      devMode: true,
    });

    const tabLabel = document.createElement("div");
    const tabPane = document.createElement("div");
    document.body.appendChild(tabPane);

    renderSidebar(tabLabel, tabPane, [emap5, custom], controller, state, {
      catalog: allLayers,
      addUserLayer: vi.fn(),
      removeUserLayer: vi.fn(),
      boxControls: box.controls,
      devMode: true,
    });

    const langBtn = (pref: string) =>
      tabPane.querySelector(`.nlsc-lang-btn[data-lang="${pref}"]`) as HTMLButtonElement;
    const addBtn = tabPane.querySelector(".nlsc-btn-primary") as HTMLButtonElement;
    const select = tabPane.querySelector(".nlsc-select") as HTMLSelectElement;
    const eyeHeading = tabPane.querySelector(".nlsc-eyecare-settings h4") as HTMLElement;
    const floatHeading = tabPane.querySelector(".nlsc-floatbox-settings h4") as HTMLElement;
    const langHeading = tabPane.querySelector(".nlsc-lang-settings h4") as HTMLElement;
    const termsBtn = tabPane.querySelector(".nlsc-terms-link") as HTMLButtonElement;

    // Initial auto -> zh-TW
    expect(controller.getLocale()).toBe("zh-TW");
    expect(addBtn.textContent).toBe("新增");
    expect(eyeHeading.textContent).toBe("護眼模式");
    expect(floatHeading.textContent).toBe("懸浮視窗");
    expect(langHeading.textContent).toBe("介面語言");
    expect(termsBtn.textContent).toBe("服務使用條款");
    expect(langBtn("auto").getAttribute("aria-pressed")).toBe("true");

    // Switch live to English
    langBtn("en").click();
    expect(state.language).toBe("en");
    expect(controller.getLocale()).toBe("en");
    expect(langBtn("en").getAttribute("aria-pressed")).toBe("true");
    expect(addBtn.textContent).toBe("Add");
    expect(select.options[0].textContent).toBe("Select a layer…");
    expect(select.options[1].textContent).toBe(
      "TOWN · png · Township / District Boundaries",
    );
    expect(eyeHeading.textContent).toBe("Eye-Care Mode");
    expect(floatHeading.textContent).toBe("Floating Panel");
    expect(langHeading.textContent).toBe("Language");
    expect(termsBtn.textContent).toBe("Terms of Service");

    const rowTitles = Array.from(tabPane.querySelectorAll(".nlsc-name-title")).map(
      (el) => el.textContent,
    );
    expect(rowTitles).toEqual([
      "Taiwan e-Map (Contours + House Numbers)",
      "115年專案正射影像",
    ]);

    const floatModes = Array.from(
      floatRoot.querySelectorAll(".nlsc-floatbox-mode"),
    ).map((el) => el.textContent);
    expect(floatModes).toEqual(["Off", "Paper", "Muted", "Dark"]);
    const floatLabels = Array.from(
      floatRoot.querySelectorAll(".nlsc-floatbox-label"),
    ).map((el) => el.textContent);
    expect(floatLabels).toEqual([
      "Taiwan e-Map (Contours + House Numbers)",
      "115年專案正射影像",
    ]);

    // Open Terms Dialog in English
    termsBtn.click();
    expect(document.querySelector(".nlsc-modal-title")?.textContent).toBe(
      "Terms of Service",
    );
    expect(document.querySelector(".nlsc-modal-body")?.textContent).toContain(
      "bulk downloading is prohibited",
    );
    (document.querySelector(".nlsc-modal-close") as HTMLButtonElement).click();

    // Switch live back to zh-TW
    langBtn("zh-TW").click();
    expect(controller.getLocale()).toBe("zh-TW");
    expect(addBtn.textContent).toBe("新增");
    expect(eyeHeading.textContent).toBe("護眼模式");
    expect(floatHeading.textContent).toBe("懸浮視窗");
    expect(termsBtn.textContent).toBe("服務使用條款");
    expect(
      Array.from(tabPane.querySelectorAll(".nlsc-name-title")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["臺灣通用電子地圖(等高線+門牌)", "115年專案正射影像"]);
    expect(
      Array.from(floatRoot.querySelectorAll(".nlsc-floatbox-mode")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["原色", "暖紙", "霧灰", "柔暗"]);
  });
});
