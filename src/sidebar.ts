import type { NlscLayer } from "./layers";
import {
  DEFAULT_FONT_SIZE,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  type NlscState,
} from "./state";
import type { NlscController } from "./controller";
import type { BoxControls } from "./floatbox";
import { EYE_CARE_MODES, type EyeCareMode } from "./eyecare";
import {
  LANGUAGE_PREFS,
  formatLayerOptionText,
  formatLayerTitle,
  formatLayerTooltip,
  getEyeCareText,
  getMessages,
  type LanguagePref,
  type ResolvedLocale,
} from "./i18n";
import { renderTermsLink } from "./terms";

export interface SidebarCallbacks {
  catalog: readonly NlscLayer[];
  addUserLayer: (code: string) => NlscLayer | null;
  removeUserLayer: (code: string) => void;
  /** Script version from the userscript metablock; shown next to the heading. */
  version?: string;
  /** Whether the script is running in local development / test mode. */
  devMode?: boolean;
  /**
   * Imperative handle to the Floating Layer Box. When provided, the panel
   * renders a "懸浮視窗" section (enable toggle + opacity slider). Omitted by
   * older callers / unit tests that don't exercise the box, in which case the
   * section is skipped entirely.
   */
  boxControls?: BoxControls;
}

const STYLE_ID = "nlsc-styles";

