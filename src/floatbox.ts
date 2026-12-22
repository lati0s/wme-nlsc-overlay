/**
 * The Floating Layer Box — a draggable, partially-transparent in-page panel
 * that lists the registered NLSC layers and gives each a visibility toggle
 * switch and a one-click "put on top" control. It is a *second view* over the
 * existing [[NlscController]]: it introduces no new layer logic and reads/writes
 * layer state exclusively through the controller and the shared [[NlscState]].
 *
 * Mirrors the structure of `sidebar.ts` / `terms.ts`: a module-private style
 * block injected once, a public factory function, and internal helpers.
 *
 * This module owns mount/unmount, opacity, and the enable/disable lifecycle.
 * Row rendering, controller subscriptions, and drag handling are layered on by
 * later tasks; the box element is built with the structural anchors they need
 * (a header drag handle and a row container).
 */
import type { NlscLayer } from "./layers";
import type { NlscState } from "./state";
import { saveState } from "./state";
import type { NlscController } from "./controller";
import { EYE_CARE_MODES, type EyeCareMode } from "./eyecare";
import {
  formatLayerTitle,
  formatLayerTooltip,
  getEyeCareText,
  getMessages,
  type ResolvedLocale,
} from "./i18n";
import { darkRule } from "./theme";

export interface FloatingBoxDeps {
  controller: NlscController;
  state: NlscState;
  /** Resolve display metadata for a layer code (NLSC_LAYERS ∪ catalog). */
  getLayer: (code: string) => NlscLayer | undefined;
  /** Where to attach. Defaults to document.body. Injectable for tests. */
  root?: HTMLElement;
  /** Whether the script is running in local development / test mode. */
  devMode?: boolean;
}

/** Imperative handle the settings panel drives. */
export interface BoxControls {
  setEnabled: (enabled: boolean) => void;
  setOpacity: (opacity: number) => void;
  isEnabled: () => boolean;
  getOpacity: () => number;
  /**
   * Subscribe to enabled-state changes. Fires for every transition regardless
   * of origin (sidebar toggle, the box's own close button, or programmatic),
   * letting the sidebar toggle stay in sync when the box is closed via its × .
   * Returns an unsubscribe function.
   */
  onEnabledChange: (listener: (enabled: boolean) => void) => () => void;
}

export interface FloatingBoxHandle {
  controls: BoxControls;
  /** Tear down DOM + listeners (used by tests; not needed in production). */
  destroy: () => void;
}

const STYLE_ID = "nlsc-floatbox-styles";

/** Default floating-box opacity, used when the stored value is non-finite. */
const DEFAULT_OPACITY = 0.9;

/** Default top-left position (px), clear of WME's left sidebar. */
const DEFAULT_X = 80;
const DEFAULT_Y = 100;

/** Compact default and minimum floating-box dimensions (px). */
const DEFAULT_WIDTH = 180;
const MIN_WIDTH = 150;
const MIN_HEIGHT = 90;

/** Deferred-attach budget: retry attaching at most this often, for this long. */
const ATTACH_RETRY_INTERVAL_MS = 1000;
const ATTACH_RETRY_DEADLINE_MS = 30_000;


