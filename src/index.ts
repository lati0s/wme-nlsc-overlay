/// <reference types="wme-sdk-typings" />
import { NLSC_LAYERS, type NlscLayer } from "./layers";
import { fetchCatalog } from "./catalog";
import { loadState, saveState } from "./state";
import { renderSidebar } from "./sidebar";
import { createFloatingBox } from "./floatbox";
import { NlscController, type LayerBinding } from "./controller";
import { syncEyeCareStyles } from "./eyecare";
import { restackLayers } from "./restack";
import { isAllowedWmeHost } from "./host";
import { detectDevMode, type GmInfoLike } from "./dev";
import { detectWmeLocale } from "./i18n";
import { buildLayerResolutionConfig } from "./resolutions";

/**
 * WME NLSC Overlay — Entry point
 *
 * Phases 1–4: gate to top frame, await SDK, register NLSC tile layers on the WME
 * OpenLayers map, render sidebar UI with visibility + opacity controls persisted to
 * localStorage, and integrate with the WME LayerSwitcher panel (bidirectional sync).
 */

const SCRIPT_ID = "wme-nlsc-overlay";
const SCRIPT_NAME = "WME NLSC Overlay";

// Injected at build time by rollup.config.mjs (intro = `const __SCRIPT_VERSION__ = …`).
// Sourced from package.json so it stays in sync with the metablock @version
// without any runtime dependency on GM_info (which isn't reliably exposed
// when the script declares @grant).
declare const __SCRIPT_VERSION__: string;
declare const __SCRIPT_DEV__: boolean;
declare const GM_info: GmInfoLike | undefined;
const SCRIPT_VERSION =
  typeof __SCRIPT_VERSION__ === "string" ? __SCRIPT_VERSION__ : "";