const NLSC_STYLES = `
/* Topographic Drafting Instrument aesthetic:
   Survey Pine (#18603c) for active/ON states, Cadastral Brick (#9a2b2b) for
   destructive/OFF accents, Elevation Amber (#d97706) strictly for pinned-above
   and DEV badge, and Drafting Paper (#f8faf8) / Dark Mineral (#1b1f1d) planes
   divided by crisp 1px hairlines. */
.nlsc-panel { font-size: var(--nlsc-font-base, 15px); padding: 0 12px 12px; }
.nlsc-panel h4 { margin: 12px 0 8px; font-size: calc(var(--nlsc-font-base, 15px) * 1.07); font-weight: 600; letter-spacing: 0.01em; }
.nlsc-dev-badge { display: inline-block; vertical-align: middle; margin-left: 6px; padding: 1px 6px; border-radius: 3px; background: #d97706; color: #fff; font-size: calc(var(--nlsc-font-base, 15px) * 0.73); font-weight: 700; letter-spacing: 0.04em; line-height: 1.4; }

.nlsc-add-row { display: flex; gap: 6px; margin: 0 0 12px; padding-bottom: 12px; border-bottom: 1px solid rgba(24,54,40,0.12); }
.nlsc-select { flex: 1; min-width: 0; padding: 6px 9px; border-radius: 6px; border: 1px solid rgba(24,54,40,0.20); background: #f8faf8; color: inherit; font-size: var(--nlsc-font-base, 15px); outline: none; transition: border-color 0.15s, box-shadow 0.15s; }
.nlsc-select:focus { border-color: #18603c; box-shadow: 0 0 0 2px rgba(24,96,60,0.22); }

.nlsc-btn-primary { padding: 6px 13px; background: #18603c; color: #fff; border: 1px solid #18603c; border-radius: 6px; cursor: pointer; font-weight: 600; font-size: var(--nlsc-font-base, 15px); white-space: nowrap; transition: background-color 0.15s, border-color 0.15s, transform 0.05s; }
.nlsc-btn-primary:hover { background: #134e31; border-color: #134e31; }
.nlsc-btn-primary:active { background: #0f3f27; transform: scale(0.98); }
.nlsc-btn-primary:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(24,96,60,0.3); }

/* Unified framed layer stack — keeps overflow:visible so color popovers aren't clipped. */
.nlsc-layer-list { background: rgba(248,250,248,0.92); border: 1px solid rgba(24,54,40,0.14); border-radius: 8px; overflow: visible; }
.nlsc-layer-list:empty { display: none; }

.nlsc-card { position: relative; margin: 0; padding: 9px 11px 9px 10px; border: none; border-radius: 0; border-left: 3px solid transparent; background: transparent; box-shadow: none; transition: opacity 0.15s, background-color 0.15s, border-color 0.15s; }
.nlsc-card + .nlsc-card { border-top: 1px solid rgba(24,54,40,0.10); }
.nlsc-card:first-child { border-top-left-radius: 7px; border-top-right-radius: 7px; }
.nlsc-card:last-child { border-bottom-left-radius: 7px; border-bottom-right-radius: 7px; }
.nlsc-card.is-visible { border-left-color: #18603c; background: rgba(24,96,60,0.035); }
.nlsc-card.is-visible.is-above { border-left-color: #d97706; background: rgba(217,119,6,0.05); }
.nlsc-card.nlsc-dragging { opacity: 0.45; }
.nlsc-card.nlsc-drop-above { box-shadow: 0 -2px 0 0 #18603c inset, 0 -2px 0 0 #18603c; }
.nlsc-card.nlsc-drop-below { box-shadow: 0 2px 0 0 #18603c inset, 0 2px 0 0 #18603c; }

.nlsc-grip { cursor: grab; user-select: none; padding: 0 2px; opacity: 0.36; font-size: calc(var(--nlsc-font-base, 15px) * 1.07); line-height: 1; letter-spacing: -3px; color: inherit; flex-shrink: 0; }
.nlsc-grip:hover { opacity: 0.8; }
.nlsc-grip:active { cursor: grabbing; }
.nlsc-row-header { display: flex; align-items: center; gap: 8px; }
.nlsc-row-meta { display: flex; align-items: center; gap: 6px; margin-top: 6px; padding-left: 16px; }
.nlsc-name { display: flex; flex-direction: column; flex: 1; min-width: 0; word-break: break-word; line-height: 1.35; }
.nlsc-name-title { flex: 1; min-width: 0; font-weight: 600; line-height: 1.35; word-break: break-word; }
.nlsc-name-sub { flex: 1; min-width: 0; font-size: calc(var(--nlsc-font-base, 15px) * 0.87); opacity: 0.72; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.nlsc-toggle { position: relative; display: inline-block; width: 38px; height: 22px; flex-shrink: 0; margin: 0; cursor: pointer; }
.nlsc-toggle input { opacity: 0; width: 0; height: 0; position: absolute; }
.nlsc-toggle-slider { position: absolute; inset: 0; background-color: rgba(24,54,40,0.22); border-radius: 22px; transition: background-color 0.2s; }
.nlsc-toggle-slider::before { content: ""; position: absolute; height: 18px; width: 18px; left: 2px; top: 2px; background-color: #fff; border-radius: 50%; transition: transform 0.2s; box-shadow: 0 1px 2px rgba(15,28,22,0.28); }
.nlsc-toggle input:checked + .nlsc-toggle-slider { background-color: #18603c; }
.nlsc-toggle input:checked + .nlsc-toggle-slider::before { transform: translateX(16px); }
.nlsc-toggle input:focus-visible + .nlsc-toggle-slider { box-shadow: 0 0 0 3px rgba(24,96,60,0.3); }

/* "Above WME objects" icon button — Elevation Amber when active. */
.nlsc-above-btn { flex-shrink: 0; width: 26px; height: 22px; border-radius: 5px; border: 1px solid rgba(24,54,40,0.20); background: transparent; color: inherit; cursor: pointer; padding: 0; display: inline-flex; align-items: center; justify-content: center; opacity: 0.7; transition: opacity 0.15s, background-color 0.15s, color 0.15s, border-color 0.15s, transform 0.05s; }
.nlsc-above-btn:hover { opacity: 1; background: rgba(24,54,40,0.06); }
.nlsc-above-btn:active { transform: scale(0.94); }
.nlsc-above-btn[aria-pressed="true"] { background: #d97706; border-color: #d97706; color: #fff; opacity: 1; }
.nlsc-above-btn[aria-pressed="true"]:hover { background: #b45309; border-color: #b45309; }
.nlsc-above-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(217,119,6,0.32); }
.nlsc-above-btn svg { width: 16px; height: 16px; display: block; pointer-events: none; }

.nlsc-remove { flex-shrink: 0; background: transparent; border: none; color: inherit; cursor: pointer; padding: 2px 6px; border-radius: 5px; opacity: 0.5; font-size: var(--nlsc-font-base, 15px); line-height: 1; transition: opacity 0.15s, background-color 0.15s, color 0.15s; }
.nlsc-remove:hover { opacity: 1; background: rgba(154,43,43,0.10); color: #9a2b2b; }

.nlsc-slider-row { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
.nlsc-slider { flex: 1; -webkit-appearance: none; appearance: none; height: 4px; background: rgba(24,54,40,0.16); border-radius: 2px; outline: none; }
.nlsc-slider::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #18603c; border: 2px solid #fff; box-shadow: 0 1px 3px rgba(15,28,22,0.3); cursor: pointer; }
.nlsc-slider::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: #18603c; border: 2px solid #fff; box-shadow: 0 1px 3px rgba(15,28,22,0.3); cursor: pointer; }
.nlsc-slider:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px rgba(24,96,60,0.3); }
.nlsc-value { min-width: 44px; text-align: right; font-variant-numeric: tabular-nums; font-size: calc(var(--nlsc-font-base, 15px) * 0.87); opacity: 0.82; }

.nlsc-swatch { width: 22px; height: 22px; flex-shrink: 0; border-radius: 50%; border: 1px solid rgba(24,54,40,0.24); background: transparent; cursor: pointer; padding: 0; position: relative; transition: transform 0.05s, box-shadow 0.15s; }
.nlsc-swatch:hover { box-shadow: 0 0 0 3px rgba(24,96,60,0.18); }
.nlsc-swatch:active { transform: scale(0.94); }
.nlsc-swatch[data-original="true"]::after { content: ""; position: absolute; inset: 3px; border-radius: 50%; background: linear-gradient(135deg, transparent 45%, rgba(128,128,128,0.7) 47%, rgba(128,128,128,0.7) 53%, transparent 55%); }

.nlsc-popover { position: absolute; right: 10px; top: 66px; z-index: 10; padding: 10px; border-radius: 8px; background: #f8faf8; border: 1px solid rgba(24,54,40,0.18); box-shadow: 0 8px 24px rgba(15,28,22,0.18); display: none; }
.nlsc-popover.open { display: block; }
.nlsc-popover-row { display: flex; align-items: center; gap: 6px; margin: 4px 0; }
.nlsc-popover-row + .nlsc-popover-row { margin-top: 8px; }
.nlsc-chip { width: 22px; height: 22px; border-radius: 50%; border: 1px solid rgba(128,128,128,0.35); cursor: pointer; padding: 0; transition: transform 0.05s, box-shadow 0.15s; }
.nlsc-chip:hover { box-shadow: 0 0 0 3px rgba(24,96,60,0.2); }
.nlsc-chip:active { transform: scale(0.92); }
.nlsc-chip.selected { box-shadow: 0 0 0 2px #f8faf8, 0 0 0 4px #18603c; }
.nlsc-chip-original { background: transparent; position: relative; }
.nlsc-chip-original::after { content: ""; position: absolute; inset: 2px; border-radius: 50%; background: linear-gradient(135deg, transparent 45%, rgba(128,128,128,0.7) 47%, rgba(128,128,128,0.7) 53%, transparent 55%); }
.nlsc-popover-label { font-size: var(--nlsc-font-base, 15px); opacity: 0.85; margin-right: 6px; }
.nlsc-color-input { width: 32px; height: 24px; border: 1px solid rgba(24,54,40,0.24); border-radius: 4px; padding: 0; background: transparent; cursor: pointer; }

.nlsc-eyecare-settings, .nlsc-floatbox-settings, .nlsc-font-settings, .nlsc-lang-settings { margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(24,54,40,0.12); }
.nlsc-eyecare-group, .nlsc-lang-group { display: flex; gap: 2px; padding: 2px; border-radius: 7px; background: rgba(24,54,40,0.06); border: 1px solid rgba(24,54,40,0.10); }
.nlsc-eyecare-btn, .nlsc-lang-btn { flex: 1; min-width: 0; padding: 5px 6px; border-radius: 5px; border: none; background: transparent; color: inherit; cursor: pointer; font-size: var(--nlsc-font-base, 15px); font-weight: 500; white-space: nowrap; transition: background-color 0.15s, color 0.15s, box-shadow 0.15s; }
.nlsc-eyecare-btn:hover, .nlsc-lang-btn:hover { background: rgba(24,54,40,0.07); }
.nlsc-eyecare-btn[aria-pressed="true"], .nlsc-lang-btn[aria-pressed="true"] { background: #18603c; color: #fff; font-weight: 600; box-shadow: 0 1px 2px rgba(24,96,60,0.28); }
.nlsc-eyecare-btn:focus-visible, .nlsc-lang-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(24,96,60,0.3); }
.nlsc-eyecare-desc { margin-top: 6px; font-size: calc(var(--nlsc-font-base, 15px) * 0.93); opacity: 0.78; line-height: 1.45; }
.nlsc-font-value { cursor: pointer; }

[wz-theme="dark"] .nlsc-add-row { border-bottom-color: rgba(255,255,255,0.12); }
[wz-theme="dark"] .nlsc-select { background: #1b1f1d; border-color: rgba(255,255,255,0.16); }
[wz-theme="dark"] .nlsc-toggle-slider { background-color: rgba(255,255,255,0.2); }
[wz-theme="dark"] .nlsc-layer-list { background: rgba(27,31,29,0.92); border-color: rgba(255,255,255,0.12); }
[wz-theme="dark"] .nlsc-card + .nlsc-card { border-top-color: rgba(255,255,255,0.10); }
[wz-theme="dark"] .nlsc-card.is-visible { border-left-color: #2d8a5b; background: rgba(45,138,91,0.09); }
[wz-theme="dark"] .nlsc-card.is-visible.is-above { border-left-color: #d97706; background: rgba(217,119,6,0.11); }
[wz-theme="dark"] .nlsc-above-btn { border-color: rgba(255,255,255,0.2); }
[wz-theme="dark"] .nlsc-above-btn:hover { background: rgba(255,255,255,0.08); }
[wz-theme="dark"] .nlsc-remove:hover { background: rgba(226,132,132,0.14); color: #e28484; }
[wz-theme="dark"] .nlsc-swatch { border-color: rgba(255,255,255,0.28); }
[wz-theme="dark"] .nlsc-slider { background: rgba(255,255,255,0.2); }
[wz-theme="dark"] .nlsc-slider::-webkit-slider-thumb { background: #52b788; border-color: #1b1f1d; }
[wz-theme="dark"] .nlsc-slider::-moz-range-thumb { background: #52b788; border-color: #1b1f1d; }
[wz-theme="dark"] .nlsc-popover { background: #1b1f1d; border-color: rgba(255,255,255,0.14); }
[wz-theme="dark"] .nlsc-chip.selected { box-shadow: 0 0 0 2px #1b1f1d, 0 0 0 4px #52b788; }
[wz-theme="dark"] .nlsc-eyecare-settings, [wz-theme="dark"] .nlsc-floatbox-settings, [wz-theme="dark"] .nlsc-font-settings, [wz-theme="dark"] .nlsc-lang-settings { border-top-color: rgba(255,255,255,0.12); }
[wz-theme="dark"] .nlsc-eyecare-group, [wz-theme="dark"] .nlsc-lang-group { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.10); }
[wz-theme="dark"] .nlsc-eyecare-btn:hover, [wz-theme="dark"] .nlsc-lang-btn:hover { background: rgba(255,255,255,0.08); }
`;

function injectStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = NLSC_STYLES;
  document.head.appendChild(style);
  // One global listener closes any open color popover on outside click.
  document.addEventListener("click", () => {
    for (const el of document.querySelectorAll(".nlsc-popover.open")) {
      el.classList.remove("open");
    }
  });
}

function applyFontSizeVar(size: number): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  document.documentElement.style.setProperty("--nlsc-font-base", `${size}px`);
}

export function renderSidebar(
  tabLabel: HTMLElement,
  tabPane: HTMLElement,
  defaults: readonly NlscLayer[],
  controller: NlscController,
  state: NlscState,
  callbacks: SidebarCallbacks,
): void {
  injectStyles();
  applyFontSizeVar(controller.getFontSize());
  controller.onFontSizeChange(applyFontSizeVar);
  tabLabel.textContent = callbacks.devMode ? "NLSC Overlay [DEV]" : "NLSC Overlay";
  tabPane.classList.add("nlsc-panel");

  const heading = document.createElement("h4");
  heading.textContent = callbacks.version
    ? `NLSC Overlay v${callbacks.version}`
    : "NLSC Overlay";
  let devBadge: HTMLSpanElement | null = null;
  if (callbacks.devMode) {
    devBadge = document.createElement("span");
    devBadge.className = "nlsc-dev-badge";
    devBadge.textContent = "DEV";
    heading.appendChild(document.createTextNode(" "));
    heading.appendChild(devBadge);
  }
  tabPane.appendChild(heading);

  // Catalog picker — placed *above* the layer rows so it's never hidden
  // below the fold inside WME's fixed-height tab pane.
  const addRow = document.createElement("div");
  addRow.className = "nlsc-add-row";

  const select = document.createElement("select");
  select.className = "nlsc-select";
  const placeholderOpt = document.createElement("option");
  placeholderOpt.value = "";
  placeholderOpt.disabled = true;
  placeholderOpt.selected = true;
  select.appendChild(placeholderOpt);

  // Tracks <option> nodes by code so we can pull/restore them as layers are added/removed.
  const optionByCode = new Map<string, HTMLOptionElement>();
  const layerByCode = new Map<string, NlscLayer>();
  for (const l of defaults) layerByCode.set(l.code, l);
  for (const l of callbacks.catalog) if (!layerByCode.has(l.code)) layerByCode.set(l.code, l);

  const addOption = (layer: NlscLayer): void => {
    const opt = document.createElement("option");
    opt.value = layer.code;
    opt.textContent = formatLayerOptionText(layer, controller.getLocale());
    select.appendChild(opt);
    optionByCode.set(layer.code, opt);
  };

  // Filter against the live registered set (state.layerOrder) rather than
  // userLayers alone, so defaults that have been removed reappear in the picker.
  const registeredCodes = new Set(state.layerOrder);
  for (const layer of callbacks.catalog) {
    if (!registeredCodes.has(layer.code)) addOption(layer);
  }

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "nlsc-btn-primary";

  const syncTopBarLocale = (locale: ResolvedLocale): void => {
    const msg = getMessages(locale);
    if (devBadge) devBadge.title = msg.devModeTitle;
    placeholderOpt.textContent = msg.selectPlaceholder;
    addBtn.textContent = msg.addBtn;
    for (const [code, opt] of Array.from(optionByCode.entries())) {
      const layer = layerByCode.get(code);
      if (layer) opt.textContent = formatLayerOptionText(layer, locale);
    }
  };
  syncTopBarLocale(controller.getLocale());

  addRow.appendChild(select);
  addRow.appendChild(addBtn);
  tabPane.appendChild(addRow);

  // One flat container in `state.layerOrder` (= controller order). Rows for
  // defaults and user-added layers interleave freely; their visual order in
  // this container drives both the sidebar list and the OL stacking order.
  const layerList = document.createElement("div");
  layerList.className = "nlsc-layer-list";
  tabPane.appendChild(layerList);

  const rowByCode = new Map<string, HTMLElement>();
  const rowRefsByCode = new Map<string, RowRefs>();

  // Drag-and-drop on the ⋮⋮ grip. We keep `draggable=false` on rows by default
  // so clicks on the slider / checkbox / color picker never accidentally
  // initiate a drag; the grip flips draggable on mousedown.
  let draggingCode: string | null = null;
  const clearDropTargets = (): void => {
    for (const el of layerList.querySelectorAll(".nlsc-drop-above, .nlsc-drop-below")) {
      el.classList.remove("nlsc-drop-above", "nlsc-drop-below");
    }
  };

  const wireDnD = (row: HTMLElement, grip: HTMLElement, code: string): void => {
    grip.addEventListener("mousedown", () => {
      row.draggable = true;
    });
    grip.addEventListener("mouseup", () => {
      row.draggable = false;
    });
    row.addEventListener("dragstart", (e) => {
      if (!row.draggable) {
        e.preventDefault();
        return;
      }
      draggingCode = code;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", code);
      }
      row.classList.add("nlsc-dragging");
    });
    row.addEventListener("dragover", (e) => {
      if (!draggingCode || draggingCode === code) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      const rect = row.getBoundingClientRect();
      const above = e.clientY < rect.top + rect.height / 2;
      clearDropTargets();
      row.classList.add(above ? "nlsc-drop-above" : "nlsc-drop-below");
    });
    row.addEventListener("dragleave", () => {
      row.classList.remove("nlsc-drop-above", "nlsc-drop-below");
    });
    row.addEventListener("drop", (e) => {
      e.preventDefault();
      if (!draggingCode || draggingCode === code) return;
      const rect = row.getBoundingClientRect();
      const above = e.clientY < rect.top + rect.height / 2;
      const filtered = state.layerOrder.filter((c) => c !== draggingCode);
      let idx = filtered.indexOf(code);
      if (idx === -1) return;
      if (!above) idx += 1;
      filtered.splice(idx, 0, draggingCode);
      controller.setOrder(filtered);
      clearDropTargets();
    });
    row.addEventListener("dragend", () => {
      row.classList.remove("nlsc-dragging");
      row.draggable = false;
      draggingCode = null;
      clearDropTargets();
    });
  };

  const buildRow = (layer: NlscLayer): HTMLElement => {
    // All rows (defaults + user-added) are removable. Removing a hardcoded
    // default also persists a `removedDefaults` flag on the index.ts side so
    // it doesn't auto-reinstate on the next reload.
    let refs: RowRefs;
    refs = renderLayerRow(layer, controller, state, () => {
      callbacks.removeUserLayer(layer.code);
      if (refs.row.parentNode === layerList) layerList.removeChild(refs.row);
      rowByCode.delete(layer.code);
      rowRefsByCode.delete(layer.code);
      if (!optionByCode.has(layer.code)) addOption(layer);
    });
    wireRowListeners(layer, controller, refs);
    wireDnD(refs.row, refs.grip, layer.code);
    rowByCode.set(layer.code, refs.row);
    rowRefsByCode.set(layer.code, refs);
    return refs.row;
  };

  // Initial render in current order.
  for (const code of controller.getOrder()) {
    const layer = layerByCode.get(code);
    if (!layer) continue;
    layerList.appendChild(buildRow(layer));
  }

  // Re-arrange existing rows when the order changes (DnD drop, programmatic).
  // appendChild on an attached node moves it, so iterating top→bottom and
  // appending each row in turn ends up with them in the requested order.
  controller.onOrderChange((order) => {
    for (const code of order) {
      const row = rowByCode.get(code);
      if (row) layerList.appendChild(row);
    }
  });

  controller.onLanguageChange((locale) => {
    syncTopBarLocale(locale);
    for (const refs of Array.from(rowRefsByCode.values())) {
      refs.updateLocaleUi(locale);
    }
  });

  addBtn.addEventListener("click", () => {
    const code = select.value;
    if (!code) return;
    const layer = callbacks.addUserLayer(code);
    if (!layer) return;
    const row = buildRow(layer);
    // New layers land at the top of the stack — see addUserLayer in index.ts.
    layerList.insertBefore(row, layerList.firstChild);
    const opt = optionByCode.get(code);
    if (opt) {
      select.removeChild(opt);
      optionByCode.delete(code);
    }
    placeholderOpt.selected = true;
  });

  renderEyeCareSection(tabPane, controller);

  if (callbacks.boxControls) {
    renderFloatBoxSection(tabPane, controller, callbacks.boxControls);
  }

  renderFontSizeSection(tabPane, controller);

  renderLanguageSection(tabPane, controller);

  renderTermsLink(tabPane, controller);
}