const NLSC_FLOATBOX_STYLES = `
/* Topographic Drafting Instrument palette matching sidebar.ts:
   Survey Pine (#18603c), Cadastral Brick (#9a2b2b), Elevation Amber (#d97706),
   and Drafting Paper (#f8faf8) / Dark Mineral (#1b1f1d). */
.nlsc-floatbox { position: fixed; z-index: 2147483000; display: flex; flex-direction: column; min-width: 150px; box-sizing: border-box; border-radius: 8px; border: 1px solid rgba(24,54,40,0.18); border-top: 2px solid #18603c; background: rgba(248,250,248,0.95); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); color: #16241d; box-shadow: 0 10px 28px rgba(15,28,22,0.22), 0 1px 3px rgba(15,28,22,0.12); font-size: calc(var(--nlsc-font-base, 15px) * 0.87); overflow: hidden; }
.nlsc-floatbox-header { flex-shrink: 0; display: flex; align-items: center; gap: 6px; padding: 4px 8px; cursor: move; user-select: none; border-bottom: 1px solid rgba(24,54,40,0.10); background: rgba(24,54,40,0.045); }
.nlsc-floatbox-title { flex: 1; min-width: 0; font-weight: 600; letter-spacing: 0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nlsc-floatbox-dev { flex-shrink: 0; padding: 1px 4px; border-radius: 3px; background: #d97706; color: #fff; font-size: calc(var(--nlsc-font-base, 15px) * 0.73); font-weight: 700; letter-spacing: 0.04em; line-height: 1.25; }
.nlsc-floatbox-eyecare { flex-shrink: 0; display: flex; gap: 2px; margin: 5px 6px 2px; padding: 2px; border-radius: 6px; background: rgba(24,54,40,0.07); }
.nlsc-floatbox-mode { flex: 1; min-width: 0; padding: 3px 4px; border-radius: 4px; border: none; background: transparent; color: inherit; cursor: pointer; font-size: calc(var(--nlsc-font-base, 15px) * 0.87); font-weight: 500; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0.8; transition: opacity 0.15s, background-color 0.15s, color 0.15s, box-shadow 0.15s; }
.nlsc-floatbox-mode:hover { opacity: 1; background: rgba(24,54,40,0.07); }
.nlsc-floatbox-mode.is-active, .nlsc-floatbox-mode[aria-pressed="true"] { background: #18603c; color: #fff; opacity: 1; font-weight: 600; box-shadow: 0 1px 2px rgba(24,96,60,0.3); }
.nlsc-floatbox-mode:focus-visible { outline: none; box-shadow: 0 0 0 2px rgba(24,96,60,0.35); }

/* Close_Control: a top-right × that hides the box (persisting enabled=false).
   Lives inside the draggable header but is excluded from drag (see wireDrag). */
.nlsc-floatbox-close { flex-shrink: 0; width: 18px; height: 18px; border-radius: 4px; border: none; background: transparent; color: inherit; cursor: pointer; padding: 0; display: inline-flex; align-items: center; justify-content: center; opacity: 0.6; transition: opacity 0.15s, background-color 0.15s, transform 0.05s; }
.nlsc-floatbox-close:hover { opacity: 1; background: rgba(24,54,40,0.1); }
.nlsc-floatbox-close:active { transform: scale(0.92); }
.nlsc-floatbox-close:focus-visible { outline: none; box-shadow: 0 0 0 2px rgba(217,119,6,0.35); }
.nlsc-floatbox-close svg { width: 11px; height: 11px; display: block; pointer-events: none; }

.nlsc-floatbox-rows { flex: 1 1 auto; min-height: 0; padding: 4px 6px 12px; max-height: 220px; overflow-y: auto; }
.nlsc-floatbox.is-resized .nlsc-floatbox-rows { max-height: none; }
.nlsc-floatbox-empty { padding: 8px 4px; font-size: calc(var(--nlsc-font-base, 15px) * 0.87); opacity: 0.8; text-align: center; }
.nlsc-floatbox-row { display: flex; align-items: stretch; gap: 0; margin: 3px 0; padding: 0; border-radius: 5px; overflow: hidden; cursor: default; transition: background-color 0.15s, border-color 0.15s, color 0.15s, box-shadow 0.15s; }
.nlsc-floatbox-row:not(.is-hidden) { background: #18603c; border: 1px solid #18603c; color: #ffffff; box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 1px 2px rgba(24,96,60,0.22); }
.nlsc-floatbox-row.is-hidden { background: #ffffff; border: 1px solid rgba(154,43,43,0.28); color: #9a2b2b; }

/* Unified split-pill toggle + pin-above button (Scheme B):
   Left segment = visibility toggle + layer name; right segment = embedded
   full-height pin-above button separated by a subtle hairline when ON. */
.nlsc-floatbox-toggle { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; margin: 0; box-sizing: border-box; padding: 5px 8px; border: none; border-radius: 0; background: transparent; color: inherit; cursor: pointer; font-weight: 600; line-height: 1.3; transition: background-color 0.15s; }
.nlsc-floatbox-toggle input { position: absolute; opacity: 0; width: 0; height: 0; margin: 0; pointer-events: none; }
.nlsc-floatbox-toggle:focus-within { outline: none; box-shadow: inset 0 0 0 2px rgba(255,255,255,0.55); }
.nlsc-floatbox-row:not(.is-hidden) .nlsc-floatbox-toggle:hover { background: rgba(0,0,0,0.12); }
.nlsc-floatbox-row.is-hidden .nlsc-floatbox-toggle { font-weight: 500; }
.nlsc-floatbox-row.is-hidden .nlsc-floatbox-toggle:hover { background: #fdf3f3; }
.nlsc-floatbox-label { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; user-select: none; }

/* Integrated On_Top_Control: seamless full-height right cap inside the ON pill.
   Hidden via display:none when the layer is off so the label spans full width. */
.nlsc-floatbox-top { flex-shrink: 0; width: 26px; align-self: stretch; border: none; border-left: 1px solid rgba(255,255,255,0.24); border-radius: 0; background: rgba(0,0,0,0.10); color: #ffffff; cursor: pointer; padding: 0; display: inline-flex; align-items: center; justify-content: center; opacity: 0.9; transition: background-color 0.15s, opacity 0.15s; }
.nlsc-floatbox-top:hover { opacity: 1; background: rgba(0,0,0,0.22); }
.nlsc-floatbox-top:active { background: rgba(0,0,0,0.30); }
.nlsc-floatbox-top.is-active, .nlsc-floatbox-top[aria-pressed="true"] { background: #d97706; border-left-color: rgba(255,255,255,0.32); color: #ffffff; opacity: 1; }
.nlsc-floatbox-top.is-active:hover, .nlsc-floatbox-top[aria-pressed="true"]:hover { background: #b45309; }
.nlsc-floatbox-top:focus-visible { outline: none; box-shadow: inset 0 0 0 2px rgba(255,255,255,0.65); }
.nlsc-floatbox-top:disabled { display: none; }
.nlsc-floatbox-top svg { width: 16px; height: 16px; display: block; pointer-events: none; }

/* Subtle bottom-right resize grip for Issue #19 adjustable panel dimensions. */
.nlsc-floatbox-resize { position: absolute; right: 0; bottom: 0; width: 14px; height: 14px; padding: 0; border: none; background: transparent; color: inherit; opacity: 0.45; cursor: nwse-resize; display: inline-flex; align-items: flex-end; justify-content: flex-end; z-index: 2; }
.nlsc-floatbox-resize:hover { opacity: 0.9; }
.nlsc-floatbox-resize:focus-visible { outline: none; opacity: 1; box-shadow: 0 0 0 2px rgba(24,96,60,0.35); }
.nlsc-floatbox-resize svg { width: 10px; height: 10px; display: block; pointer-events: none; }

${darkRule(".nlsc-floatbox", "background: rgba(27,31,29,0.95); color: #edf1f4; border-color: rgba(255,255,255,0.14); border-top-color: #2d8a5b;")}
${darkRule(".nlsc-floatbox-header", "border-bottom-color: rgba(255,255,255,0.1); background: rgba(255,255,255,0.05);")}
${darkRule(".nlsc-floatbox-eyecare", "background: rgba(255,255,255,0.08);")}
${darkRule(".nlsc-floatbox-mode:hover", "background: rgba(255,255,255,0.09);")}
${darkRule(".nlsc-floatbox-close:hover", "background: rgba(255,255,255,0.14);")}
${darkRule(".nlsc-floatbox-row.is-hidden", "background: rgba(255,255,255,0.05); border-color: rgba(226,132,132,0.36); color: #e28484;")}
${darkRule(".nlsc-floatbox-row.is-hidden .nlsc-floatbox-toggle:hover", "background: rgba(226,132,132,0.14);")}
`;