(async () => {
  // WME SDK is never in nested frames; bail to avoid noise.
  if (window.top !== window.self) return;
  if (!isAllowedWmeHost(window.location.hostname)) return;

  const uw: any = (window as any).unsafeWindow ?? window;
  const isDev = detectDevMode({
    buildDev: typeof __SCRIPT_DEV__ === "boolean" ? __SCRIPT_DEV__ : false,
    gmInfo: typeof GM_info === "object" && GM_info !== null ? GM_info : undefined,
    pageWindow: uw,
  });

  console.log(`[${SCRIPT_ID}] loaded${isDev ? " (dev mode)" : ""}`);

  // Under Tampermonkey, `window` is a sandboxed proxy and the WME globals
  // (`SDK_INITIALIZED`, `getWmeSdk`, `OL`, `W`) only live on the real page
  // window, which `@grant unsafeWindow` exposes as `unsafeWindow`. Direct
  // `window.SDK_INITIALIZED` returns `undefined` in the sandbox, so the
  // script awaits `undefined` (resolves to `undefined`), then `getWmeSdk`
  // is `undefined` and the script throws before reaching `registerScriptTab`
  // — the userscript silently fails to add its tab.

  await uw.SDK_INITIALIZED;
  const sdk = uw.getWmeSdk({ scriptId: SCRIPT_ID, scriptName: SCRIPT_NAME });
  console.log(`[${SCRIPT_ID}] wme ready`, sdk);

  // WME exposes the OpenLayers 2.x namespace as `OpenLayers` (older builds also
  // mirrored it as `OL`), and the OL map via the `W.map.getOLMap()` method
  // (older builds exposed it as the `W.map.olMap` property). Probe both so the
  // script keeps working across WME revisions.
  const OL = uw.OL ?? uw.OpenLayers;
  const olMap = uw.W?.map?.getOLMap?.() ?? uw.W?.map?.olMap;
  if (!OL || !olMap) {
    console.warn(`[${SCRIPT_ID}] OpenLayers or W.map.olMap unavailable; skipping tile registration`);
    return;
  }

  const state = loadState();

  // Per-tile filters are injected via `<style id="nlsc-eyecare-styles">`
  // targeting individual 256x256 NLSC `<img>` nodes rather than `tileLayer.div`
  // so Chromium never allocates oversized filter textures when OL2 pans
  // `layerContainerDiv`, and clears any leftover container-level filter.
  const activeLayerColors = new Map<string, string | null>();
  const refreshFilterStyles = (): void => {
    syncEyeCareStyles(state.eyeCareMode ?? "off", activeLayerColors);
  };

  const applyFilter = (tileLayer: any, code: string, color: string | null): void => {
    const div = tileLayer?.div as HTMLElement | undefined;
    if (div && div.style.filter) {
      div.style.filter = "";
    }
    activeLayerColors.set(code, color);
    refreshFilterStyles();
  };

  // OL tile layers indexed by NLSC code so the restacker can look them up
  // without scanning olMap.layers. Defaults + user-added entries both register
  // here via createTileLayer.
  const tileLayersByCode = new Map<string, any>();
  const activatedLayers = new Set<string>();
  const pendingVisTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let syncingCheckbox = false;

  // Re-stack every NLSC overlay around the editor band (algorithm lives in
  // ./restack so it can be unit-tested). Called at startup, on order changes,
  // and on olMap addlayer/removelayer events further below. At most one layer
  // is promoted above editor objects (roads, places, hazards) at a time —
  // state.aboveCode holds that slot, enforced by the controller's radio
  // semantics.
  const aboveSet = (): Set<string> =>
    state.aboveCode ? new Set([state.aboveCode]) : new Set();
  const restackAll = (): void => {
    restackLayers(olMap, tileLayersByCode, state.layerOrder, aboveSet());
  };

  // NLSC WMTS axis order is /{z}/{y}/{x} — not slippy /{z}/{x}/{y}. OL 2.x
  // XYZ expands `${z}` / `${x}` / `${y}` placeholders verbatim, so swapping
  // x and y in the template handles the axis order naturally.
  const createTileLayer = (
    layer: NlscLayer,
    visible: boolean,
    opacity: number,
    color: string | null,
  ): any => {
    const urlTemplate =
      `https://wmts.nlsc.gov.tw/wmts/${layer.code}/default/GoogleMapsCompatible/\${z}/\${y}/\${x}`;
    const tileLayer = new OL.Layer.XYZ(layer.name, urlTemplate, {
      sphericalMercator: true,
      isBaseLayer: false,
      opacity,
      visibility: visible,
      attribution: layer.attribution,
      // Extend client resolutions to WME's zoom 22 while capping `serverResolutions`
      // at the server's published `maxZoom` so OL2 upscales z=19 tiles at z=20..22
      // without dropping out of range or issuing 404s.
      ...buildLayerResolutionConfig(layer.maxZoom),
    });
    tileLayer.nlscCode = layer.code;
    olMap.addLayer(tileLayer);
    tileLayersByCode.set(layer.code, tileLayer);
    if (visible) activatedLayers.add(layer.code);
    applyFilter(tileLayer, layer.code, color);
    return tileLayer;
  };

  // Track which checkbox names we successfully registered with the SDK, so
  // remove/setChecked calls don't blow up on names the SDK never accepted.
  const registeredCheckboxes = new Set<string>();
  const safeAddCheckbox = (name: string, isChecked: boolean): void => {
    try {
      sdk.LayerSwitcher.addLayerCheckbox({ name, isChecked });
      registeredCheckboxes.add(name);
    } catch (err) {
      // Most common cause: InvalidStateError on a duplicate name. The sidebar
      // row is the primary UI surface, so we keep going rather than aborting.
      console.warn(`[${SCRIPT_ID}] addLayerCheckbox(${name}) failed`, err);
    }
  };

  // Instant visual toggle before paint, followed by coalesced async commit
  // of OpenLayers tile loading and WME LayerSwitcher sync so rapid clicks in
  // the floating box / sidebar never block on synchronous map/UI redraws.
  const scheduleLayerVisibilityCommit = (
    layer: NlscLayer,
    tileLayer: any,
    visible: boolean,
  ): void => {
    const div = tileLayer.div as HTMLElement | undefined;
    if (div) {
      if (!visible) {
        div.style.display = "none";
      } else if (activatedLayers.has(layer.code)) {
        div.style.display = "";
      }
    }
    if (pendingVisTimers.has(layer.code)) return;
    const timer = setTimeout(() => {
      pendingVisTimers.delete(layer.code);
      if (tileLayersByCode.get(layer.code) !== tileLayer) return;
      const want = Boolean(state.visible[layer.code]);
      if (want) activatedLayers.add(layer.code);
      tileLayer.setVisibility(want);
      if (registeredCheckboxes.has(layer.name)) {
        syncingCheckbox = true;
        try {
          if (sdk.LayerSwitcher.isLayerCheckboxChecked?.({ name: layer.name }) !== want) {
            sdk.LayerSwitcher.setLayerCheckboxChecked({ name: layer.name, isChecked: want });
          }
        } catch {
          // checkbox may have been removed; ignore.
        } finally {
          syncingCheckbox = false;
        }
      }
    }, 0);
    pendingVisTimers.set(layer.code, timer);
  };

  const bindingFor = (layer: NlscLayer, tileLayer: any): LayerBinding => ({
    layer,
    setLayerVisible: (v) => scheduleLayerVisibilityCommit(layer, tileLayer, v),
    setLayerOpacity: (o) => tileLayer.setOpacity(o),
    setLayerColor: (c) => applyFilter(tileLayer, layer.code, c),
  });

  // Defaults the user has explicitly removed stay un-registered until they
  // re-add them via the catalog picker. Without this guard, every reload would
  // resurrect deleted rows.
  const removedDefaultCodes = new Set(state.removedDefaults);
  const defaultEntries = NLSC_LAYERS.filter(
    (layer) => !removedDefaultCodes.has(layer.code),
  ).map((layer) => {
    const initialVisible = state.visible[layer.code] ?? false;
    const initialOpacity = state.opacity[layer.code] ?? layer.defaultOpacity;
    const initialColor = state.color[layer.code] ?? null;
    const tileLayer = createTileLayer(layer, initialVisible, initialOpacity, initialColor);
    return { layer, tileLayer };
  });

  (uw as any).__nlscLayers = defaultEntries;
  console.log(`[${SCRIPT_ID}] registered ${defaultEntries.length} default NLSC tile layers`);

  const detectedLocale = detectWmeLocale(sdk, uw);
  const controller = new NlscController(
    state,
    defaultEntries.map(({ layer, tileLayer }) => bindingFor(layer, tileLayer)),
    detectedLocale,
  );
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty(
      "--nlsc-font-base",
      `${controller.getFontSize()}px`,
    );
  }
  try {
    sdk.Events.on({
      eventName: "wme-user-settings-changed",
      eventHandler: () => controller.setDetectedLocale(detectWmeLocale(sdk, uw)),
    });
  } catch {
    // Settings events may be omitted by mock SDK stubs.
  }
  refreshFilterStyles();
  controller.onEyeCareChange(() => refreshFilterStyles());

  for (const { layer } of defaultEntries) {
    safeAddCheckbox(layer.name, state.visible[layer.code] ?? false);
  }

  // Fetch the NLSC WMTS layer catalog. Defaults already cover the common
  // cases, so a fetch failure is non-fatal — the dropdown just shows the
  // hardcoded seed defaults so removed ones remain re-addable offline.
  let catalog: NlscLayer[] = [];
  try {
    catalog = await fetchCatalog();
    console.log(`[${SCRIPT_ID}] fetched ${catalog.length} layers from NLSC capabilities`);
  } catch (err) {
    console.warn(`[${SCRIPT_ID}] NLSC catalog fetch failed`, err);
  }
  // Prefer the hardcoded NLSC_LAYERS metadata (tuned defaultOpacity / display
  // name) when a code appears in both. Also ensures the seed defaults are
  // present in the picker even if the catalog fetch failed.
  const catalogByCode = new Map<string, NlscLayer>(catalog.map((l) => [l.code, l]));
  for (const l of NLSC_LAYERS) catalogByCode.set(l.code, l);
  catalog = [...catalogByCode.values()];

  // Display-name resolver for the floating box, over the final merged catalog
  // (NLSC_LAYERS ∪ catalog). Built after the merge so the box resolves names
  // for both seed defaults and catalog layers. User layers added at runtime via
  // addUserLayer are catalog layers and so are already present in this map.
  const layerByCode = new Map<string, NlscLayer>();
  const layerByName = new Map<string, NlscLayer>();
  for (const l of NLSC_LAYERS) {
    layerByCode.set(l.code, l);
    layerByName.set(l.name, l);
  }
  for (const l of catalog) {
    if (!layerByCode.has(l.code)) layerByCode.set(l.code, l);
    if (!layerByName.has(l.name)) layerByName.set(l.name, l);
  }

  const registerCatalogLayer = (
    layer: NlscLayer,
    visible: boolean,
    opacity: number,
    color: string | null,
  ): void => {
    const tileLayer = createTileLayer(layer, visible, opacity, color);
    controller.addBinding(bindingFor(layer, tileLayer));
    safeAddCheckbox(layer.name, visible);
  };

  for (const code of state.userLayers) {
    if (tileLayersByCode.has(code)) continue; // already registered as a seed default
    const layer = catalog.find((l) => l.code === code);
    if (!layer) continue;
    const visible = state.visible[code] ?? false;
    const opacity = state.opacity[code] ?? layer.defaultOpacity;
    const color = state.color[code] ?? null;
    registerCatalogLayer(layer, visible, opacity, color);
  }

  sdk.Events.on({
    eventName: "wme-layer-checkbox-toggled",
    eventHandler: ({ checked, name }: { checked: boolean; name: string }) => {
      if (syncingCheckbox) return;
      const layer = layerByName.get(name);
      if (!layer) return;
      controller.setVisible(layer.code, checked);
    },
  });

  // Re-entry guard: every `setLayerIndex` call we make inside restackAll
  // fires a `changelayer` event, which we also subscribe to below. Without
  // this flag we'd loop forever as soon as the first restack runs.
  let restacking = false;
  const guardedRestack = (): void => {
    if (restacking) return;
    restacking = true;
    try {
      restackAll();
    } finally {
      restacking = false;
    }
  };

  const seedDefaultCodes = new Set(NLSC_LAYERS.map((l) => l.code));

  const addUserLayer = (code: string): NlscLayer | null => {
    if (tileLayersByCode.has(code)) return null;
    const layer = catalog.find((l) => l.code === code);
    if (!layer) return null;
    const visible = state.visible[code] ?? true;
    const opacity = state.opacity[code] ?? layer.defaultOpacity;
    const color = state.color[code] ?? null;
    registerCatalogLayer(layer, visible, opacity, color);
    // Re-adding a previously-removed seed default clears its removal flag so
    // the next reload reinstates it via the normal default-registration loop.
    if (seedDefaultCodes.has(code)) {
      state.removedDefaults = state.removedDefaults.filter((c) => c !== code);
    } else if (!state.userLayers.includes(code)) {
      state.userLayers.push(code);
    }
    state.visible[code] = visible;
    state.opacity[code] = opacity;
    // New layers slot in at the top of the stack (sidebar + floatbox top).
    // Route through controller.setOrder so peer views (floatbox) repaint too.
    controller.setOrder([code, ...state.layerOrder.filter((c) => c !== code)]);
    saveState(state);
    guardedRestack();
    return layer;
  };

  const removeUserLayer = (code: string): void => {
    const tileLayer = tileLayersByCode.get(code);
    if (!tileLayer) return;
    const pendingTimer = pendingVisTimers.get(code);
    if (pendingTimer !== undefined) {
      clearTimeout(pendingTimer);
      pendingVisTimers.delete(code);
    }
    activatedLayers.delete(code);
    olMap.removeLayer(tileLayer);
    tileLayersByCode.delete(code);
    const layer =
      catalog.find((l) => l.code === code) ??
      NLSC_LAYERS.find((l) => l.code === code);
    if (layer && registeredCheckboxes.has(layer.name)) {
      try {
        sdk.LayerSwitcher.removeLayerCheckbox({ name: layer.name });
      } catch {
        // ignore — checkbox may have been cleared already.
      }
      registeredCheckboxes.delete(layer.name);
    }
    if (state.aboveCode === code) {
      controller.setAbove(code, false);
    }
    controller.removeBinding(code);
    state.userLayers = state.userLayers.filter((c) => c !== code);
    delete state.visible[code];
    delete state.opacity[code];
    delete state.color[code];
    activeLayerColors.delete(code);
    refreshFilterStyles();
    // Suppress auto-re-registration on next load for hardcoded seed defaults.
    if (seedDefaultCodes.has(code) && !state.removedDefaults.includes(code)) {
      state.removedDefaults.push(code);
    }
    // Route through controller.setOrder so peer views (floatbox) drop the row.
    controller.setOrder(state.layerOrder.filter((c) => c !== code));
    saveState(state);
    guardedRestack();
  };

  // Reconcile persisted order against what's actually registered. Drop any
  // stale codes (catalog layer that no longer exists), and prepend newly-
  // registered codes (e.g. a newly-added default) at the top of the stack.
  // Fresh-install seed: user-added layers (newest on top) above defaults; the
  // seed defaults follow NLSC_LAYERS declaration order — first-declared sits
  // at the top of the sidebar (e.g. EMAP5, TOWN, CITY).
  const registeredCodes = new Set<string>(tileLayersByCode.keys());
  if (state.layerOrder.length === 0) {
    state.layerOrder = [
      ...state.userLayers.filter((c) => registeredCodes.has(c)).slice().reverse(),
      ...NLSC_LAYERS.map((l) => l.code).filter((c) => registeredCodes.has(c)),
    ];
  } else {
    const existing = new Set(state.layerOrder);
    const missing = [...registeredCodes].filter((c) => !existing.has(c));
    state.layerOrder = [
      ...missing, // new registrations appear at the top
      ...state.layerOrder.filter((c) => registeredCodes.has(c)),
    ];
  }

  saveState(state);
  guardedRestack();
  controller.onOrderChange(() => guardedRestack());
  // Promoting/demoting a layer between bands requires a re-stack; controller
  // already persisted state.above, so we just need to apply it visually.
  controller.onAboveChange(() => guardedRestack());

  // What we observed in real WME: toggling "Satellite imagery" in the layer
  // panel does NOT fire `addlayer`/`removelayer` on olMap. Instead WME
  // shuffles the existing satellite layer's array position via
  // `setLayerIndex` and/or flips its visibility, both of which fire
  // `changelayer`. So we subscribe to a broader set of layer-mutation
  // events and coalesce bursts into a single restack via a short setTimeout.
  // The restack itself is idempotent (no setLayerIndex calls when already
  // ordered correctly), so the periodic safety net below is essentially free.
  let restackScheduled = false;
  const scheduleRestack = (label: string): void => {
    if (restackScheduled) return;
    restackScheduled = true;
    setTimeout(() => {
      restackScheduled = false;
      console.debug(`[${SCRIPT_ID}] restack: ${label}`);
      guardedRestack();
    }, 50);
  };

  const olEventNames = ["addlayer", "removelayer", "changelayer", "changebaselayer"];
  for (const name of olEventNames) {
    try {
      olMap.events.register(name, null, () => scheduleRestack(`ol:${name}`));
    } catch (err) {
      console.warn(`[${SCRIPT_ID}] could not subscribe to olMap '${name}'`, err);
    }
  }

  // Defensive: WME may also mutate layers through paths we haven't traced
  // (e.g. internal Backbone events that don't propagate to olMap.events).
  // Re-stack every 2s as a safety net — idempotent, so it's a cheap diff.
  // Stops walking the layer list once the user navigates away by clearing
  // on `pagehide`.
  const safetyTimer = setInterval(() => scheduleRestack("safety-tick"), 2000);
  window.addEventListener("pagehide", () => clearInterval(safetyTimer));

  // Construct the floating layer box after layerOrder reconciliation so
  // controller.getOrder() already contains all registered layers on mount.
  const box = createFloatingBox({
    controller,
    state,
    getLayer: (code) => layerByCode.get(code),
    devMode: isDev,
  });

  const { tabLabel, tabPane } = await sdk.Sidebar.registerScriptTab();
  renderSidebar(tabLabel, tabPane, NLSC_LAYERS, controller, state, {
    catalog,
    addUserLayer,
    removeUserLayer,
    version: SCRIPT_VERSION,
    devMode: isDev,
    boxControls: box.controls,
  });
})();