/**
 * "護眼模式" settings section: segmented 4-mode selector synced bidirectionally
 * with the floating box via [[NlscController]].
 */
function renderEyeCareSection(tabPane: HTMLElement, controller: NlscController): void {
  const section = document.createElement("div");
  section.className = "nlsc-eyecare-settings";

  const heading = document.createElement("h4");
  section.appendChild(heading);

  const group = document.createElement("div");
  group.className = "nlsc-eyecare-group";
  group.setAttribute("role", "group");

  const desc = document.createElement("div");
  desc.className = "nlsc-eyecare-desc";

  const buttons = EYE_CARE_MODES.map((m) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "nlsc-eyecare-btn";
    btn.dataset.mode = m.id;
    btn.addEventListener("click", () => controller.setEyeCareMode(m.id));
    group.appendChild(btn);
    return btn;
  });

  const syncUi = (mode: EyeCareMode, locale: ResolvedLocale = controller.getLocale()): void => {
    const msg = getMessages(locale);
    heading.textContent = msg.eyeCareHeading;
    group.setAttribute("aria-label", msg.eyeCareHeading);
    for (const btn of buttons) {
      const btnMode = btn.dataset.mode as EyeCareMode;
      const text = getEyeCareText(btnMode, locale);
      btn.textContent = text.label;
      btn.title = text.description;
      btn.setAttribute("aria-pressed", btnMode === mode ? "true" : "false");
    }
    desc.textContent = getEyeCareText(mode, locale).description;
  };
  syncUi(controller.getEyeCareMode(), controller.getLocale());
  controller.onEyeCareChange((mode) => syncUi(mode, controller.getLocale()));
  controller.onLanguageChange((locale) => syncUi(controller.getEyeCareMode(), locale));

  section.appendChild(group);
  section.appendChild(desc);
  tabPane.appendChild(section);
}