/**
 * Inline "bring to front" glyph (dim back square + filled front square),
 * reused from the sidebar's above-button so the two views read identically.
 * Inline SVG lets it inherit the button's `currentColor` (muted off, white on
 * the orange active background).
 */
const ABOVE_GLYPH_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true">' +
  '<rect x="1.5" y="5.5" width="8.5" height="8.5" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.9" opacity="0.78"/>' +
  '<rect x="6" y="1.5" width="8.5" height="8.5" rx="1.6" fill="currentColor"/>' +
  "</svg>";

/** Inline "close" glyph (an ×) for the header's Close_Control. */
const CLOSE_GLYPH_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true">' +
  '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
  "</svg>";

/** Inline diagonal grip lines for the bottom-right resize handle. */
const RESIZE_GLYPH_SVG =
  '<svg viewBox="0 0 12 12" aria-hidden="true">' +
  '<path d="M3 11L11 3M7 11L11 7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
  "</svg>";

function injectStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = NLSC_FLOATBOX_STYLES;
  document.head.appendChild(style);
}

/**
 * Clamp an opacity value to the renderable range. Non-finite input (missing /
 * `NaN` / `Infinity`) falls back to the default; everything else is clamped to
 * the inclusive `[0.1, 1.0]` band so the box can never vanish entirely.
 */
function clampOpacity(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_OPACITY;
  return Math.min(1.0, Math.max(0.1, v));
}