/**
 * "懸浮視窗" settings section: an enable toggle and an opacity slider that
 * drive the Floating Layer Box through its [[BoxControls]] handle. Reuses the
 * existing `.nlsc-toggle` pill switch and `.nlsc-slider` / `.nlsc-value`
 * styles, so no new CSS is required.
 */
function renderFloatBoxSection(
  tabPane: HTMLElement,
  controller: NlscController,
  boxControls: BoxControls,
): void {
  const section = document.createElement("div");
  section.className = "nlsc-floatbox-settings";

  const heading = document.createElement("h4");
  section.appendChild(heading);

  // Enable row: pill toggle + label. Mirrors the per-layer `.nlsc-toggle`.
  const enableRow = document.createElement("div");
  enableRow.className = "nlsc-row-header";

  const toggleLabel = document.createElement("label");
  toggleLabel.className = "nlsc-toggle";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = boxControls.isEnabled();

  const toggleSlider = document.createElement("span");
  toggleSlider.className = "nlsc-toggle-slider";

  toggleLabel.appendChild(checkbox);
  toggleLabel.appendChild(toggleSlider);

  const enableText = document.createElement("span");
  enableText.className = "nlsc-name";

  enableRow.appendChild(toggleLabel);
  enableRow.appendChild(enableText);
  section.appendChild(enableRow);

  checkbox.addEventListener("change", () => {
    boxControls.setEnabled(checkbox.checked);
  });

  // Keep the toggle in sync when the box is closed from its own × button (or
  // any other origin), so reopening from here always reflects the live state.
  boxControls.onEnabledChange((enabled) => {
    checkbox.checked = enabled;
  });

  // Opacity row: range slider (step 5 → ≤0.05 increments) + percentage label.
  const sliderRow = document.createElement("div");
  sliderRow.className = "nlsc-slider-row";

  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "10";
  slider.max = "100";
  slider.step = "5";
  slider.className = "nlsc-slider";
  slider.value = String(Math.round(boxControls.getOpacity() * 100));

  const valueLabel = document.createElement("span");
  valueLabel.className = "nlsc-value";
  valueLabel.textContent = `${slider.value}%`;

  const syncFloatBoxLocale = (locale: ResolvedLocale): void => {
    const msg = getMessages(locale);
    heading.textContent = msg.floatBoxHeading;
    toggleLabel.title = msg.floatBoxToggleTitle;
    enableText.textContent = msg.floatBoxShowLabel;
    slider.title = msg.floatBoxOpacityTitle;
  };
  syncFloatBoxLocale(controller.getLocale());
  controller.onLanguageChange((locale) => syncFloatBoxLocale(locale));

  sliderRow.appendChild(slider);
  sliderRow.appendChild(valueLabel);
  section.appendChild(sliderRow);

  slider.addEventListener("input", () => {
    valueLabel.textContent = `${slider.value}%`;
    boxControls.setOpacity(Number(slider.value) / 100);
  });

  tabPane.appendChild(section);
}

function renderFontSizeSection(
  tabPane: HTMLElement,
  controller: NlscController,
): void {
  const section = document.createElement("div");
  section.className = "nlsc-font-settings";

  const heading = document.createElement("h4");
  section.appendChild(heading);

  const sliderRow = document.createElement("div");
  sliderRow.className = "nlsc-slider-row";

  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = String(MIN_FONT_SIZE);
  slider.max = String(MAX_FONT_SIZE);
  slider.step = "1";
  slider.className = "nlsc-slider nlsc-font-slider";

  const valueLabel = document.createElement("span");
  valueLabel.className = "nlsc-value nlsc-font-value";

  const syncSize = (size: number): void => {
    slider.value = String(size);
    valueLabel.textContent = `${size}px`;
  };
  const syncLocale = (locale: ResolvedLocale): void => {
    const msg = getMessages(locale);
    heading.textContent = msg.fontSizeHeading;
    slider.title = msg.fontSizeSliderTitle;
    valueLabel.title = msg.fontSizeSliderTitle;
  };

  syncSize(controller.getFontSize());
  syncLocale(controller.getLocale());

  slider.addEventListener("input", () => {
    const next = Number(slider.value);
    valueLabel.textContent = `${next}px`;
    controller.setFontSize(next);
  });
  const reset = (): void => controller.setFontSize(DEFAULT_FONT_SIZE);
  slider.addEventListener("dblclick", reset);
  valueLabel.addEventListener("dblclick", reset);

  controller.onFontSizeChange(syncSize);
  controller.onLanguageChange(syncLocale);

  sliderRow.appendChild(slider);
  sliderRow.appendChild(valueLabel);
  section.appendChild(sliderRow);
  tabPane.appendChild(section);
}

function renderLanguageSection(
  tabPane: HTMLElement,
  controller: NlscController,
): void {
  const section = document.createElement("div");
  section.className = "nlsc-lang-settings";

  const heading = document.createElement("h4");
  section.appendChild(heading);

  const group = document.createElement("div");
  group.className = "nlsc-lang-group";
  group.setAttribute("role", "group");

  const buttons = LANGUAGE_PREFS.map((pref) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "nlsc-lang-btn";
    btn.dataset.lang = pref;
    btn.addEventListener("click", () => controller.setLanguagePref(pref));
    group.appendChild(btn);
    return btn;
  });

  const syncUi = (locale: ResolvedLocale, pref: LanguagePref): void => {
    const msg = getMessages(locale);
    heading.textContent = msg.languageHeading;
    group.setAttribute("aria-label", msg.languageHeading);
    for (const btn of buttons) {
      const btnPref = btn.dataset.lang as LanguagePref;
      btn.setAttribute("aria-pressed", btnPref === pref ? "true" : "false");
      if (btnPref === "auto") {
        btn.textContent = msg.langAutoLabel;
        btn.title = msg.langAutoTitle;
      } else if (btnPref === "zh-TW") {
        btn.textContent = msg.langZhTwLabel;
        btn.title = msg.langZhTwLabel;
      } else {
        btn.textContent = msg.langEnLabel;
        btn.title = msg.langEnLabel;
      }
    }
  };

  syncUi(controller.getLocale(), controller.getLanguagePref());
  controller.onLanguageChange((locale, pref) => syncUi(locale, pref));

  section.appendChild(group);
  tabPane.appendChild(section);
}