export function createFloatingBox(deps: FloatingBoxDeps): FloatingBoxHandle {
  const { state } = deps;
  const { controller, getLayer } = deps;

  injectStyles();

  // Built once on first mount and reused thereafter: unmount() detaches it
  // from the DOM but keeps the reference, so re-enabling re-attaches the same
  // element with its persisted opacity/position.
  let element: HTMLElement | null = null;
  // Structural anchors the later tasks build on (row rendering / drag).
  let headerEl: HTMLElement | null = null;
  let rowsEl: HTMLElement | null = null;
  let devBadgeEl: HTMLSpanElement | null = null;
  let closeBtnEl: HTMLButtonElement | null = null;
  let eyeCareBarEl: HTMLElement | null = null;
  let resizeHandleEl: HTMLDivElement | null = null;
  let eyeCareBtns: HTMLButtonElement[] = [];
  // Deferred-attach interval handle, active only while document.body is absent.
  let attachTimer: ReturnType<typeof setInterval> | null = null;
  // Enabled-state subscribers (e.g. the sidebar toggle), notified on every
  // transition so the views stay in sync when the box closes via its × button.
  const enabledListeners = new Set<(enabled: boolean) => void>();
  // Per-row element refs for O(1) in-place updates on visibility/above
  // changes, preserving CSS toggle transitions and preventing dropped clicks.
  const rowRefsByCode = new Map<
    string,
    { row: HTMLElement; checkbox: HTMLInputElement; topBtn: HTMLButtonElement }
  >();

  // Drag state. `dragging` gates pointermove/up so a stray move (or a move
  // after the pointer was released) is ignored. The offset is the distance from
  // the pointer to the box's top-left captured at pointerdown, kept constant
  // across the drag so the corner tracks the pointer 1:1 (Req 3.1).
  let dragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let dragPointerId: number | null = null;

  // Resize state for bottom-right pointer drag handle.
  let resizing = false;
  let resizeStartX = 0;
  let resizeStartY = 0;
  let resizeStartW = 0;
  let resizeStartH = 0;
  let resizePointerId: number | null = null;

  function resolveRoot(): HTMLElement | null {
    if (deps.root) return deps.root;
    if (typeof document !== "undefined" && document.body) return document.body;
    return null;
  }

  function buildElement(): HTMLElement {
    const el = document.createElement("div");
    el.className = "nlsc-floatbox";

    // Header doubles as the drag handle (task 6.1 wires the pointer handlers).
    const header = document.createElement("div");
    header.className = "nlsc-floatbox-header";

    const title = document.createElement("span");
    title.className = "nlsc-floatbox-title";
    title.textContent = "NLSC Overlay";
    header.appendChild(title);

    if (deps.devMode) {
      const devBadge = document.createElement("span");
      devBadge.className = "nlsc-floatbox-dev";
      devBadge.textContent = "DEV";
      header.appendChild(devBadge);
      devBadgeEl = devBadge;
    } else {
      devBadgeEl = null;
    }

    // Close_Control: hides the box (enabled=false). Reopened from the sidebar's
    // "顯示懸浮視窗" toggle, which mirrors this via onEnabledChange.
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "nlsc-floatbox-close";
    closeBtn.innerHTML = CLOSE_GLYPH_SVG;
    closeBtn.addEventListener("click", () => setEnabled(false));
    header.appendChild(closeBtn);
    closeBtnEl = closeBtn;

    const eyeCareBar = document.createElement("div");
    eyeCareBar.className = "nlsc-floatbox-eyecare";
    eyeCareBar.setAttribute("role", "group");
    eyeCareBtns = EYE_CARE_MODES.map((m) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nlsc-floatbox-mode";
      btn.dataset.mode = m.id;
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => controller.setEyeCareMode(m.id));
      eyeCareBar.appendChild(btn);
      return btn;
    });
    eyeCareBarEl = eyeCareBar;

    // Row container; populated by renderRows() in task 4.1.
    const rows = document.createElement("div");
    rows.className = "nlsc-floatbox-rows";

    const resizeHandle = document.createElement("div");
    resizeHandle.className = "nlsc-floatbox-resize";
    resizeHandle.setAttribute("role", "separator");
    resizeHandle.innerHTML = RESIZE_GLYPH_SVG;

    el.appendChild(header);
    el.appendChild(eyeCareBar);
    el.appendChild(rows);
    el.appendChild(resizeHandle);

    headerEl = header;
    rowsEl = rows;
    resizeHandleEl = resizeHandle;
    updateStaticLocaleUi(controller.getLocale());
    wireDrag(header);
    wireResize(resizeHandle);
    // Keep rapid toggle clicks or scroll gestures over the floating box from
    // triggering double-click zoom / wheel zoom on WME's map underneath.
    el.addEventListener("dblclick", (e) => e.stopPropagation());
    el.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
    return el;
  }

  function ensureElement(): HTMLElement {
    if (!element) element = buildElement();
    return element;
  }

  /** Set `element.style.opacity` from the (clamped) stored opacity. */
  function applyOpacity(): void {
    if (!element) return;
    element.style.opacity = String(clampOpacity(state.floatBox.opacity));
  }

  /** Apply persisted width/height (or compact defaults when null). */
  function applySize(): void {
    if (!element) return;
    const vw = typeof window !== "undefined" ? window.innerWidth : 0;
    const vh = typeof window !== "undefined" ? window.innerHeight : 0;

    const rawW =
      typeof state.floatBox.width === "number" &&
      Number.isFinite(state.floatBox.width) &&
      state.floatBox.width > 0
        ? state.floatBox.width
        : DEFAULT_WIDTH;
    const maxW = vw > 0 ? Math.max(MIN_WIDTH, vw) : Infinity;
    const width = Math.max(MIN_WIDTH, Math.min(maxW, Math.round(rawW)));
    element.style.width = `${width}px`;

    if (
      typeof state.floatBox.height === "number" &&
      Number.isFinite(state.floatBox.height) &&
      state.floatBox.height > 0
    ) {
      const maxH = vh > 0 ? Math.max(MIN_HEIGHT, vh) : Infinity;
      const height = Math.max(MIN_HEIGHT, Math.min(maxH, Math.round(state.floatBox.height)));
      element.style.height = `${height}px`;
      element.classList.add("is-resized");
    } else {
      element.style.height = "";
      element.classList.remove("is-resized");
    }
  }

  /**
   * Apply the resolved top-left position to the element's inline style. Resolved
   * means: persisted x/y (or the default when null) clamped into the viewport so
   * the whole box — and therefore the drag handle — stays reachable (Req 7.5).
   */
  function applyPosition(): void {
    if (!element) return;
    const { x, y } = resolvePosition();
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
  }

  /** Default top-left position, clear of WME's left sidebar. */
  function defaultPosition(): { x: number; y: number } {
    return { x: DEFAULT_X, y: DEFAULT_Y };
  }

  /**
   * The box's rendered size. jsdom (and an unattached element) reports 0 for
   * layout, so a measured 0 means "size unknown" — we treat it as 0 and let the
   * clamp lower-bound (0) keep the position valid rather than producing a
   * negative upper bound.
   */
  function boxSize(): { width: number; height: number } {
    if (!element) return { width: 0, height: 0 };
    const rect = element.getBoundingClientRect();
    const width = rect.width || element.offsetWidth || 0;
    const height = rect.height || element.offsetHeight || 0;
    return { width, height };
  }

  /** Clamp `v` into `[0, max]`, guarding `max < 0` (box larger than viewport). */
  function clampAxis(v: number, max: number): number {
    return Math.max(0, Math.min(Math.max(0, max), v));
  }

  /**
   * Resolve the position to apply on mount / after a drag: persisted x/y, or the
   * default when either is null, clamped into
   * `[0, innerWidth − boxWidth] × [0, innerHeight − boxHeight]` (Req 7.5).
   */
  function resolvePosition(): { x: number; y: number } {
    let { x, y } = state.floatBox;
    if (x == null || y == null) ({ x, y } = defaultPosition());
    const { width, height } = boxSize();
    const vw = typeof window !== "undefined" ? window.innerWidth : 0;
    const vh = typeof window !== "undefined" ? window.innerHeight : 0;
    return {
      x: clampAxis(x, vw - width),
      y: clampAxis(y, vh - height),
    };
  }

  /**
   * Bind pointer-based drag to the header handle (Req 3). Handlers live on the
   * handle only, so a pointerdown on a row button never starts a drag (Req 3.5).
   * `setPointerCapture`/`releasePointerCapture` are guarded for jsdom, where
   * they may be undefined.
   */
  function wireDrag(handle: HTMLElement): void {
    handle.addEventListener("pointerdown", (e: PointerEvent) => {
      if (!element) return;
      // A pointerdown on an interactive header control (e.g. the close button)
      // must not start a drag, so its click fires cleanly (Req 3.5).
      if ((e.target as HTMLElement | null)?.closest("button")) return;
      const rect = element.getBoundingClientRect();
      // Distance from pointer to the box top-left, held constant for the drag.
      dragOffsetX = e.clientX - rect.left;
      dragOffsetY = e.clientY - rect.top;
      dragging = true;
      dragPointerId = e.pointerId;
      if (typeof handle.setPointerCapture === "function") {
        handle.setPointerCapture(e.pointerId);
      }
      // Suppress text selection during the drag (Req 3.3).
      handle.style.userSelect = "none";
      e.preventDefault();
    });

    handle.addEventListener("pointermove", (e: PointerEvent) => {
      if (!dragging || !element) return;
      const { width, height } = boxSize();
      const vw = typeof window !== "undefined" ? window.innerWidth : 0;
      const vh = typeof window !== "undefined" ? window.innerHeight : 0;
      const left = clampAxis(e.clientX - dragOffsetX, vw - width);
      const top = clampAxis(e.clientY - dragOffsetY, vh - height);
      element.style.left = `${left}px`;
      element.style.top = `${top}px`;
    });

    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (
        dragPointerId !== null &&
        typeof handle.releasePointerCapture === "function"
      ) {
        handle.releasePointerCapture(dragPointerId);
      }
      dragPointerId = null;
      handle.style.userSelect = "";
      // Persist the resting position (Req 3.4, 7.3). parseInt tolerates the
      // trailing "px"; fall back to the resolved position if style is unset.
      if (element) {
        const left = parseInt(element.style.left, 10);
        const top = parseInt(element.style.top, 10);
        const resolved = resolvePosition();
        state.floatBox.x = Number.isFinite(left) ? left : resolved.x;
        state.floatBox.y = Number.isFinite(top) ? top : resolved.y;
        saveState(state);
      }
    };

    handle.addEventListener("pointerup", endDrag);
    handle.addEventListener("pointercancel", endDrag);
  }

  /**
   * Bind pointer-based resizing to the bottom-right grip handle. Double-click
   * resets width and height back to compact defaults (`null`).
   */
  function wireResize(handle: HTMLElement): void {
    handle.addEventListener("pointerdown", (e: PointerEvent) => {
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const parsedW = parseInt(element.style.width, 10);
      const parsedH = parseInt(element.style.height, 10);
      resizeStartX = e.clientX;
      resizeStartY = e.clientY;
      resizeStartW = rect.width || (Number.isFinite(parsedW) ? parsedW : DEFAULT_WIDTH);
      resizeStartH = rect.height || (Number.isFinite(parsedH) ? parsedH : MIN_HEIGHT);
      resizing = true;
      resizePointerId = e.pointerId;
      if (typeof handle.setPointerCapture === "function") {
        handle.setPointerCapture(e.pointerId);
      }
      handle.style.userSelect = "none";
      e.preventDefault();
      e.stopPropagation();
    });

    handle.addEventListener("pointermove", (e: PointerEvent) => {
      if (!resizing || !element) return;
      const rect = element.getBoundingClientRect();
      const vw = typeof window !== "undefined" ? window.innerWidth : 0;
      const vh = typeof window !== "undefined" ? window.innerHeight : 0;
      const maxW = vw > 0 ? Math.max(MIN_WIDTH, vw - Math.max(0, rect.left)) : Infinity;
      const maxH = vh > 0 ? Math.max(MIN_HEIGHT, vh - Math.max(0, rect.top)) : Infinity;
      const nextW = Math.round(
        Math.max(MIN_WIDTH, Math.min(maxW, resizeStartW + (e.clientX - resizeStartX))),
      );
      const nextH = Math.round(
        Math.max(MIN_HEIGHT, Math.min(maxH, resizeStartH + (e.clientY - resizeStartY))),
      );
      element.style.width = `${nextW}px`;
      element.style.height = `${nextH}px`;
      element.classList.add("is-resized");
      e.stopPropagation();
    });

    const endResize = (e: PointerEvent) => {
      if (!resizing) return;
      resizing = false;
      if (
        resizePointerId !== null &&
        typeof handle.releasePointerCapture === "function"
      ) {
        handle.releasePointerCapture(resizePointerId);
      }
      resizePointerId = null;
      handle.style.userSelect = "";
      if (element) {
        const w = parseInt(element.style.width, 10);
        const h = parseInt(element.style.height, 10);
        state.floatBox.width = Number.isFinite(w) && w >= MIN_WIDTH ? w : null;
        state.floatBox.height = Number.isFinite(h) && h >= MIN_HEIGHT ? h : null;
        saveState(state);
      }
      e.stopPropagation();
    };

    handle.addEventListener("pointerup", endResize);
    handle.addEventListener("pointercancel", endResize);

    handle.addEventListener("dblclick", (e) => {
      state.floatBox.width = null;
      state.floatBox.height = null;
      saveState(state);
      applySize();
      e.stopPropagation();
    });
  }

  /**
   * Rebuild the layer list on structural changes (mount or order/add/remove).
   * Visibility and above-slot updates use [[updateRowVisible]] / [[updateRowAbove]]
   * to mutate existing row nodes in-place without interrupting transitions.
   */
  function renderRows(): void {
    if (!rowsEl) return;
    rowsEl.textContent = "";
    rowRefsByCode.clear();

    // List = all registered layers in getOrder() order. Catalog misses (no
    // display metadata to render a name) are skipped.
    const codes = controller.getOrder();

    let rendered = 0;
    for (const code of codes) {
      const layer = getLayer(code);
      if (!layer) continue;
      rowsEl.appendChild(buildRow(code, layer));
      rendered++;
    }

    // Empty state: no registered layer resolved to a row.
    if (rendered === 0) {
      const empty = document.createElement("div");
      empty.className = "nlsc-floatbox-empty";
      empty.textContent = getMessages(controller.getLocale()).floatBoxEmpty;
      rowsEl.appendChild(empty);
    }
  }

  /**
   * Build a single row: visibility pill toggle, layer title, and one
   * On_Top_Control. Clicking the row label/padding also toggles visibility,
   * while clicking On_Top_Control only toggles the above slot.
   */
  function buildRow(code: string, layer: NlscLayer): HTMLElement {
    const locale = controller.getLocale();
    const msg = getMessages(locale);
    const layerTitle = formatLayerTitle(layer, locale);
    const visible = Boolean(state.visible[code]);
    const row = document.createElement("div");
    row.className = visible ? "nlsc-floatbox-row" : "nlsc-floatbox-row is-hidden";

    const toggleLabel = document.createElement("label");
    toggleLabel.className = "nlsc-floatbox-toggle";
    toggleLabel.title = msg.showHide;

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "nlsc-floatbox-checkbox";
    checkbox.checked = visible;
    checkbox.setAttribute("aria-label", msg.showHideLayer(layerTitle));
    checkbox.addEventListener("change", () => {
      controller.setVisible(code, checkbox.checked);
    });

    const label = document.createElement("span");
    label.className = "nlsc-floatbox-label";
    label.textContent = layerTitle;
    label.title = formatLayerTooltip(layer, locale);

    toggleLabel.appendChild(checkbox);
    toggleLabel.appendChild(label);
    row.appendChild(toggleLabel);

    const active = state.aboveCode === code;
    const topBtn = document.createElement("button");
    topBtn.type = "button";
    topBtn.className = active ? "nlsc-floatbox-top is-active" : "nlsc-floatbox-top";
    topBtn.title = msg.pinAboveTitle;
    topBtn.setAttribute("aria-pressed", active ? "true" : "false");
    topBtn.disabled = !visible;
    topBtn.innerHTML = ABOVE_GLYPH_SVG;

    topBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      // Defensive guard: ignore activations targeting a hidden layer.
      if (!state.visible[code]) return;
      controller.setAbove(code, state.aboveCode !== code);
    });

    row.appendChild(topBtn);
    rowRefsByCode.set(code, { row, checkbox, topBtn });
    return row;
  }

  function updateRowVisible(code: string, visible: boolean): void {
    const refs = rowRefsByCode.get(code);
    if (!refs) return;
    refs.checkbox.checked = visible;
    refs.row.classList.toggle("is-hidden", !visible);
    refs.topBtn.disabled = !visible;
  }

  function updateRowAbove(code: string, above: boolean): void {
    const refs = rowRefsByCode.get(code);
    if (!refs) return;
    refs.topBtn.classList.toggle("is-active", above);
    refs.topBtn.setAttribute("aria-pressed", above ? "true" : "false");
  }

  function updateStaticLocaleUi(locale: ResolvedLocale): void {
    const msg = getMessages(locale);
    if (devBadgeEl) devBadgeEl.title = msg.devModeTitle;
    if (closeBtnEl) {
      closeBtnEl.title = msg.floatBoxCloseTitle;
      closeBtnEl.setAttribute("aria-label", msg.floatBoxCloseTitle);
    }
    if (eyeCareBarEl) {
      eyeCareBarEl.setAttribute("aria-label", msg.eyeCareHeading);
    }
    if (resizeHandleEl) {
      resizeHandleEl.title = msg.floatBoxResizeTitle;
      resizeHandleEl.setAttribute("aria-label", msg.floatBoxResizeTitle);
    }
    for (const btn of eyeCareBtns) {
      const mode = btn.dataset.mode as EyeCareMode;
      const text = getEyeCareText(mode, locale);
      btn.textContent = text.label;
      btn.title = `${text.label} — ${text.description}`;
    }
  }

  function updateEyeCareUi(mode: EyeCareMode): void {
    for (const btn of eyeCareBtns) {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  /**
   * Build (once) and attach the box to its root. Idempotent: re-calling while
   * already attached is a no-op beyond re-applying opacity/position. Returns
   * `false` when the root (document.body) is not yet available.
   */
  function applyFontSizeVar(size: number): void {
    if (typeof document === "undefined" || !document.documentElement) return;
    document.documentElement.style.setProperty("--nlsc-font-base", `${size}px`);
  }

  function mount(): boolean {
    ensureElement();
    const target = resolveRoot();
    if (!target) return false;
    if (element!.parentNode !== target) target.appendChild(element!);
    applyFontSizeVar(controller.getFontSize());
    applyOpacity();
    applySize();
    applyPosition();
    updateStaticLocaleUi(controller.getLocale());
    updateEyeCareUi(controller.getEyeCareMode());
    renderRows();
    return true;
  }

  /** Remove the box from the DOM entirely (not merely hidden). */
  function unmount(): void {
    if (element && element.parentNode) {
      element.parentNode.removeChild(element);
    }
  }

  function stopRetry(): void {
    if (attachTimer !== null) {
      clearInterval(attachTimer);
      attachTimer = null;
    }
  }

  /**
   * Retry attaching when the page content isn't ready yet: poll at a ≤1s
   * interval for up to 30s, stopping as soon as the box attaches or the
   * deadline passes (Req 1.5).
   */
  function scheduleRetry(): void {
    if (attachTimer !== null) return;
    if (typeof setInterval === "undefined") return;
    const deadline = Date.now() + ATTACH_RETRY_DEADLINE_MS;
    attachTimer = setInterval(() => {
      if (mount() || Date.now() >= deadline) stopRetry();
    }, ATTACH_RETRY_INTERVAL_MS);
  }

  function setEnabled(enabled: boolean): void {
    const changed = state.floatBox.enabled !== enabled;
    state.floatBox.enabled = enabled;
    saveState(state);
    if (enabled) {
      if (!mount()) scheduleRetry();
    } else {
      stopRetry();
      unmount();
    }
    if (changed) {
      for (const listener of enabledListeners) listener(enabled);
    }
  }

  function setOpacity(opacity: number): void {
    state.floatBox.opacity = clampOpacity(opacity);
    saveState(state);
    applyOpacity();
  }

  function isEnabled(): boolean {
    return state.floatBox.enabled;
  }

  function getOpacity(): number {
    return state.floatBox.opacity;
  }

  function onEnabledChange(listener: (enabled: boolean) => void): () => void {
    enabledListeners.add(listener);
    return () => enabledListeners.delete(listener);
  }

  function destroy(): void {
    stopRetry();
    unmount();
    enabledListeners.clear();
    rowRefsByCode.clear();
    eyeCareBtns = [];
    devBadgeEl = null;
    closeBtnEl = null;
    eyeCareBarEl = null;
    resizeHandleEl = null;
    element = null;
    headerEl = null;
    rowsEl = null;
  }

  // Live sync (Req 8): the box and the sidebar are peer views over the same
  // controller, so every change broadcasts to both regardless of origin.
  // Visibility and above-slot updates mutate existing row nodes in-place so
  // CSS transitions and pointer interactions aren't interrupted; order changes
  // rebuild the row list.
  controller.onVisibleChange((code, visible) => updateRowVisible(code, visible));
  controller.onAboveChange((code, above) => updateRowAbove(code, above));
  controller.onOrderChange(() => renderRows());
  controller.onEyeCareChange((mode) => updateEyeCareUi(mode));
  controller.onFontSizeChange((size) => applyFontSizeVar(size));
  controller.onLanguageChange((locale) => {
    updateStaticLocaleUi(locale);
    renderRows();
  });

  // Mount immediately when enabled so the box appears without opening the
  // settings panel (Req 1.4). If document.body isn't ready, defer with retry.
  if (state.floatBox.enabled) {
    if (!mount()) scheduleRetry();
  }

  const controls: BoxControls = {
    setEnabled,
    setOpacity,
    isEnabled,
    getOpacity,
    onEnabledChange,
  };
  return { controls, destroy };
}