interface RowRefs {
  row: HTMLElement;
  grip: HTMLElement;
  checkbox: HTMLInputElement;
  aboveBtn: HTMLButtonElement;
  slider: HTMLInputElement;
  valueLabel: HTMLElement;
  updateColorUi: (color: string | null) => void;
  updateLocaleUi: (locale: ResolvedLocale) => void;
}

/** High-contrast presets chosen to remain readable over Waze's dark satellite imagery. */
const PRESET_COLORS: readonly string[] = [
  "#ff3b30", // red
  "#ff9500", // orange
  "#ffcc00", // yellow
  "#34c759", // lime
  "#00c7ff", // cyan
  "#ff2d92", // magenta
];

function normalizeHex(value: string): string | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(value.trim());
  return m ? `#${m[1].toLowerCase()}` : null;
}

function renderColorControl(
  layer: NlscLayer,
  state: NlscState,
  controller: NlscController,
): {
  swatch: HTMLButtonElement;
  popover: HTMLElement;
  updateUi: (color: string | null) => void;
  updateLocaleUi: (locale: ResolvedLocale) => void;
} {
  const initial = state.color[layer.code] ?? null;

  const swatch = document.createElement("button");
  swatch.type = "button";
  swatch.className = "nlsc-swatch";

  const popover = document.createElement("div");
  popover.className = "nlsc-popover";

  const chipRow = document.createElement("div");
  chipRow.className = "nlsc-popover-row";

  const originalChip = document.createElement("button");
  originalChip.type = "button";
  originalChip.className = "nlsc-chip nlsc-chip-original";
  originalChip.dataset.color = "";
  chipRow.appendChild(originalChip);

  const presetChips: HTMLButtonElement[] = [];
  for (const hex of PRESET_COLORS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "nlsc-chip";
    chip.style.backgroundColor = hex;
    chip.title = hex;
    chip.dataset.color = hex;
    chipRow.appendChild(chip);
    presetChips.push(chip);
  }
  popover.appendChild(chipRow);

  const customRow = document.createElement("div");
  customRow.className = "nlsc-popover-row";
  const customLabel = document.createElement("span");
  customLabel.className = "nlsc-popover-label";
  const colorInput = document.createElement("input");
  colorInput.type = "color";
  colorInput.className = "nlsc-color-input";
  colorInput.value = initial ?? "#ff3b30";
  customRow.appendChild(customLabel);
  customRow.appendChild(colorInput);
  popover.appendChild(customRow);

  const updateLocaleUi = (locale: ResolvedLocale): void => {
    const msg = getMessages(locale);
    swatch.title = msg.colorTitle;
    originalChip.title = msg.originalColorTitle;
    customLabel.textContent = msg.customColorLabel;
  };
  updateLocaleUi(controller.getLocale());

  const allChips = [originalChip, ...presetChips];
  const updateUi = (color: string | null): void => {
    const normalized = color ? color.toLowerCase() : null;
    if (normalized) {
      swatch.style.backgroundColor = normalized;
      swatch.removeAttribute("data-original");
    } else {
      swatch.style.backgroundColor = "transparent";
      swatch.setAttribute("data-original", "true");
    }
    for (const chip of allChips) {
      const chipColor = chip.dataset.color || null;
      chip.classList.toggle("selected", (chipColor || null) === normalized);
    }
    if (normalized) colorInput.value = normalized;
  };
  updateUi(initial);

  const setAndClose = (color: string | null): void => {
    controller.setColor(layer.code, color);
    popover.classList.remove("open");
  };

  for (const chip of allChips) {
    chip.addEventListener("click", () => {
      const value = chip.dataset.color || "";
      setAndClose(value ? value : null);
    });
  }

  // Native color input fires `input` continuously while dragging; commit on
  // `change` (release / popover close) to avoid hammering localStorage.
  colorInput.addEventListener("input", () => {
    const normalized = normalizeHex(colorInput.value);
    if (normalized) controller.setColor(layer.code, normalized);
  });
  // Stop clicks inside the popover from bubbling to the document-level closer.
  popover.addEventListener("click", (e) => e.stopPropagation());

  swatch.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = !popover.classList.contains("open");
    // Close any other open popovers in the panel.
    for (const el of document.querySelectorAll(".nlsc-popover.open")) {
      el.classList.remove("open");
    }
    if (willOpen) popover.classList.add("open");
  });

  return { swatch, popover, updateUi, updateLocaleUi };
}

function renderLayerRow(
  layer: NlscLayer,
  controller: NlscController,
  state: NlscState,
  onRemove: (() => void) | null,
): RowRefs {
  const row = document.createElement("div");
  const initialVisible = Boolean(state.visible[layer.code]);
  const initialAbove = state.aboveCode === layer.code;
  row.className = "nlsc-card";
  row.classList.toggle("is-visible", initialVisible);
  row.classList.toggle("is-above", initialAbove);

  const headerRow = document.createElement("div");
  headerRow.className = "nlsc-row-header";

  const grip = document.createElement("span");
  grip.className = "nlsc-grip";
  grip.textContent = "⋮⋮";
  headerRow.appendChild(grip);

  const titleLine = document.createElement("span");
  titleLine.className = "nlsc-name-title";
  headerRow.appendChild(titleLine);

  const toggleLabel = document.createElement("label");
  toggleLabel.className = "nlsc-toggle";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = state.visible[layer.code] ?? false;

  const toggleSlider = document.createElement("span");
  toggleSlider.className = "nlsc-toggle-slider";

  toggleLabel.appendChild(checkbox);
  toggleLabel.appendChild(toggleSlider);
  headerRow.appendChild(toggleLabel);

  const metaRow = document.createElement("div");
  metaRow.className = "nlsc-row-meta";

  const codeFormatLine = document.createElement("span");
  codeFormatLine.textContent = `${layer.code} · ${layer.format}`;
  codeFormatLine.className = "nlsc-name-sub";
  metaRow.appendChild(codeFormatLine);

  const colorCtl = renderColorControl(layer, state, controller);
  metaRow.appendChild(colorCtl.swatch);

  // "Above WME objects" icon button — flips this layer between the default
  // below-objects band and the above-objects band. Radio-style: only one
  // layer can hold the slot at a time, so this button reflects whether THIS
  // layer is the one currently pinned above. Hidden entirely when the layer
  // is not visible (the action would be a no-op anyway).
  const aboveBtn = document.createElement("button");
  aboveBtn.type = "button";
  aboveBtn.className = "nlsc-above-btn";
  aboveBtn.setAttribute("aria-pressed", initialAbove ? "true" : "false");
  if (!initialVisible) aboveBtn.style.display = "none";
  // Inline SVG so the glyph picks up the button's `currentColor` (muted when
  // off, white-on-orange when on). Two squares: dim back, filled front =
  // canonical "bring to front" iconography.
  aboveBtn.innerHTML =
    '<svg viewBox="0 0 16 16" aria-hidden="true">' +
    '<rect x="1.5" y="5.5" width="8.5" height="8.5" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.9" opacity="0.78"/>' +
    '<rect x="6" y="1.5" width="8.5" height="8.5" rx="1.6" fill="currentColor"/>' +
    "</svg>";
  metaRow.appendChild(aboveBtn);

  let removeBtn: HTMLButtonElement | null = null;
  if (onRemove) {
    removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.textContent = "✕";
    removeBtn.className = "nlsc-remove";
    removeBtn.addEventListener("click", onRemove);
    metaRow.appendChild(removeBtn);
  }

  row.appendChild(headerRow);
  row.appendChild(metaRow);
  row.appendChild(colorCtl.popover);

  const sliderRow = document.createElement("div");
  sliderRow.className = "nlsc-slider-row";

  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "100";
  slider.step = "1";
  slider.className = "nlsc-slider";
  const initialOpacity = state.opacity[layer.code] ?? layer.defaultOpacity;
  slider.value = String(Math.round(initialOpacity * 100));

  const valueLabel = document.createElement("span");
  valueLabel.textContent = `${slider.value}%`;
  valueLabel.className = "nlsc-value";

  sliderRow.appendChild(slider);
  sliderRow.appendChild(valueLabel);
  row.appendChild(sliderRow);

  const updateLocaleUi = (locale: ResolvedLocale): void => {
    const msg = getMessages(locale);
    grip.title = msg.dragToReorder;
    titleLine.textContent = formatLayerTitle(layer, locale);
    titleLine.title = formatLayerTooltip(layer, locale);
    toggleLabel.title = msg.showHide;
    aboveBtn.title = msg.pinAboveTitle;
    if (removeBtn) removeBtn.title = msg.removeLayerTitle;
    slider.title = msg.layerOpacityTitle;
    colorCtl.updateLocaleUi(locale);
  };
  updateLocaleUi(controller.getLocale());

  checkbox.addEventListener("change", () => {
    controller.setVisible(layer.code, checkbox.checked);
  });

  aboveBtn.addEventListener("click", () => {
    const next = aboveBtn.getAttribute("aria-pressed") !== "true";
    controller.setAbove(layer.code, next);
  });

  slider.addEventListener("input", () => {
    valueLabel.textContent = `${slider.value}%`;
    controller.setOpacity(layer.code, Number(slider.value) / 100);
  });

  return {
    row,
    grip,
    checkbox,
    aboveBtn,
    slider,
    valueLabel,
    updateColorUi: colorCtl.updateUi,
    updateLocaleUi,
  };
}

function wireRowListeners(
  layer: NlscLayer,
  controller: NlscController,
  refs: RowRefs,
): void {
  controller.onVisibleChange((code, visible) => {
    if (code !== layer.code) return;
    if (refs.checkbox.checked !== visible) refs.checkbox.checked = visible;
    refs.row.classList.toggle("is-visible", visible);
    // "Above WME objects" is meaningless on a hidden layer — hide the button
    // so the row stays uncluttered. Persisted aboveCode survives so re-enabling
    // visibility restores the pinned state without an extra click.
    refs.aboveBtn.style.display = visible ? "" : "none";
  });

  controller.onOpacityChange((code, opacity) => {
    if (code !== layer.code) return;
    const pct = Math.round(opacity * 100);
    if (Number(refs.slider.value) !== pct) {
      refs.slider.value = String(pct);
      refs.valueLabel.textContent = `${pct}%`;
    }
  });

  controller.onColorChange((code, color) => {
    if (code !== layer.code) return;
    refs.updateColorUi(color);
  });

  controller.onAboveChange((code, above) => {
    if (code !== layer.code) return;
    refs.row.classList.toggle("is-above", above);
    const want = above ? "true" : "false";
    if (refs.aboveBtn.getAttribute("aria-pressed") !== want) {
      refs.aboveBtn.setAttribute("aria-pressed", want);
    }
  });
}
