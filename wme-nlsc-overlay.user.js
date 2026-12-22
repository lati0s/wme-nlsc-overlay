// ==UserScript==
// @name       WME NLSC Overlay
// @name:zh-TW WME NLSC 國土測繪圖資疊加層
// @description       Overlay Taiwan NLSC WMTS tiles in Waze Map Editor
// @description:zh-TW 在 Waze 地圖編輯器（WME）疊加臺灣內政部國土測繪中心（NLSC）WMTS 圖磚作為視覺參考圖層
// @namespace   https://github.com/waze-community-taiwan/wme-nlsc-overlay
// @version     0.5.2
// @author      Waze Community Taiwan
// @license     MIT
// @match       https://www.waze.com/*editor*
// @match       https://beta.waze.com/*editor*
// @connect     wmts.nlsc.gov.tw
// @run-at      document-idle
// @downloadURL https://github.com/waze-community-taiwan/wme-nlsc-overlay/releases/latest/download/wme-nlsc-overlay.user.js
// @updateURL   https://github.com/waze-community-taiwan/wme-nlsc-overlay/releases/latest/download/wme-nlsc-overlay.user.js
// @supportURL  https://github.com/waze-community-taiwan/wme-nlsc-overlay/issues
// @homepageURL https://github.com/waze-community-taiwan/wme-nlsc-overlay
// @grant       unsafeWindow
// @grant       GM_xmlhttpRequest
// ==/UserScript==

(function () {
    'use strict';

    const __SCRIPT_VERSION__ = "0.5.2";
    const __SCRIPT_DEV__ = false;

    // NLSC WMTS template: https://wmts.nlsc.gov.tw/wmts/{LAYER}/default/GoogleMapsCompatible/{z}/{y}/{x}  (note: {y} before {x} — WMTS axis order, NOT slippy)
    const NLSC_ATTRIBUTION = "© 內政部國土測繪中心 NLSC";
    /**
     * Official per-layer native maximum zoom levels published by NLSC at
     * https://maps.nlsc.gov.tw/S09SOA/pro/Wmts_ajax_main.jsp.
     * Because `WMTSCapabilities.xml` omits per-layer `<TileMatrixSetLimits>` and
     * points every layer to `GoogleMapsCompatible` (0..19), clamping against this
     * map keeps layers like CITY/TOWN (17) from requesting blank tiles past their
     * native cap and lets OpenLayers client-upscale them up to WME z=22.
     */
    const NLSC_MAX_ZOOM_BY_CODE = {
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
    const NLSC_LAYERS = [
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

    const CAPABILITIES_URL = "https://wmts.nlsc.gov.tw/wmts/1.0.0/WMTSCapabilities.xml";
    /** Fetch the NLSC WMTS GetCapabilities document and return its <Layer> entries. */
    async function fetchCatalog() {
        return parseCapabilities(await fetchCapabilitiesXml());
    }
    // Waze's editor CSP blocks plain fetch() to wmts.nlsc.gov.tw, so prefer
    // GM_xmlhttpRequest (runs in the Tampermonkey extension context, bypasses
    // page CSP, requires @connect wmts.nlsc.gov.tw in the metablock). Fall back
    // to fetch() for non-Tampermonkey environments (unit tests, harnesses that
    // install their own GM_xmlhttpRequest polyfill).
    function fetchCapabilitiesXml() {
        const gm = typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : undefined;
        if (gm) {
            return new Promise((resolve, reject) => {
                gm({
                    method: "GET",
                    url: CAPABILITIES_URL,
                    onload: (res) => {
                        if (res.status >= 200 && res.status < 300)
                            resolve(res.responseText);
                        else
                            reject(new Error(`NLSC GetCapabilities ${res.status}`));
                    },
                    onerror: () => reject(new Error("NLSC GetCapabilities request failed")),
                    ontimeout: () => reject(new Error("NLSC GetCapabilities timed out")),
                });
            });
        }
        return fetch(CAPABILITIES_URL, { credentials: "omit" }).then(async (res) => {
            if (!res.ok)
                throw new Error(`NLSC GetCapabilities ${res.status}`);
            return res.text();
        });
    }
    // NLSC publishes a single shared `GoogleMapsCompatible` set defining z=0..19,
    // so 19 is the right last-resort fallback when the XML is missing both per-
    // layer limits and matrix-set definitions.
    const FALLBACK_MAX_ZOOM = 19;
    /** Parse a WMTS Capabilities XML string into NlscLayer entries. Exported for tests. */
    function parseCapabilities(xml) {
        const doc = new DOMParser().parseFromString(xml, "application/xml");
        if (doc.getElementsByTagName("parsererror").length > 0)
            return [];
        const matrixSetMax = indexTileMatrixSets(doc);
        const seen = new Set();
        const out = [];
        // `getElementsByTagNameNS("*", localName)` matches by localName across any
        // namespace, so prefixed forms like `<wmts:Layer>` are also picked up.
        for (const el of Array.from(doc.getElementsByTagNameNS("*", "Layer"))) {
            const code = directChildText(el, "Identifier");
            if (!code || seen.has(code))
                continue;
            seen.add(code);
            const title = directChildText(el, "Title") ?? code;
            const rawFormat = directChildText(el, "Format") ?? "";
            const format = rawFormat.toLowerCase().endsWith("/png") ? "png" : "jpeg";
            out.push({
                code,
                title,
                format,
                name: `${code} · ${format} · ${title}`,
                minZoom: 0,
                maxZoom: resolveMaxZoom(code, el, matrixSetMax),
                attribution: NLSC_ATTRIBUTION,
                defaultOpacity: 0.7,
            });
        }
        return out;
    }
    // Walk all <TileMatrixSet> *definitions* under <Contents> and record each
    // set's highest TileMatrix index. The matching <TileMatrixSet> *references*
    // inside <TileMatrixSetLink> have no <Identifier>/<TileMatrix> children, so
    // they're naturally skipped by the filter below.
    function indexTileMatrixSets(doc) {
        const out = new Map();
        for (const set of Array.from(doc.getElementsByTagNameNS("*", "TileMatrixSet"))) {
            const id = directChildText(set, "Identifier");
            if (!id)
                continue;
            let max = -1;
            for (const tm of directChildren(set, "TileMatrix")) {
                const z = parseTileMatrixIndex(directChildText(tm, "Identifier"));
                if (z !== null && z > max)
                    max = z;
            }
            if (max >= 0)
                out.set(id, max);
        }
        return out;
    }
    // Resolve a layer's effective max zoom, preferring the GoogleMapsCompatible
    // link (which is what our OL XYZ URL template requests) and preferring explicit
    // per-layer limits over the referenced matrix set's intrinsic max. When a layer
    // only inherits the shared matrix set's max (no explicit limits), clamp to any
    // known per-layer native limit from `NLSC_MAX_ZOOM_BY_CODE`.
    function resolveMaxZoom(code, layerEl, matrixSetMax) {
        const links = directChildren(layerEl, "TileMatrixSetLink");
        const prioritized = [
            ...links.filter((link) => directChildText(link, "TileMatrixSet") === "GoogleMapsCompatible"),
            ...links.filter((link) => directChildText(link, "TileMatrixSet") !== "GoogleMapsCompatible"),
        ];
        const knownCap = NLSC_MAX_ZOOM_BY_CODE[code];
        for (const link of prioritized) {
            const limits = directChildren(link, "TileMatrixSetLimits")[0];
            if (limits) {
                let max = -1;
                for (const lim of directChildren(limits, "TileMatrixLimits")) {
                    const z = parseTileMatrixIndex(directChildText(lim, "TileMatrix"));
                    if (z !== null && z > max)
                        max = z;
                }
                if (max >= 0)
                    return max;
            }
            const setRef = directChildText(link, "TileMatrixSet");
            if (setRef) {
                const setMax = matrixSetMax.get(setRef);
                if (setMax !== undefined) {
                    return knownCap !== undefined ? Math.min(setMax, knownCap) : setMax;
                }
            }
        }
        return knownCap !== undefined
            ? Math.min(FALLBACK_MAX_ZOOM, knownCap)
            : FALLBACK_MAX_ZOOM;
    }
    // Accept both bare numeric identifiers ("19") and prefixed forms commonly
    // emitted by some WMTS servers ("GoogleMapsCompatible:19").
    function parseTileMatrixIndex(id) {
        if (!id)
            return null;
        const tail = id.includes(":") ? id.slice(id.lastIndexOf(":") + 1) : id;
        const n = Number.parseInt(tail, 10);
        return Number.isFinite(n) ? n : null;
    }
    // Direct-child match (by localName, namespace-agnostic) — avoids matching
    // nested <Identifier> elements inside TileMatrixSetLink/Style/etc.
    function directChildText(parent, localName) {
        for (const child of Array.from(parent.children)) {
            if (child.localName === localName)
                return child.textContent?.trim() ?? null;
        }
        return null;
    }
    function directChildren(parent, localName) {
        return Array.from(parent.children).filter((c) => c.localName === localName);
    }

    /**
     * Per-layer color tinting via SVG `<feColorMatrix>`.
     *
     * NLSC's TOWN/CITY/etc. boundary tiles are pre-rendered PNGs with black
     * strokes on a transparent background — server-side recoloring is impossible
     * and canvas pixel manipulation would require CORS headers NLSC does not send
     * (tainted canvas, broken tiles). Applying an SVG filter to the OpenLayers
     * layer `<div>` recolors every visible pixel while preserving alpha, so
     * anti-aliased edges stay smooth and only the stroke color changes.
     *
     * The matrix `[0 0 0 0 R; 0 0 0 0 G; 0 0 0 0 B; 0 0 0 1 0]` discards the input
     * RGB and emits the constant chosen color; the alpha row is identity, so
     * transparent pixels stay transparent.
     */
    const SVG_NS = "http://www.w3.org/2000/svg";
    const DEFS_ID = "nlsc-tint-defs";
    let defsEl = null;
    function ensureDefs() {
        if (defsEl && defsEl.isConnected)
            return defsEl;
        const existing = document.getElementById(DEFS_ID);
        if (existing && existing instanceof SVGSVGElement) {
            const defs = existing.querySelector("defs");
            if (defs) {
                defsEl = defs;
                return defsEl;
            }
        }
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.id = DEFS_ID;
        svg.setAttribute("width", "0");
        svg.setAttribute("height", "0");
        svg.setAttribute("aria-hidden", "true");
        svg.style.position = "absolute";
        svg.style.width = "0";
        svg.style.height = "0";
        svg.style.overflow = "hidden";
        const defs = document.createElementNS(SVG_NS, "defs");
        svg.appendChild(defs);
        document.body.appendChild(svg);
        defsEl = defs;
        return defsEl;
    }
    function filterId(code) {
        return `nlsc-tint-${code.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
    }
    function hexToRgbFloat(hex) {
        const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
        if (!m)
            return null;
        const n = parseInt(m[1], 16);
        return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
    }
    /**
     * Returns the CSS `filter` value to apply (e.g., `url(#nlsc-tint-TOWN)`) for
     * the given color, or an empty string when no tint should be applied. The
     * SVG `<filter>` node is created/updated as a side effect.
     */
    function filterForColor(code, color) {
        if (!color)
            return "";
        const rgb = hexToRgbFloat(color);
        if (!rgb)
            return "";
        const id = filterId(code);
        const defs = ensureDefs();
        let filter = defs.querySelector(`#${CSS.escape(id)}`);
        let matrix = null;
        if (!filter) {
            filter = document.createElementNS(SVG_NS, "filter");
            filter.id = id;
            filter.setAttribute("x", "0%");
            filter.setAttribute("y", "0%");
            filter.setAttribute("width", "100%");
            filter.setAttribute("height", "100%");
            filter.setAttribute("color-interpolation-filters", "sRGB");
            matrix = document.createElementNS(SVG_NS, "feColorMatrix");
            matrix.setAttribute("type", "matrix");
            filter.appendChild(matrix);
            defs.appendChild(filter);
        }
        else {
            matrix = filter.querySelector("feColorMatrix");
        }
        if (matrix) {
            const [r, g, b] = rgb;
            matrix.setAttribute("values", `0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 1 0`);
        }
        return `url(#${id})`;
    }

    const EYE_CARE_MODES = [
        { id: "off", label: "原色", description: "國土測繪中心原始圖磚配色" },
        { id: "paper", label: "暖紙", description: "柔和米紙色，降低白底刺眼藍光" },
        { id: "muted", label: "霧灰", description: "低彩度霧灰，避免與 WME 彩色道路撞色" },
        { id: "soft-dark", label: "柔暗", description: "深炭灰底色，保留水系藍與綠地色相" },
    ];
    const VALID_MODES = new Set(EYE_CARE_MODES.map((m) => m.id));
    function isEyeCareMode(value) {
        return typeof value === "string" && VALID_MODES.has(value);
    }
    /**
     * Aerial / orthophoto layers (`PHOTO*`, `TOPO*PHOTO*`, `Asrs_*`) are real-world
     * imagery: dim gently instead of applying sepia or luminance inversion.
     */
    function isPhotoLayer(code) {
        return /PHOTO/i.test(code) || /^Asrs_/i.test(code);
    }
    function eyeCareFilter(code, mode) {
        if (mode === "off")
            return "";
        if (isPhotoLayer(code)) {
            switch (mode) {
                case "paper":
                    return "brightness(0.84) contrast(1.04)";
                case "muted":
                    return "brightness(0.82) contrast(1.05)";
                case "soft-dark":
                    return "brightness(0.80) contrast(1.05)";
            }
        }
        switch (mode) {
            case "paper":
                return "brightness(0.90) contrast(1.03) sepia(24%) saturate(0.75)";
            case "muted":
                return "brightness(0.82) contrast(1.08) saturate(0.25)";
            case "soft-dark":
                return "invert(88%) hue-rotate(180deg) brightness(0.96) contrast(1.08) saturate(0.55)";
        }
    }
    const EYE_CARE_STYLE_ID = "nlsc-eyecare-styles";
    const NLSC_IMG = 'img[src*="://wmts.nlsc.gov.tw/wmts/"]';
    const PHOTO_SELECTORS = [
        `${NLSC_IMG}[src*="PHOTO"]`,
        `${NLSC_IMG}[src*="photo"]`,
        `${NLSC_IMG}[src*="Photo"]`,
        `${NLSC_IMG}[src*="/wmts/Asrs_"]`,
        `${NLSC_IMG}[src*="/wmts/ASRS_"]`,
        `${NLSC_IMG}[src*="/wmts/asrs_"]`,
    ];
    function escapeCssAttrValue(value) {
        return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    }
    function collectLayerColorEntries(layerColors) {
        if (!layerColors)
            return [];
        const entries = layerColors instanceof Map
            ? Array.from(layerColors.entries())
            : Object.entries(layerColors);
        return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    }
    /**
     * Build a stylesheet targeting individual 256x256 NLSC WMTS `<img>` tiles
     * instead of `tileLayer.div` so Chromium never allocates an oversized offscreen
     * filter texture on panned OL2 layers or flashes unfiltered `olBackBuffer` tiles.
     */
    function buildEyeCareCss(mode, layerColors) {
        const rules = [];
        if (mode !== "off") {
            const mapFilter = eyeCareFilter("EMAP5", mode);
            if (mapFilter) {
                rules.push(`${NLSC_IMG} { filter: ${mapFilter} !important; }`);
            }
            const photoFilter = eyeCareFilter("PHOTO2", mode);
            if (photoFilter) {
                rules.push(`${PHOTO_SELECTORS.join(",\n")} {\n  filter: ${photoFilter} !important;\n}`);
            }
        }
        for (const [code, color] of collectLayerColorEntries(layerColors)) {
            const tint = filterForColor(code, color ?? null);
            if (!tint)
                continue;
            const escaped = escapeCssAttrValue(code);
            rules.push(`${NLSC_IMG}[src*="/wmts/${escaped}/"] { filter: ${tint} !important; }`);
        }
        return rules.join("\n");
    }
    /**
     * Synchronize `<style id="nlsc-eyecare-styles">` in `doc` with the active
     * eye-care mode and per-layer tint colors. Idempotent when unchanged.
     */
    function syncEyeCareStyles(mode, layerColors, doc = document) {
        let styleEl = doc.getElementById(EYE_CARE_STYLE_ID);
        if (!styleEl) {
            styleEl = doc.createElement("style");
            styleEl.id = EYE_CARE_STYLE_ID;
            (doc.head ?? doc.documentElement).appendChild(styleEl);
        }
        const css = buildEyeCareCss(mode, layerColors);
        if (styleEl.textContent !== css) {
            styleEl.textContent = css;
        }
        return styleEl;
    }

    const LANGUAGE_PREFS = ["auto", "zh-TW", "en"];
    const VALID_LANGUAGE_PREFS = new Set(LANGUAGE_PREFS);
    function isLanguagePref(value) {
        return typeof value === "string" && VALID_LANGUAGE_PREFS.has(value);
    }
    /**
     * Resolve the effective UI locale from user preference + detected WME locale.
     * Standalone environments (no WME host, null/undefined detectedLocale) fall back
     * to `"zh-TW"` to preserve backward-compatible defaults.
     */
    function resolveLocale(pref, detectedLocale) {
        if (pref === "zh-TW")
            return "zh-TW";
        if (pref === "en")
            return "en";
        if (typeof detectedLocale === "string") {
            const trimmed = detectedLocale.trim();
            if (trimmed.length > 0) {
                return /^zh\b/i.test(trimmed) ? "zh-TW" : "en";
            }
        }
        return "zh-TW";
    }
    /**
     * Safely probe the active WME / browser locale string.
     */
    function detectWmeLocale(sdk, pageWindow) {
        try {
            const sdkLocale = sdk?.Settings?.getLocale?.()?.localeCode;
            if (typeof sdkLocale === "string" && sdkLocale.trim()) {
                return sdkLocale.trim();
            }
        }
        catch {
            // sdk.Settings may be unavailable in mock harnesses or early boot.
        }
        const win = pageWindow ?? (typeof window !== "undefined" ? window : undefined);
        try {
            const i18n = win?.I18n;
            const i18nLocale = typeof i18n?.currentLocale === "function"
                ? i18n.currentLocale()
                : i18n?.locale;
            if (typeof i18nLocale === "string" && i18nLocale.trim()) {
                return i18nLocale.trim();
            }
        }
        catch {
            // ignore
        }
        try {
            const pathname = win?.location?.pathname;
            if (typeof pathname === "string") {
                const m = /^\/([a-z]{2,3}(?:-[a-zA-Z0-9]+)*)\/editor\b/i.exec(pathname);
                if (m)
                    return m[1];
            }
        }
        catch {
            // ignore
        }
        try {
            const htmlLang = win?.document?.documentElement?.lang;
            if (typeof htmlLang === "string" && htmlLang.trim()) {
                return htmlLang.trim();
            }
        }
        catch {
            // ignore
        }
        try {
            const navLang = win?.navigator?.language;
            if (typeof navLang === "string" && navLang.trim()) {
                return navLang.trim();
            }
        }
        catch {
            // ignore
        }
        return "zh-TW";
    }
    /** English display names for known NLSC WMTS layers (Approach A). */
    const NLSC_EN_LAYER_TITLES = {
        EMAP: "Taiwan e-Map",
        EMAP01: "Taiwan e-Map (Grayscale)",
        EMAP1: "Taiwan e-Map (Classic)",
        EMAP2: "Taiwan e-Map (Transparent Roads)",
        EMAP5: "Taiwan e-Map (Contours + House Numbers)",
        EMAP5_OPENDATA: "Taiwan e-Map Open Data (97m)",
        EMAP6: "Taiwan e-Map (No Contours)",
        EMAP6_OPENDATA: "Taiwan e-Map Open Data (No Contours, 97m)",
        EMAP7: "Taiwan e-Map (Contours, No House Numbers)",
        EMAP8: "Taiwan e-Map (English)",
        EMAP9: "Taiwan e-Map (Roads & Rail Only)",
        EMAP12: "Taiwan e-Map (High Contrast)",
        EMAP15: "Taiwan e-Map (Simplified)",
        EMAP16: "Taiwan e-Map (No Contours or House Numbers)",
        PHOTO2: "Orthoimagery (Aerial Photo)",
        PHOTO_MIX: "Orthoimagery (Hybrid)",
        CITY: "County / City Boundaries",
        TOWN: "Township / District Boundaries",
        Village: "Village Boundaries",
        LANDSECT: "Cadastral Section Boundaries",
        LANDSECT2: "Cadastral Section Boundaries (Alt)",
        LUIMAP: "Land Use Investigation Map",
        SCHOOL: "School District Boundaries",
        ConvenienceStore: "Convenience Stores",
        B5000: "1/5,000 Basic Topographic Map",
        MB5000: "1/5,000 Monochrome Topographic Map",
        B25000: "1/25,000 Topographic Map",
        B50000: "1/50,000 Topographic Map",
        B100000: "1/100,000 Topographic Map",
        DMAPS: "Disaster Potential Maps",
    };
    function formatLayerTitle(layer, locale) {
        if (locale === "zh-TW")
            return layer.title;
        return NLSC_EN_LAYER_TITLES[layer.code] ?? layer.title;
    }
    function formatLayerTooltip(layer, locale) {
        if (locale === "zh-TW")
            return layer.title;
        const en = NLSC_EN_LAYER_TITLES[layer.code];
        if (en && layer.title && layer.title !== en && layer.title !== layer.code) {
            return `${en} (${layer.title})`;
        }
        return en ?? layer.title;
    }
    function formatLayerOptionText(layer, locale) {
        if (locale === "zh-TW")
            return layer.name;
        const en = NLSC_EN_LAYER_TITLES[layer.code];
        return en ? `${layer.code} · ${layer.format} · ${en}` : layer.name;
    }
    const MESSAGES = {
        "zh-TW": {
            devModeTitle: "開發測試模式 (Dev Mode)",
            selectPlaceholder: "選擇圖層…",
            addBtn: "新增",
            dragToReorder: "拖曳調整順序",
            showHide: "顯示／隱藏",
            showHideLayer: (title) => `顯示／隱藏 ${title}`,
            colorTitle: "顏色",
            originalColorTitle: "原色",
            customColorLabel: "自訂",
            pinAboveTitle: "置於物件之上",
            removeLayerTitle: "移除圖層",
            layerOpacityTitle: "圖層不透明度",
            eyeCareHeading: "護眼模式",
            floatBoxHeading: "懸浮視窗",
            floatBoxToggleTitle: "顯示／隱藏懸浮視窗",
            floatBoxShowLabel: "顯示懸浮視窗",
            floatBoxOpacityTitle: "懸浮視窗透明度",
            floatBoxCloseTitle: "關閉懸浮視窗",
            floatBoxResizeTitle: "拖曳調整大小（雙擊重設）",
            floatBoxEmpty: "目前沒有已加入的圖層",
            languageHeading: "介面語言",
            fontSizeHeading: "文字大小",
            fontSizeSliderTitle: "等比調整介面文字大小（雙擊重設）",
            langAutoLabel: "自動",
            langAutoTitle: "自動跟隨 WME 介面語言",
            langZhTwLabel: "繁體中文",
            langEnLabel: "English",
            termsLink: "服務使用條款",
            termsClose: "關閉",
        },
        en: {
            devModeTitle: "Development / Test Mode",
            selectPlaceholder: "Select a layer…",
            addBtn: "Add",
            dragToReorder: "Drag to reorder",
            showHide: "Show / Hide",
            showHideLayer: (title) => `Show / Hide ${title}`,
            colorTitle: "Tint color",
            originalColorTitle: "Original color",
            customColorLabel: "Custom",
            pinAboveTitle: "Pin above WME objects",
            removeLayerTitle: "Remove layer",
            layerOpacityTitle: "Layer opacity",
            eyeCareHeading: "Eye-Care Mode",
            floatBoxHeading: "Floating Panel",
            floatBoxToggleTitle: "Show / Hide floating panel",
            floatBoxShowLabel: "Show floating panel",
            floatBoxOpacityTitle: "Floating panel opacity",
            floatBoxCloseTitle: "Close floating panel",
            floatBoxResizeTitle: "Drag to resize (double-click to reset)",
            floatBoxEmpty: "No layers added",
            languageHeading: "Language",
            fontSizeHeading: "Font Size",
            fontSizeSliderTitle: "Scale UI font size proportionally (double-click to reset)",
            langAutoLabel: "Auto",
            langAutoTitle: "Follow WME interface language",
            langZhTwLabel: "繁體中文",
            langEnLabel: "English",
            termsLink: "Terms of Service",
            termsClose: "Close",
        },
    };
    function getMessages(locale) {
        return MESSAGES[locale];
    }
    const EYE_CARE_TEXT = {
        "zh-TW": {
            off: { label: "原色", description: "國土測繪中心原始圖磚配色" },
            paper: { label: "暖紙", description: "柔和米紙色，降低白底刺眼藍光" },
            muted: { label: "霧灰", description: "低彩度霧灰，避免與 WME 彩色道路撞色" },
            "soft-dark": { label: "柔暗", description: "深炭灰底色，保留水系藍與綠地色相" },
        },
        en: {
            off: { label: "Off", description: "Original NLSC map tile colors" },
            paper: {
                label: "Paper",
                description: "Warm paper tone to reduce bright white glare",
            },
            muted: {
                label: "Muted",
                description: "Low-saturation gray so WME road colors stand out",
            },
            "soft-dark": {
                label: "Dark",
                description: "Soft charcoal dark theme preserving water and park hues",
            },
        },
    };
    function getEyeCareText(mode, locale) {
        return EYE_CARE_TEXT[locale][mode];
    }

    const DEFAULT_FONT_SIZE = 15;
    const MIN_FONT_SIZE = 12;
    const MAX_FONT_SIZE = 20;
    const STORAGE_KEY = "wme-nlsc-overlay:state";
    const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
    function parseFontSize(value) {
        if (typeof value !== "number" || !Number.isFinite(value)) {
            return DEFAULT_FONT_SIZE;
        }
        return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(value)));
    }
    /** Default floating-box settings, used on fresh installs and as fallbacks. */
    function defaultFloatBox() {
        return { enabled: true, opacity: 0.9, x: null, y: null, width: null, height: null };
    }
    /**
     * Validate the persisted `floatBox` defensively, matching the tolerant style of
     * the rest of [[loadState]]. Missing key or invalid fields fall back to the
     * defaults so older states (no `floatBox`) and corrupt values stay safe.
     */
    function parseFloatBox(value) {
        if (typeof value !== "object" || value === null)
            return defaultFloatBox();
        const raw = value;
        const enabled = typeof raw.enabled === "boolean" ? raw.enabled : true;
        const opacity = typeof raw.opacity === "number" && Number.isFinite(raw.opacity)
            ? Math.min(1.0, Math.max(0.1, raw.opacity))
            : 0.9;
        const x = typeof raw.x === "number" && Number.isFinite(raw.x) ? raw.x : null;
        const y = typeof raw.y === "number" && Number.isFinite(raw.y) ? raw.y : null;
        const width = typeof raw.width === "number" && Number.isFinite(raw.width) && raw.width > 0
            ? raw.width
            : null;
        const height = typeof raw.height === "number" && Number.isFinite(raw.height) && raw.height > 0
            ? raw.height
            : null;
        return { enabled, opacity, x, y, width, height };
    }
    function emptyState() {
        return {
            visible: {},
            opacity: {},
            userLayers: [],
            removedDefaults: [],
            color: {},
            aboveCode: null,
            layerOrder: [],
            floatBox: defaultFloatBox(),
            eyeCareMode: "off",
            language: "auto",
            fontSize: DEFAULT_FONT_SIZE,
        };
    }
    function loadState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw)
                return emptyState();
            const parsed = JSON.parse(raw);
            const color = {};
            if (parsed && typeof parsed.color === "object" && parsed.color !== null) {
                for (const [k, v] of Object.entries(parsed.color)) {
                    if (typeof v === "string" && HEX_COLOR_RE.test(v))
                        color[k] = v;
                }
            }
            const layerOrder = parsed && Array.isArray(parsed.layerOrder)
                ? parsed.layerOrder.filter((c) => typeof c === "string")
                : [];
            // `aboveCode` is the new single-slot model. If the persisted state was
            // written by a previous version that used `above: Record<string, boolean>`,
            // migrate: pick whichever true-entry is highest in layerOrder (= topmost
            // in the sidebar) so the user's most-recent intent survives. Falls back
            // to the first true key if no order is recorded.
            let aboveCode = null;
            const parsedAny = parsed;
            if (typeof parsedAny?.aboveCode === "string") {
                aboveCode = parsedAny.aboveCode;
            }
            else if (parsedAny?.aboveCode === null) {
                aboveCode = null;
            }
            else if (parsedAny?.above && typeof parsedAny.above === "object") {
                const truthy = [];
                for (const [k, v] of Object.entries(parsedAny.above)) {
                    if (v === true)
                        truthy.push(k);
                }
                if (truthy.length === 1) {
                    aboveCode = truthy[0];
                }
                else if (truthy.length > 1) {
                    const set = new Set(truthy);
                    aboveCode = layerOrder.find((c) => set.has(c)) ?? truthy[0];
                }
            }
            return {
                visible: parsed && typeof parsed.visible === "object" && parsed.visible !== null
                    ? parsed.visible
                    : {},
                opacity: parsed && typeof parsed.opacity === "object" && parsed.opacity !== null
                    ? parsed.opacity
                    : {},
                color,
                aboveCode,
                userLayers: parsed && Array.isArray(parsed.userLayers)
                    ? parsed.userLayers.filter((c) => typeof c === "string")
                    : [],
                removedDefaults: parsed && Array.isArray(parsed.removedDefaults)
                    ? parsed.removedDefaults.filter((c) => typeof c === "string")
                    : [],
                layerOrder,
                floatBox: parseFloatBox(parsed?.floatBox),
                eyeCareMode: isEyeCareMode(parsed?.eyeCareMode) ? parsed.eyeCareMode : "off",
                language: isLanguagePref(parsed?.language) ? parsed.language : "auto",
                fontSize: parseFontSize(parsed?.fontSize),
            };
        }
        catch {
            return emptyState();
        }
    }
    function saveState(state) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        }
        catch {
            // localStorage may be unavailable (quota / privacy mode) — drop silently.
        }
    }

    /**
     * Dark-theme ancestor selectors supported by the userscript UI:
     * - WME native dark theme: `[wz-theme="dark"]`
     * - WME Studio dark theme: `[data-wme-studio-theme="dark"]`
     * - Generic dark theme fallback: `[data-theme="dark"]`
     */
    const DARK_THEME_SELECTORS = [
        '[wz-theme="dark"]',
        '[data-wme-studio-theme="dark"]',
        '[data-theme="dark"]',
    ];
    /**
     * Expand one or more comma-separated selectors across every supported
     * dark-theme ancestor selector and return a single CSS rule string.
     */
    function darkRule(selectors, declarations) {
        const expanded = selectors
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .flatMap((sel) => DARK_THEME_SELECTORS.map((prefix) => `${prefix} ${sel}`))
            .join(", ");
        return `${expanded} { ${declarations} }`;
    }

    /**
     * Terms-of-service dialog. Adds a "服務使用條款" / "Terms of Service" footer link
     * to the sidebar that opens a modal with the full TOS text. Content mirrors
     * TERMS.md in the repo root; keep both in sync when editing.
     */
    const STYLE_ID$2 = "nlsc-terms-styles";
    const STYLES = `
.nlsc-terms-footer { margin-top: 14px; padding-top: 10px; border-top: 1px solid rgba(24,54,40,0.12); text-align: center; }
.nlsc-terms-link { background: none; border: none; padding: 2px 6px; color: #18603c; cursor: pointer; font-size: calc(var(--nlsc-font-base, 15px) * 0.87); opacity: 0.9; text-decoration: underline; text-underline-offset: 2px; }
.nlsc-terms-link:hover { opacity: 1; }
.nlsc-terms-link:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(24,96,60,0.28); border-radius: 4px; }

.nlsc-modal-backdrop { position: fixed; inset: 0; background: rgba(15,28,22,0.48); z-index: 2147483100; display: flex; align-items: center; justify-content: center; padding: 24px; }
.nlsc-modal { background: #f8faf8; color: #16241d; border: 1px solid rgba(24,54,40,0.16); border-top: 2px solid #18603c; border-radius: 8px; max-width: 760px; width: 100%; max-height: 100%; display: flex; flex-direction: column; box-shadow: 0 18px 48px rgba(15,28,22,0.3); }
.nlsc-modal-header { display: flex; align-items: center; gap: 10px; padding: 14px 18px; border-bottom: 1px solid rgba(24,54,40,0.12); }
.nlsc-modal-title { flex: 1; font-size: calc(var(--nlsc-font-base, 15px) * 1.2); font-weight: 600; margin: 0; }
.nlsc-modal-close { background: transparent; border: none; color: inherit; cursor: pointer; padding: 4px 10px; border-radius: 5px; font-size: calc(var(--nlsc-font-base, 15px) * 1.2); line-height: 1; opacity: 0.7; }
.nlsc-modal-close:hover { opacity: 1; background: rgba(154,43,43,0.12); color: #9a2b2b; }
.nlsc-modal-body { padding: 16px 20px 20px; overflow-y: auto; font-size: calc(var(--nlsc-font-base, 15px) * 1.07); line-height: 1.7; }
.nlsc-modal-body h3 { font-size: calc(var(--nlsc-font-base, 15px) * 1.13); font-weight: 600; margin: 18px 0 8px; }
.nlsc-modal-body h3:first-child { margin-top: 0; }
.nlsc-modal-body p { margin: 0 0 10px; }
.nlsc-modal-body ol, .nlsc-modal-body ul { margin: 4px 0 8px; padding-left: 22px; }
.nlsc-modal-body li { margin: 4px 0; }
.nlsc-modal-body a { color: #18603c; }
.nlsc-modal-body strong { font-weight: 600; }
.nlsc-modal-body .nlsc-terms-meta { margin-top: 18px; padding-top: 12px; border-top: 1px solid rgba(24,54,40,0.12); font-size: calc(var(--nlsc-font-base, 15px) * 0.87); opacity: 0.8; }

${darkRule(".nlsc-terms-link", "color: #52b788;")}
${darkRule(".nlsc-modal", "background: #1b1f1d; color: #edf1f4; border-color: rgba(255,255,255,0.14); border-top-color: #2d8a5b;")}
${darkRule(".nlsc-modal-header", "border-bottom-color: rgba(255,255,255,0.12);")}
${darkRule(".nlsc-modal-body a", "color: #52b788;")}
${darkRule(".nlsc-modal-body .nlsc-terms-meta", "border-top-color: rgba(255,255,255,0.12);")}
${darkRule(".nlsc-terms-footer", "border-top-color: rgba(255,255,255,0.12);")}
${darkRule(".nlsc-modal-close:hover", "background: rgba(226,132,132,0.14); color: #e28484;")}
`;
    function injectStyles$2() {
        if (typeof document === "undefined")
            return;
        if (document.getElementById(STYLE_ID$2))
            return;
        const style = document.createElement("style");
        style.id = STYLE_ID$2;
        style.textContent = STYLES;
        document.head.appendChild(style);
    }
    const TERMS_HTML_ZH_TW = `
<p><strong>WME NLSC Overlay</strong>（以下簡稱「本套件」）是由 lati0s 開發的個人使用 Tampermonkey 使用者腳本，於 Waze Map Editor（WME）中疊加內政部國土測繪中心（以下簡稱「國土測繪中心」）所提供之國土測繪圖資服務雲 (<a href="https://maps.nlsc.gov.tw" target="_blank" rel="noopener">https://maps.nlsc.gov.tw</a>) WMTS 圖磚作為視覺參考圖層。當您安裝、啟用或使用本套件時，即代表您無條件同意本使用條款：</p>

<h3>一、服務性質</h3>
<ol>
  <li>本套件係指由本專案維護者所發佈之 Tampermonkey 使用者腳本，其唯一功能為：在使用者本機瀏覽器內，向國土測繪中心 OGC WMTS 圖磚服務請求圖磚，並將其顯示於 Waze Map Editor 地圖畫面上。</li>
  <li>本套件不儲存、不轉售、不重新散布國土測繪中心之任何圖資內容；所有圖磚皆由使用者本機瀏覽器直接向國土測繪中心取得。</li>
  <li>本套件並非 Waze 或國土測繪中心之官方產品，亦未與任一方建立合作、贊助、背書或代理關係。</li>
</ol>

<h3>二、與國土測繪中心條款之關係</h3>
<ol>
  <li>本套件實際使用之圖磚資料來源為國土測繪中心國土測繪圖資服務雲。當您使用本套件時，等同於透過本套件使用該服務，<strong>您必須一併遵守國土測繪中心所公告之《服務使用條款》</strong>。</li>
  <li>若本條款與國土測繪中心《服務使用條款》就同一事項規範有所衝突，<strong>就圖資使用之部分，以國土測繪中心《服務使用條款》為準</strong>。</li>
  <li>國土測繪中心《服務使用條款》中關於下列事項之規範，對使用者具有完整拘束力，本套件僅就重點摘錄如下，使用者仍應以國土測繪中心公告之原文為準：
    <ul>
      <li><strong>合法用途：</strong>得於網路、影片、宣導用印刷品或論文發表等合法用途中公開顯示內容並附上來源資訊，<strong>但不得大量下載內容</strong>。</li>
      <li><strong>著作權保護：</strong>圖磚中可能包含國土測繪中心之識別資料、版權或著作權聲明等註記或符號，<strong>不得以任何方式改變、移除或遮蔽</strong>。</li>
      <li><strong>使用限制：</strong>國土測繪中心得隨時根據系統設定限制使用次數、資料量或網路頻寬，無須事先聲明。</li>
      <li><strong>服務變動：</strong>國土測繪中心保留未來中止服務、改成付費服務、在地圖上放置廣告等權利，並得隨時修改、暫停或終止服務。</li>
    </ul>
  </li>
  <li>本套件維護者得配合國土測繪中心服務之異動，隨時調整本套件圖層設定、預設來源網址或停用相關功能，無須事先通知。</li>
</ol>

<h3>三、與 Waze 之關係</h3>
<ol>
  <li>本套件並非 Waze 官方工具，亦未經 Waze, Inc. 或其關係企業審查、認可或背書。</li>
  <li>使用本套件時，您仍須遵守 Waze Map Editor 之服務條款、編輯規範與當地社群守則。因使用本套件造成 Waze 帳號權益受損（包含但不限於編輯權限調整、停權等），由使用者自行承擔，本套件維護者不負任何責任。</li>
</ol>

<h3>四、合理使用與禁止行為</h3>
<p>使用本套件時，您不得從事下列行為：</p>
<ol>
  <li>大量、自動化或批次下載國土測繪中心圖磚至本機儲存、再散布或商業利用。</li>
  <li>改造本套件以繞過國土測繪中心對於使用次數、資料量、頻寬之限制。</li>
  <li>移除、改變或遮蔽圖磚上之版權聲明、識別資料或浮水印。</li>
  <li>將本套件取得之圖磚作為付費服務、登入會員才可瀏覽之圖資、或其他違反國土測繪中心《服務使用條款》之用途。</li>
  <li>將圖磚或衍生內容用於違反中華民國法令、Waze 服務條款或公共秩序善良風俗之用途。</li>
</ol>

<h3>五、免責聲明</h3>
<ol>
  <li>本套件以「現狀」（AS IS）提供，本套件維護者<strong>不就</strong>本套件之可用性、及時性、安全性、正確性或可靠性提供任何明示或默示擔保。</li>
  <li>國土測繪中心對其服務之可用性、及時性、安全性、可靠性及圖資正確性不負任何責任；同理，本套件維護者就因國土測繪中心服務異常、圖資錯誤、服務中斷或變動所造成之任何損失，亦不負任何責任。</li>
  <li>您因使用、無法使用、或誤用本套件所造成之任何直接、間接、附隨、特別或衍生性損害（包含但不限於 Waze 編輯錯誤、帳號權益損失、資料遺失），由使用者自行承擔全部風險。</li>
  <li>您經由本套件、本套件維護者或其相關討論管道所取得之任何建議或資訊，無論口頭或書面，若造成任何損失，本套件維護者均不承擔任何責任。</li>
</ol>

<h3>六、服務變動與終止</h3>
<ol>
  <li>本套件維護者得隨時於未事前通知之情況下，修改、暫停、終止或下架本套件之全部或部分功能。</li>
  <li>國土測繪中心若中止、變更或對 WMTS 服務增列收費或其他條件，本套件得隨之停用相關圖層或整體功能，使用者不得異議。</li>
  <li>本套件將持續更新；您可能需要配合升級至最新版本以維持正常運作，更新訊息將於本專案 <a href="https://github.com/waze-community-taiwan/wme-nlsc-overlay" target="_blank" rel="noopener">GitHub 頁面</a> 公布。</li>
</ol>

<h3>七、智慧財產權</h3>
<ol>
  <li>本套件原始碼依 MIT License 授權釋出，著作權人為 Waze Community Taiwan。</li>
  <li>國土測繪中心圖磚（包含但不限於 EMAP、TOWN、CITY、LANDSECT 等系列）之著作權、識別標誌及相關權利，<strong>全部歸屬於國土測繪中心或其原始權利人</strong>，本套件不主張任何權利，亦未取得任何授權，您透過本套件取得圖磚並不代表您取得任何著作權。</li>
</ol>

<h3>八、條款修改</h3>
<p>本套件維護者保留隨時修改本使用條款之權利，修改後之條款於本專案 GitHub 倉庫公告時生效。您於條款修改後繼續使用本套件，即視為同意修改後之條款。</p>

<h3>九、準據法與管轄</h3>
<p>本使用條款之解釋與適用以中華民國法令為準據法。因本條款所生之爭議，以臺灣臺北地方法院為第一審管轄法院。</p>

<h3>十、解釋權</h3>
<p>本使用條款若有疑義或未盡事宜，本套件維護者保留最終解釋權；涉及國土測繪中心圖資使用之部分，以國土測繪中心公告之解釋為準。</p>

<p class="nlsc-terms-meta">聯絡方式：<a href="https://github.com/lati0s/wme-nlsc-overlay/issues" target="_blank" rel="noopener">GitHub Issues</a>　·　最後更新日期：2026 年 5 月 25 日</p>
`;
    const TERMS_HTML_EN = `
<p><em>Note: This English translation is provided for convenience only. In the event of any discrepancy or ambiguity, the Traditional Chinese original and the official Terms of Use of the National Land Surveying and Mapping Center (NLSC) shall prevail.</em></p>

<p><strong>WME NLSC Overlay</strong> (hereinafter referred to as the "Script") is a personal-use Tampermonkey userscript originally developed by <code>lati0s</code> to overlay WMTS map tiles provided by the National Land Surveying and Mapping Center (NLSC), Ministry of the Interior (<a href="https://maps.nlsc.gov.tw" target="_blank" rel="noopener">https://maps.nlsc.gov.tw</a>), inside the Waze Map Editor (WME) as a visual reference layer. By installing, enabling, or using this Script, you unconditionally agree to these Terms of Service:</p>

<h3>1. Nature of Service</h3>
<ol>
  <li>This Script is a Tampermonkey userscript published by the project maintainers whose sole function is to request OGC WMTS map tiles from NLSC directly inside your local browser and display them on the Waze Map Editor map canvas.</li>
  <li>This Script does not store, resell, or redistribute any NLSC map data; all tiles are fetched directly from NLSC by your local browser.</li>
  <li>This Script is not an official product of Waze or NLSC, and no partnership, sponsorship, endorsement, or agency relationship exists with either party.</li>
</ol>

<h3>2. Relationship to NLSC Terms of Use</h3>
<ol>
  <li>The map tiles used by this Script originate from NLSC's Taiwan Map Service. Using those tiles through this Script constitutes using NLSC's service, and <strong>you must comply with NLSC's official Terms of Use</strong>.</li>
  <li>In the event of any conflict between these Terms and NLSC's Terms of Use regarding map data usage, <strong>NLSC's Terms of Use shall govern</strong>.</li>
  <li>The following obligations from NLSC's Terms of Use are summarized below for convenience, while the official NLSC text remains authoritative:
    <ul>
      <li><strong>Permitted Use:</strong> Tiles may be displayed publicly with attribution for lawful purposes such as websites, videos, educational print materials, or academic publications, <strong>but bulk downloading is prohibited</strong>.</li>
      <li><strong>Copyright Protection:</strong> Watermarks, copyright notices, or identifying marks embedded in tiles <strong>must not be altered, removed, or obscured in any manner</strong>.</li>
      <li><strong>Usage Limits:</strong> NLSC may restrict request counts, data volume, or bandwidth at any time according to system policies without prior notice.</li>
      <li><strong>Service Changes:</strong> NLSC reserves the right to discontinue the service, convert it to a paid service, display advertisements on maps, or modify, suspend, or terminate the service at any time.</li>
    </ul>
  </li>
  <li>Project maintainers may adjust layer configurations, default tile endpoints, or disable related features at any time without prior notice in response to changes in NLSC's service.</li>
</ol>

<h3>3. Relationship to Waze</h3>
<ol>
  <li>This Script is not an official Waze tool and has not been reviewed, approved, or endorsed by Waze, Inc. or its affiliates.</li>
  <li>When using this Script, you remain bound by Waze Map Editor's Terms of Service, editing guidelines, and local community rules. Any impact on your Waze account status or editing privileges (including but not limited to rank adjustments or suspension) arising from using this Script is solely your responsibility, and project maintainers assume no liability.</li>
</ol>

<h3>4. Acceptable Use and Prohibited Conduct</h3>
<p>When using this Script, you must not:</p>
<ol>
  <li>Perform bulk, automated, or batch downloading of NLSC tiles for local storage, redistribution, or commercial exploitation.</li>
  <li>Modify this Script to bypass rate, volume, or bandwidth limits imposed by NLSC.</li>
  <li>Remove, alter, or obscure copyright notices, attribution labels, or watermarks on the tiles.</li>
  <li>Use tiles obtained through this Script for paid services, member-gated mapping products, or any other purpose violating Article 4 of NLSC's Terms of Use.</li>
  <li>Use tiles or derivative content in violation of the laws of the Republic of China (Taiwan), Waze Terms of Service, or public order and good morals.</li>
</ol>

<h3>5. Disclaimers</h3>
<ol>
  <li>This Script is provided <strong>"AS IS"</strong>. The maintainers make <strong>no warranties</strong>, express or implied, regarding availability, timeliness, security, accuracy, or reliability.</li>
  <li>NLSC assumes no liability for service availability, timeliness, security, reliability, or data accuracy; likewise, project maintainers assume no liability for any loss caused by NLSC service outages, tile inaccuracies, interruptions, or changes.</li>
  <li>All risks and any direct, indirect, incidental, special, or consequential damages resulting from using, being unable to use, or misusing this Script (including but not limited to Waze editing errors, loss of account privileges, or data loss) are borne solely by you.</li>
  <li>Maintainers bear no liability for any loss arising from oral or written advice or information obtained through this Script, its maintainers, or related discussion channels.</li>
</ol>

<h3>6. Service Modification and Termination</h3>
<ol>
  <li>Project maintainers may modify, suspend, terminate, or remove all or part of this Script's functionality at any time without prior notice.</li>
  <li>If NLSC discontinues, modifies, or introduces fees or additional conditions for its WMTS service, this Script may disable the affected layers or overall functionality accordingly without objection.</li>
  <li>This Script is updated over time; upgrading to the latest version may be required for continued operation, with update announcements published on the project <a href="https://github.com/waze-community-taiwan/wme-nlsc-overlay" target="_blank" rel="noopener">GitHub repository</a>.</li>
</ol>

<h3>7. Intellectual Property</h3>
<ol>
  <li>The source code of this Script is released under the MIT License, copyright © Waze Community Taiwan.</li>
  <li>Copyrights, trademarks, and all related rights in NLSC map tiles (including but not limited to EMAP, TOWN, CITY, and LANDSECT series) belong entirely to NLSC or their respective rightsholders. This Script claims no rights over tile data, grants no license to it, and confers no copyright upon users.</li>
</ol>

<h3>8. Amendments</h3>
<p>Project maintainers reserve the right to amend these Terms of Service at any time. Amended terms take effect upon publication in the project GitHub repository. Continued use of the Script after amendments constitutes acceptance of the updated terms.</p>

<h3>9. Governing Law and Jurisdiction</h3>
<p>The interpretation and application of these Terms of Service shall be governed by the laws of the Republic of China (Taiwan). Any dispute arising out of or in connection with these Terms shall be submitted to the Taiwan Taipei District Court as the court of first instance.</p>

<h3>10. Right of Interpretation</h3>
<p>In the event of any ambiguity or matter not addressed herein, project maintainers reserve the final right of interpretation; matters concerning the use of NLSC map data remain governed by NLSC's official interpretation.</p>

<p class="nlsc-terms-meta">Contact: <a href="https://github.com/lati0s/wme-nlsc-overlay/issues" target="_blank" rel="noopener">GitHub Issues</a> · Last Updated: May 25, 2026</p>
`;
    function openTermsDialog(locale = "zh-TW") {
        injectStyles$2();
        if (document.querySelector(".nlsc-modal-backdrop"))
            return;
        const msg = getMessages(locale);
        const backdrop = document.createElement("div");
        backdrop.className = "nlsc-modal-backdrop";
        const modal = document.createElement("div");
        modal.className = "nlsc-modal";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-labelledby", "nlsc-terms-title");
        const header = document.createElement("div");
        header.className = "nlsc-modal-header";
        const title = document.createElement("h2");
        title.id = "nlsc-terms-title";
        title.className = "nlsc-modal-title";
        title.textContent = msg.termsLink;
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "nlsc-modal-close";
        closeBtn.title = msg.termsClose;
        closeBtn.setAttribute("aria-label", msg.termsClose);
        closeBtn.textContent = "✕";
        header.appendChild(title);
        header.appendChild(closeBtn);
        const body = document.createElement("div");
        body.className = "nlsc-modal-body";
        body.innerHTML = locale === "en" ? TERMS_HTML_EN : TERMS_HTML_ZH_TW;
        modal.appendChild(header);
        modal.appendChild(body);
        backdrop.appendChild(modal);
        const close = () => {
            backdrop.remove();
            document.removeEventListener("keydown", onKey);
        };
        const onKey = (e) => {
            if (e.key === "Escape")
                close();
        };
        closeBtn.addEventListener("click", close);
        backdrop.addEventListener("click", (e) => {
            if (e.target === backdrop)
                close();
        });
        modal.addEventListener("click", (e) => e.stopPropagation());
        document.addEventListener("keydown", onKey);
        document.body.appendChild(backdrop);
        closeBtn.focus();
    }
    function renderTermsLink(container, localeSource) {
        injectStyles$2();
        const footer = document.createElement("div");
        footer.className = "nlsc-terms-footer";
        const link = document.createElement("button");
        link.type = "button";
        link.className = "nlsc-terms-link";
        const syncLabel = (locale) => {
            link.textContent = getMessages(locale).termsLink;
        };
        syncLabel(localeSource ? localeSource.getLocale() : "zh-TW");
        if (localeSource) {
            localeSource.onLanguageChange((locale) => syncLabel(locale));
        }
        link.addEventListener("click", () => {
            openTermsDialog(localeSource ? localeSource.getLocale() : "zh-TW");
        });
        footer.appendChild(link);
        container.appendChild(footer);
        return link;
    }

    const STYLE_ID$1 = "nlsc-styles";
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
${darkRule(".nlsc-toggle-slider", "background-color: rgba(255,255,255,0.2);")}
${darkRule(".nlsc-layer-list", "background: rgba(27,31,29,0.92); border-color: rgba(255,255,255,0.12);")}
${darkRule(".nlsc-card + .nlsc-card", "border-top-color: rgba(255,255,255,0.10);")}
${darkRule(".nlsc-card.is-visible", "border-left-color: #2d8a5b; background: rgba(45,138,91,0.09);")}
${darkRule(".nlsc-card.is-visible.is-above", "border-left-color: #d97706; background: rgba(217,119,6,0.11);")}
${darkRule(".nlsc-above-btn", "border-color: rgba(255,255,255,0.2);")}
${darkRule(".nlsc-above-btn:hover", "background: rgba(255,255,255,0.08);")}
${darkRule(".nlsc-remove:hover", "background: rgba(226,132,132,0.14); color: #e28484;")}
${darkRule(".nlsc-swatch", "border-color: rgba(255,255,255,0.28);")}
${darkRule(".nlsc-slider", "background: rgba(255,255,255,0.2);")}
${darkRule(".nlsc-slider::-webkit-slider-thumb", "background: #52b788; border-color: #1b1f1d;")}
${darkRule(".nlsc-slider::-moz-range-thumb", "background: #52b788; border-color: #1b1f1d;")}
${darkRule(".nlsc-popover", "background: #1b1f1d; border-color: rgba(255,255,255,0.14);")}
${darkRule(".nlsc-chip.selected", "box-shadow: 0 0 0 2px #1b1f1d, 0 0 0 4px #52b788;")}
${darkRule(".nlsc-eyecare-settings, .nlsc-floatbox-settings, .nlsc-font-settings, .nlsc-lang-settings", "border-top-color: rgba(255,255,255,0.12);")}
${darkRule(".nlsc-eyecare-group, .nlsc-lang-group", "background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.10);")}
${darkRule(".nlsc-eyecare-btn:hover, .nlsc-lang-btn:hover", "background: rgba(255,255,255,0.08);")}
`;
    function injectStyles$1() {
        if (typeof document === "undefined")
            return;
        if (document.getElementById(STYLE_ID$1))
            return;
        const style = document.createElement("style");
        style.id = STYLE_ID$1;
        style.textContent = NLSC_STYLES;
        document.head.appendChild(style);
        // One global listener closes any open color popover on outside click.
        document.addEventListener("click", () => {
            for (const el of document.querySelectorAll(".nlsc-popover.open")) {
                el.classList.remove("open");
            }
        });
    }
    function applyFontSizeVar(size) {
        if (typeof document === "undefined" || !document.documentElement)
            return;
        document.documentElement.style.setProperty("--nlsc-font-base", `${size}px`);
    }
    function renderSidebar(tabLabel, tabPane, defaults, controller, state, callbacks) {
        injectStyles$1();
        applyFontSizeVar(controller.getFontSize());
        controller.onFontSizeChange(applyFontSizeVar);
        tabLabel.textContent = callbacks.devMode ? "NLSC Overlay [DEV]" : "NLSC Overlay";
        tabPane.classList.add("nlsc-panel");
        const heading = document.createElement("h4");
        heading.textContent = callbacks.version
            ? `NLSC Overlay v${callbacks.version}`
            : "NLSC Overlay";
        let devBadge = null;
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
        const optionByCode = new Map();
        const layerByCode = new Map();
        for (const l of defaults)
            layerByCode.set(l.code, l);
        for (const l of callbacks.catalog)
            if (!layerByCode.has(l.code))
                layerByCode.set(l.code, l);
        const addOption = (layer) => {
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
            if (!registeredCodes.has(layer.code))
                addOption(layer);
        }
        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "nlsc-btn-primary";
        const syncTopBarLocale = (locale) => {
            const msg = getMessages(locale);
            if (devBadge)
                devBadge.title = msg.devModeTitle;
            placeholderOpt.textContent = msg.selectPlaceholder;
            addBtn.textContent = msg.addBtn;
            for (const [code, opt] of Array.from(optionByCode.entries())) {
                const layer = layerByCode.get(code);
                if (layer)
                    opt.textContent = formatLayerOptionText(layer, locale);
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
        const rowByCode = new Map();
        const rowRefsByCode = new Map();
        // Drag-and-drop on the ⋮⋮ grip. We keep `draggable=false` on rows by default
        // so clicks on the slider / checkbox / color picker never accidentally
        // initiate a drag; the grip flips draggable on mousedown.
        let draggingCode = null;
        const clearDropTargets = () => {
            for (const el of layerList.querySelectorAll(".nlsc-drop-above, .nlsc-drop-below")) {
                el.classList.remove("nlsc-drop-above", "nlsc-drop-below");
            }
        };
        const wireDnD = (row, grip, code) => {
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
                if (!draggingCode || draggingCode === code)
                    return;
                e.preventDefault();
                if (e.dataTransfer)
                    e.dataTransfer.dropEffect = "move";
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
                if (!draggingCode || draggingCode === code)
                    return;
                const rect = row.getBoundingClientRect();
                const above = e.clientY < rect.top + rect.height / 2;
                const filtered = state.layerOrder.filter((c) => c !== draggingCode);
                let idx = filtered.indexOf(code);
                if (idx === -1)
                    return;
                if (!above)
                    idx += 1;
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
        const buildRow = (layer) => {
            // All rows (defaults + user-added) are removable. Removing a hardcoded
            // default also persists a `removedDefaults` flag on the index.ts side so
            // it doesn't auto-reinstate on the next reload.
            let refs;
            refs = renderLayerRow(layer, controller, state, () => {
                callbacks.removeUserLayer(layer.code);
                if (refs.row.parentNode === layerList)
                    layerList.removeChild(refs.row);
                rowByCode.delete(layer.code);
                rowRefsByCode.delete(layer.code);
                if (!optionByCode.has(layer.code))
                    addOption(layer);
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
            if (!layer)
                continue;
            layerList.appendChild(buildRow(layer));
        }
        // Re-arrange existing rows when the order changes (DnD drop, programmatic).
        // appendChild on an attached node moves it, so iterating top→bottom and
        // appending each row in turn ends up with them in the requested order.
        controller.onOrderChange((order) => {
            for (const code of order) {
                const row = rowByCode.get(code);
                if (row)
                    layerList.appendChild(row);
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
            if (!code)
                return;
            const layer = callbacks.addUserLayer(code);
            if (!layer)
                return;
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
    function renderEyeCareSection(tabPane, controller) {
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
        const syncUi = (mode, locale = controller.getLocale()) => {
            const msg = getMessages(locale);
            heading.textContent = msg.eyeCareHeading;
            group.setAttribute("aria-label", msg.eyeCareHeading);
            for (const btn of buttons) {
                const btnMode = btn.dataset.mode;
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
    function renderFloatBoxSection(tabPane, controller, boxControls) {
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
        const syncFloatBoxLocale = (locale) => {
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
    function renderFontSizeSection(tabPane, controller) {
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
        const syncSize = (size) => {
            slider.value = String(size);
            valueLabel.textContent = `${size}px`;
        };
        const syncLocale = (locale) => {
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
        const reset = () => controller.setFontSize(DEFAULT_FONT_SIZE);
        slider.addEventListener("dblclick", reset);
        valueLabel.addEventListener("dblclick", reset);
        controller.onFontSizeChange(syncSize);
        controller.onLanguageChange(syncLocale);
        sliderRow.appendChild(slider);
        sliderRow.appendChild(valueLabel);
        section.appendChild(sliderRow);
        tabPane.appendChild(section);
    }
    function renderLanguageSection(tabPane, controller) {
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
        const syncUi = (locale, pref) => {
            const msg = getMessages(locale);
            heading.textContent = msg.languageHeading;
            group.setAttribute("aria-label", msg.languageHeading);
            for (const btn of buttons) {
                const btnPref = btn.dataset.lang;
                btn.setAttribute("aria-pressed", btnPref === pref ? "true" : "false");
                if (btnPref === "auto") {
                    btn.textContent = msg.langAutoLabel;
                    btn.title = msg.langAutoTitle;
                }
                else if (btnPref === "zh-TW") {
                    btn.textContent = msg.langZhTwLabel;
                    btn.title = msg.langZhTwLabel;
                }
                else {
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
    /** High-contrast presets chosen to remain readable over Waze's dark satellite imagery. */
    const PRESET_COLORS = [
        "#ff3b30", // red
        "#ff9500", // orange
        "#ffcc00", // yellow
        "#34c759", // lime
        "#00c7ff", // cyan
        "#ff2d92", // magenta
    ];
    function normalizeHex(value) {
        const m = /^#?([0-9a-fA-F]{6})$/.exec(value.trim());
        return m ? `#${m[1].toLowerCase()}` : null;
    }
    function renderColorControl(layer, state, controller) {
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
        const presetChips = [];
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
        const updateLocaleUi = (locale) => {
            const msg = getMessages(locale);
            swatch.title = msg.colorTitle;
            originalChip.title = msg.originalColorTitle;
            customLabel.textContent = msg.customColorLabel;
        };
        updateLocaleUi(controller.getLocale());
        const allChips = [originalChip, ...presetChips];
        const updateUi = (color) => {
            const normalized = color ? color.toLowerCase() : null;
            if (normalized) {
                swatch.style.backgroundColor = normalized;
                swatch.removeAttribute("data-original");
            }
            else {
                swatch.style.backgroundColor = "transparent";
                swatch.setAttribute("data-original", "true");
            }
            for (const chip of allChips) {
                const chipColor = chip.dataset.color || null;
                chip.classList.toggle("selected", (chipColor || null) === normalized);
            }
            if (normalized)
                colorInput.value = normalized;
        };
        updateUi(initial);
        const setAndClose = (color) => {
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
            if (normalized)
                controller.setColor(layer.code, normalized);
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
            if (willOpen)
                popover.classList.add("open");
        });
        return { swatch, popover, updateUi, updateLocaleUi };
    }
    function renderLayerRow(layer, controller, state, onRemove) {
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
        if (!initialVisible)
            aboveBtn.style.display = "none";
        // Inline SVG so the glyph picks up the button's `currentColor` (muted when
        // off, white-on-orange when on). Two squares: dim back, filled front =
        // canonical "bring to front" iconography.
        aboveBtn.innerHTML =
            '<svg viewBox="0 0 16 16" aria-hidden="true">' +
                '<rect x="1.5" y="5.5" width="8.5" height="8.5" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.9" opacity="0.78"/>' +
                '<rect x="6" y="1.5" width="8.5" height="8.5" rx="1.6" fill="currentColor"/>' +
                "</svg>";
        metaRow.appendChild(aboveBtn);
        let removeBtn = null;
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
        const updateLocaleUi = (locale) => {
            const msg = getMessages(locale);
            grip.title = msg.dragToReorder;
            titleLine.textContent = formatLayerTitle(layer, locale);
            titleLine.title = formatLayerTooltip(layer, locale);
            toggleLabel.title = msg.showHide;
            aboveBtn.title = msg.pinAboveTitle;
            if (removeBtn)
                removeBtn.title = msg.removeLayerTitle;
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
    function wireRowListeners(layer, controller, refs) {
        controller.onVisibleChange((code, visible) => {
            if (code !== layer.code)
                return;
            if (refs.checkbox.checked !== visible)
                refs.checkbox.checked = visible;
            refs.row.classList.toggle("is-visible", visible);
            // "Above WME objects" is meaningless on a hidden layer — hide the button
            // so the row stays uncluttered. Persisted aboveCode survives so re-enabling
            // visibility restores the pinned state without an extra click.
            refs.aboveBtn.style.display = visible ? "" : "none";
        });
        controller.onOpacityChange((code, opacity) => {
            if (code !== layer.code)
                return;
            const pct = Math.round(opacity * 100);
            if (Number(refs.slider.value) !== pct) {
                refs.slider.value = String(pct);
                refs.valueLabel.textContent = `${pct}%`;
            }
        });
        controller.onColorChange((code, color) => {
            if (code !== layer.code)
                return;
            refs.updateColorUi(color);
        });
        controller.onAboveChange((code, above) => {
            if (code !== layer.code)
                return;
            refs.row.classList.toggle("is-above", above);
            const want = above ? "true" : "false";
            if (refs.aboveBtn.getAttribute("aria-pressed") !== want) {
                refs.aboveBtn.setAttribute("aria-pressed", want);
            }
        });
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
    const ATTACH_RETRY_DEADLINE_MS = 30000;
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
    const ABOVE_GLYPH_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true">' +
        '<rect x="1.5" y="5.5" width="8.5" height="8.5" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.9" opacity="0.78"/>' +
        '<rect x="6" y="1.5" width="8.5" height="8.5" rx="1.6" fill="currentColor"/>' +
        "</svg>";
    /** Inline "close" glyph (an ×) for the header's Close_Control. */
    const CLOSE_GLYPH_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true">' +
        '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
        "</svg>";
    /** Inline diagonal grip lines for the bottom-right resize handle. */
    const RESIZE_GLYPH_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true">' +
        '<path d="M3 11L11 3M7 11L11 7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
        "</svg>";
    function injectStyles() {
        if (typeof document === "undefined")
            return;
        if (document.getElementById(STYLE_ID))
            return;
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
    function clampOpacity(v) {
        if (!Number.isFinite(v))
            return DEFAULT_OPACITY;
        return Math.min(1.0, Math.max(0.1, v));
    }
    function createFloatingBox(deps) {
        const { state } = deps;
        const { controller, getLayer } = deps;
        injectStyles();
        // Built once on first mount and reused thereafter: unmount() detaches it
        // from the DOM but keeps the reference, so re-enabling re-attaches the same
        // element with its persisted opacity/position.
        let element = null;
        let rowsEl = null;
        let devBadgeEl = null;
        let closeBtnEl = null;
        let eyeCareBarEl = null;
        let resizeHandleEl = null;
        let eyeCareBtns = [];
        // Deferred-attach interval handle, active only while document.body is absent.
        let attachTimer = null;
        // Enabled-state subscribers (e.g. the sidebar toggle), notified on every
        // transition so the views stay in sync when the box closes via its × button.
        const enabledListeners = new Set();
        // Per-row element refs for O(1) in-place updates on visibility/above
        // changes, preserving CSS toggle transitions and preventing dropped clicks.
        const rowRefsByCode = new Map();
        // Drag state. `dragging` gates pointermove/up so a stray move (or a move
        // after the pointer was released) is ignored. The offset is the distance from
        // the pointer to the box's top-left captured at pointerdown, kept constant
        // across the drag so the corner tracks the pointer 1:1 (Req 3.1).
        let dragging = false;
        let dragOffsetX = 0;
        let dragOffsetY = 0;
        let dragPointerId = null;
        // Resize state for bottom-right pointer drag handle.
        let resizing = false;
        let resizeStartX = 0;
        let resizeStartY = 0;
        let resizeStartW = 0;
        let resizeStartH = 0;
        let resizePointerId = null;
        function resolveRoot() {
            if (deps.root)
                return deps.root;
            if (typeof document !== "undefined" && document.body)
                return document.body;
            return null;
        }
        function buildElement() {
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
            }
            else {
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
        function ensureElement() {
            if (!element)
                element = buildElement();
            return element;
        }
        /** Set `element.style.opacity` from the (clamped) stored opacity. */
        function applyOpacity() {
            if (!element)
                return;
            element.style.opacity = String(clampOpacity(state.floatBox.opacity));
        }
        /** Apply persisted width/height (or compact defaults when null). */
        function applySize() {
            if (!element)
                return;
            const vw = typeof window !== "undefined" ? window.innerWidth : 0;
            const vh = typeof window !== "undefined" ? window.innerHeight : 0;
            const rawW = typeof state.floatBox.width === "number" &&
                Number.isFinite(state.floatBox.width) &&
                state.floatBox.width > 0
                ? state.floatBox.width
                : DEFAULT_WIDTH;
            const maxW = vw > 0 ? Math.max(MIN_WIDTH, vw) : Infinity;
            const width = Math.max(MIN_WIDTH, Math.min(maxW, Math.round(rawW)));
            element.style.width = `${width}px`;
            if (typeof state.floatBox.height === "number" &&
                Number.isFinite(state.floatBox.height) &&
                state.floatBox.height > 0) {
                const maxH = vh > 0 ? Math.max(MIN_HEIGHT, vh) : Infinity;
                const height = Math.max(MIN_HEIGHT, Math.min(maxH, Math.round(state.floatBox.height)));
                element.style.height = `${height}px`;
                element.classList.add("is-resized");
            }
            else {
                element.style.height = "";
                element.classList.remove("is-resized");
            }
        }
        /**
         * Apply the resolved top-left position to the element's inline style. Resolved
         * means: persisted x/y (or the default when null) clamped into the viewport so
         * the whole box — and therefore the drag handle — stays reachable (Req 7.5).
         */
        function applyPosition() {
            if (!element)
                return;
            const { x, y } = resolvePosition();
            element.style.left = `${x}px`;
            element.style.top = `${y}px`;
        }
        /** Default top-left position, clear of WME's left sidebar. */
        function defaultPosition() {
            return { x: DEFAULT_X, y: DEFAULT_Y };
        }
        /**
         * The box's rendered size. jsdom (and an unattached element) reports 0 for
         * layout, so a measured 0 means "size unknown" — we treat it as 0 and let the
         * clamp lower-bound (0) keep the position valid rather than producing a
         * negative upper bound.
         */
        function boxSize() {
            if (!element)
                return { width: 0, height: 0 };
            const rect = element.getBoundingClientRect();
            const width = rect.width || element.offsetWidth || 0;
            const height = rect.height || element.offsetHeight || 0;
            return { width, height };
        }
        /** Clamp `v` into `[0, max]`, guarding `max < 0` (box larger than viewport). */
        function clampAxis(v, max) {
            return Math.max(0, Math.min(Math.max(0, max), v));
        }
        /**
         * Resolve the position to apply on mount / after a drag: persisted x/y, or the
         * default when either is null, clamped into
         * `[0, innerWidth − boxWidth] × [0, innerHeight − boxHeight]` (Req 7.5).
         */
        function resolvePosition() {
            let { x, y } = state.floatBox;
            if (x == null || y == null)
                ({ x, y } = defaultPosition());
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
        function wireDrag(handle) {
            handle.addEventListener("pointerdown", (e) => {
                if (!element)
                    return;
                // A pointerdown on an interactive header control (e.g. the close button)
                // must not start a drag, so its click fires cleanly (Req 3.5).
                if (e.target?.closest("button"))
                    return;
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
            handle.addEventListener("pointermove", (e) => {
                if (!dragging || !element)
                    return;
                const { width, height } = boxSize();
                const vw = typeof window !== "undefined" ? window.innerWidth : 0;
                const vh = typeof window !== "undefined" ? window.innerHeight : 0;
                const left = clampAxis(e.clientX - dragOffsetX, vw - width);
                const top = clampAxis(e.clientY - dragOffsetY, vh - height);
                element.style.left = `${left}px`;
                element.style.top = `${top}px`;
            });
            const endDrag = (e) => {
                if (!dragging)
                    return;
                dragging = false;
                if (dragPointerId !== null &&
                    typeof handle.releasePointerCapture === "function") {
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
        function wireResize(handle) {
            handle.addEventListener("pointerdown", (e) => {
                if (!element)
                    return;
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
            handle.addEventListener("pointermove", (e) => {
                if (!resizing || !element)
                    return;
                const rect = element.getBoundingClientRect();
                const vw = typeof window !== "undefined" ? window.innerWidth : 0;
                const vh = typeof window !== "undefined" ? window.innerHeight : 0;
                const maxW = vw > 0 ? Math.max(MIN_WIDTH, vw - Math.max(0, rect.left)) : Infinity;
                const maxH = vh > 0 ? Math.max(MIN_HEIGHT, vh - Math.max(0, rect.top)) : Infinity;
                const nextW = Math.round(Math.max(MIN_WIDTH, Math.min(maxW, resizeStartW + (e.clientX - resizeStartX))));
                const nextH = Math.round(Math.max(MIN_HEIGHT, Math.min(maxH, resizeStartH + (e.clientY - resizeStartY))));
                element.style.width = `${nextW}px`;
                element.style.height = `${nextH}px`;
                element.classList.add("is-resized");
                e.stopPropagation();
            });
            const endResize = (e) => {
                if (!resizing)
                    return;
                resizing = false;
                if (resizePointerId !== null &&
                    typeof handle.releasePointerCapture === "function") {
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
        function renderRows() {
            if (!rowsEl)
                return;
            rowsEl.textContent = "";
            rowRefsByCode.clear();
            // List = all registered layers in getOrder() order. Catalog misses (no
            // display metadata to render a name) are skipped.
            const codes = controller.getOrder();
            let rendered = 0;
            for (const code of codes) {
                const layer = getLayer(code);
                if (!layer)
                    continue;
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
        function buildRow(code, layer) {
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
                if (!state.visible[code])
                    return;
                controller.setAbove(code, state.aboveCode !== code);
            });
            row.appendChild(topBtn);
            rowRefsByCode.set(code, { row, checkbox, topBtn });
            return row;
        }
        function updateRowVisible(code, visible) {
            const refs = rowRefsByCode.get(code);
            if (!refs)
                return;
            refs.checkbox.checked = visible;
            refs.row.classList.toggle("is-hidden", !visible);
            refs.topBtn.disabled = !visible;
        }
        function updateRowAbove(code, above) {
            const refs = rowRefsByCode.get(code);
            if (!refs)
                return;
            refs.topBtn.classList.toggle("is-active", above);
            refs.topBtn.setAttribute("aria-pressed", above ? "true" : "false");
        }
        function updateStaticLocaleUi(locale) {
            const msg = getMessages(locale);
            if (devBadgeEl)
                devBadgeEl.title = msg.devModeTitle;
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
                const mode = btn.dataset.mode;
                const text = getEyeCareText(mode, locale);
                btn.textContent = text.label;
                btn.title = `${text.label} — ${text.description}`;
            }
        }
        function updateEyeCareUi(mode) {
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
        function applyFontSizeVar(size) {
            if (typeof document === "undefined" || !document.documentElement)
                return;
            document.documentElement.style.setProperty("--nlsc-font-base", `${size}px`);
        }
        function mount() {
            ensureElement();
            const target = resolveRoot();
            if (!target)
                return false;
            if (element.parentNode !== target)
                target.appendChild(element);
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
        function unmount() {
            if (element && element.parentNode) {
                element.parentNode.removeChild(element);
            }
        }
        function stopRetry() {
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
        function scheduleRetry() {
            if (attachTimer !== null)
                return;
            if (typeof setInterval === "undefined")
                return;
            const deadline = Date.now() + ATTACH_RETRY_DEADLINE_MS;
            attachTimer = setInterval(() => {
                if (mount() || Date.now() >= deadline)
                    stopRetry();
            }, ATTACH_RETRY_INTERVAL_MS);
        }
        function setEnabled(enabled) {
            const changed = state.floatBox.enabled !== enabled;
            state.floatBox.enabled = enabled;
            saveState(state);
            if (enabled) {
                if (!mount())
                    scheduleRetry();
            }
            else {
                stopRetry();
                unmount();
            }
            if (changed) {
                for (const listener of enabledListeners)
                    listener(enabled);
            }
        }
        function setOpacity(opacity) {
            state.floatBox.opacity = clampOpacity(opacity);
            saveState(state);
            applyOpacity();
        }
        function isEnabled() {
            return state.floatBox.enabled;
        }
        function getOpacity() {
            return state.floatBox.opacity;
        }
        function onEnabledChange(listener) {
            enabledListeners.add(listener);
            return () => enabledListeners.delete(listener);
        }
        function destroy() {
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
            if (!mount())
                scheduleRetry();
        }
        const controls = {
            setEnabled,
            setOpacity,
            isEnabled,
            getOpacity,
            onEnabledChange,
        };
        return { controls, destroy };
    }

    /**
     * Single source of truth for layer visibility/opacity/color. Both the sidebar
     * and the WME LayerSwitcher route their user actions through this controller;
     * listeners fan changes back out so each UI surface mirrors the others.
     */
    class NlscController {
        constructor(state, bindings, detectedLocale) {
            this.state = state;
            this.detectedLocale = detectedLocale;
            this.visListeners = [];
            this.opListeners = [];
            this.colorListeners = [];
            this.aboveListeners = [];
            this.orderListeners = [];
            this.eyeCareListeners = [];
            this.languageListeners = [];
            this.fontSizeListeners = [];
            this.byCode = new Map(bindings.map((b) => [b.layer.code, b]));
        }
        setVisible(code, visible) {
            const b = this.byCode.get(code);
            if (!b)
                return;
            // Idempotent guard: prevents echo loops when one UI surface broadcasts to the other.
            if ((this.state.visible[code] ?? false) === visible)
                return;
            b.setLayerVisible(visible);
            this.state.visible[code] = visible;
            saveState(this.state);
            for (const fn of this.visListeners)
                fn(code, visible);
        }
        setOpacity(code, opacity) {
            const b = this.byCode.get(code);
            if (!b)
                return;
            b.setLayerOpacity(opacity);
            this.state.opacity[code] = opacity;
            saveState(this.state);
            for (const fn of this.opListeners)
                fn(code, opacity);
        }
        setColor(code, color) {
            const b = this.byCode.get(code);
            if (!b)
                return;
            if ((this.state.color[code] ?? null) === color)
                return;
            b.setLayerColor(color);
            this.state.color[code] = color;
            saveState(this.state);
            for (const fn of this.colorListeners)
                fn(code, color);
        }
        /**
         * Radio-style: only one layer can be "above" at a time. Promoting layer X
         * automatically demotes whatever previously held the slot. Demoting X is
         * a no-op unless X currently holds the slot. Listeners fire once per
         * affected layer (the swap path fires twice: old=false, new=true) so each
         * sidebar row can update its own `aria-pressed` independently.
         */
        setAbove(code, above) {
            if (!this.byCode.has(code))
                return;
            const current = this.state.aboveCode;
            if (above) {
                if (current === code)
                    return;
                this.state.aboveCode = code;
                saveState(this.state);
                if (current !== null) {
                    for (const fn of this.aboveListeners)
                        fn(current, false);
                }
                for (const fn of this.aboveListeners)
                    fn(code, true);
            }
            else {
                if (current !== code)
                    return;
                this.state.aboveCode = null;
                saveState(this.state);
                for (const fn of this.aboveListeners)
                    fn(code, false);
            }
        }
        addBinding(binding) {
            this.byCode.set(binding.layer.code, binding);
        }
        removeBinding(code) {
            this.byCode.delete(code);
        }
        getOrder() {
            return this.state.layerOrder;
        }
        getEyeCareMode() {
            return this.state.eyeCareMode ?? "off";
        }
        setEyeCareMode(mode) {
            if (!isEyeCareMode(mode))
                return;
            if (this.getEyeCareMode() === mode)
                return;
            this.state.eyeCareMode = mode;
            for (const b of this.byCode.values()) {
                b.setLayerColor(this.state.color[b.layer.code] ?? null);
            }
            saveState(this.state);
            for (const fn of this.eyeCareListeners)
                fn(mode);
        }
        /**
         * Replace the stacking order. Unknown codes (no registered binding) are
         * dropped. No-op if the resulting array matches the current order, which
         * keeps DnD drop events from looping back through onOrderChange.
         */
        setOrder(order) {
            const cleaned = order.filter((c) => this.byCode.has(c));
            if (arraysEqual(cleaned, this.state.layerOrder))
                return;
            this.state.layerOrder = [...cleaned];
            saveState(this.state);
            for (const fn of this.orderListeners)
                fn(this.state.layerOrder);
        }
        onVisibleChange(handler) {
            this.visListeners.push(handler);
        }
        onOpacityChange(handler) {
            this.opListeners.push(handler);
        }
        onColorChange(handler) {
            this.colorListeners.push(handler);
        }
        onAboveChange(handler) {
            this.aboveListeners.push(handler);
        }
        onOrderChange(handler) {
            this.orderListeners.push(handler);
        }
        onEyeCareChange(handler) {
            this.eyeCareListeners.push(handler);
        }
        getLanguagePref() {
            return this.state.language ?? "auto";
        }
        getDetectedLocale() {
            return this.detectedLocale;
        }
        getLocale() {
            return resolveLocale(this.getLanguagePref(), this.detectedLocale);
        }
        setLanguagePref(pref) {
            if (!isLanguagePref(pref))
                return;
            if (this.getLanguagePref() === pref)
                return;
            this.state.language = pref;
            saveState(this.state);
            const resolved = this.getLocale();
            for (const fn of this.languageListeners)
                fn(resolved, pref);
        }
        setDetectedLocale(locale) {
            const prev = this.getLocale();
            this.detectedLocale = locale;
            const next = this.getLocale();
            if (next !== prev) {
                const pref = this.getLanguagePref();
                for (const fn of this.languageListeners)
                    fn(next, pref);
            }
        }
        onLanguageChange(handler) {
            this.languageListeners.push(handler);
        }
        getFontSize() {
            const raw = this.state.fontSize;
            if (typeof raw !== "number" || !Number.isFinite(raw)) {
                return DEFAULT_FONT_SIZE;
            }
            return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(raw)));
        }
        setFontSize(size) {
            if (typeof size !== "number" || !Number.isFinite(size))
                return;
            const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(size)));
            if (this.getFontSize() === clamped)
                return;
            this.state.fontSize = clamped;
            saveState(this.state);
            for (const fn of this.fontSizeListeners)
                fn(clamped);
        }
        onFontSizeChange(handler) {
            this.fontSizeListeners.push(handler);
        }
    }
    function arraysEqual(a, b) {
        if (a.length !== b.length)
            return false;
        for (let i = 0; i < a.length; i++)
            if (a[i] !== b[i])
                return false;
        return true;
    }

    /**
     * Decide whether `layer` belongs in the bottom imagery band.
     *
     * Heuristic intentionally broad — any new aerial source WME ships will most
     * likely land in `earthengine-legacy` or carry isBaseLayer, so this stays
     * useful without per-layer maintenance.
     */
    function isImageryLayer(layer, base) {
        if (layer === base)
            return true;
        const l = layer;
        if (l && l.isBaseLayer === true)
            return true;
        if (l && l.name === "satellite_imagery")
            return true;
        if (l && l.project === "earthengine-legacy")
            return true;
        return false;
    }
    /**
     * Layers that must stay visible even above a pinned ("above objects") NLSC
     * overlay:
     * - Active OpenLayers drawing handlers (`OpenLayers.Handler.Path`, `.Polygon`,
     *   `.Point`, etc.) and WME's `sketch` layer so newly drawn road geometry is
     *   never obscured mid-edit.
     * - Junction Angle Info (`junction_angles`) turn-angle overlay icons.
     */
    const JUNCTION_ANGLES_RE = /^junction[_\s-]*angles?$/i;
    function isTopOverlayLayer(layer) {
        const l = layer;
        if (!l)
            return false;
        if (typeof l.name === "string") {
            if (l.name.startsWith("OpenLayers.Handler."))
                return true;
            if (l.name === "sketch")
                return true;
            if (JUNCTION_ANGLES_RE.test(l.name))
                return true;
        }
        if (typeof l.uniqueName === "string" && JUNCTION_ANGLES_RE.test(l.uniqueName)) {
            return true;
        }
        return false;
    }
    function restackLayers(olMap, tileLayersByCode, order, aboveCodes = new Set()) {
        const base = olMap.baseLayer;
        const snapshot = [...olMap.layers];
        const nlscSet = new Set(Array.from(tileLayersByCode.values()));
        // Resolve `order` codes to actual layer instances, split into the two bands
        // by `aboveCodes`. Each band preserves its sidebar top-to-bottom ordering.
        const belowTopFirst = [];
        const aboveTopFirst = [];
        for (const code of order) {
            const layer = tileLayersByCode.get(code);
            if (!layer || !snapshot.includes(layer))
                continue;
            if (aboveCodes.has(code))
                aboveTopFirst.push(layer);
            else
                belowTopFirst.push(layer);
        }
        // Array end = visually top, so reverse before writing: the bottom-of-band
        // layer goes first (lowest index), the top-of-band layer last (highest).
        const belowLowestFirst = belowTopFirst.slice().reverse();
        const aboveLowestFirst = aboveTopFirst.slice().reverse();
        // Four-band stack (low → high):
        //   [imagery…, below NLSC…, editor objects…, above NLSC…, active drawing + junction angles…]
        const imagery = snapshot.filter((l) => !nlscSet.has(l) && isImageryLayer(l, base));
        const nonImagery = snapshot.filter((l) => !nlscSet.has(l) && !isImageryLayer(l, base));
        const editorOthers = nonImagery.filter((l) => !isTopOverlayLayer(l));
        const topOverlays = nonImagery.filter((l) => isTopOverlayLayer(l));
        const target = [
            ...imagery,
            ...belowLowestFirst,
            ...editorOthers,
            ...aboveLowestFirst,
            ...topOverlays,
        ];
        // Skip no-op writes — each setLayerIndex re-applies CSS z-indexes across
        // every layer in olMap.layers, so suppressing redundant calls matters.
        for (let i = 0; i < target.length; i++) {
            if (olMap.getLayerIndex(target[i]) !== i) {
                olMap.setLayerIndex(target[i], i);
            }
        }
    }

    /** WME hostnames permitted by the userscript's `@match` rules in metablock.json. */
    const ALLOWED_WME_HOSTS = new Set([
        "www.waze.com",
        "beta.waze.com",
    ]);
    /** Returns true if `hostname` is a supported WME host. */
    function isAllowedWmeHost(hostname) {
        return ALLOWED_WME_HOSTS.has(hostname);
    }

    const DEV_WORD_RE = /\bdev\b/i;
    const REQUIRE_FILE_RE = /@require\s+file:\/\//i;
    function hasFileRequire(list) {
        return Array.isArray(list) && list.some((entry) => entry.startsWith("file://"));
    }
    /**
     * Determine whether the userscript is running in local development / test mode.
     */
    function detectDevMode(input) {
        if (input.buildDev === true)
            return true;
        const { gmInfo } = input;
        if (gmInfo) {
            const name = gmInfo.script?.name;
            if (typeof name === "string" && DEV_WORD_RE.test(name))
                return true;
            const version = gmInfo.script?.version;
            if (typeof version === "string" && DEV_WORD_RE.test(version))
                return true;
            if (typeof gmInfo.scriptMetaStr === "string" &&
                REQUIRE_FILE_RE.test(gmInfo.scriptMetaStr)) {
                return true;
            }
            if (hasFileRequire(gmInfo.script?.requires) ||
                hasFileRequire(gmInfo.script?.options?.override?.use_requires)) {
                return true;
            }
        }
        if (typeof input.pageWindow?.__harnessGmFetch__ === "function")
            return true;
        return false;
    }

    /**
     * OGC WMTS `GoogleMapsCompatible` (urn:ogc:def:crs:EPSG::3857) ground
     * resolution at z=0 in meters/pixel (256px tiles):
     *   ScaleDenominator(0) * 0.00028 = 559082264.0287178 * 0.00028 ≈ 156543.0339280410
     */
    const WEB_MERCATOR_RES_Z0 = 156543.0339280410;
    /** Deepest zoom level supported by the Waze Map Editor (WME) map view. */
    const WME_MAX_ZOOM = 22;
    /**
     * Build the geometric progression `res(z) = WEB_MERCATOR_RES_Z0 / 2^z` for
     * `z = 0..maxZoom` inclusive. Must always start at `z = 0` because OpenLayers
     * 2.x keys `serverResolutions[i]` directly to URL `${z}` index `i`.
     */
    function buildResolutions(maxZoom) {
        const out = [];
        for (let z = 0; z <= maxZoom; z++) {
            out.push(WEB_MERCATOR_RES_Z0 / Math.pow(2, z));
        }
        return out;
    }
    /**
     * Build the OpenLayers 2.x XYZ resolution config so NLSC tiles remain active
     * and client-upscale cleanly up to WME's zoom 22 without requesting 404 tiles
     * past `serverMaxZoom`.
     */
    function buildLayerResolutionConfig(serverMaxZoom, editorMaxZoom = WME_MAX_ZOOM) {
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

    /// <reference types="wme-sdk-typings" />
    /**
     * WME NLSC Overlay — Entry point
     *
     * Phases 1–4: gate to top frame, await SDK, register NLSC tile layers on the WME
     * OpenLayers map, render sidebar UI with visibility + opacity controls persisted to
     * localStorage, and integrate with the WME LayerSwitcher panel (bidirectional sync).
     */
    const SCRIPT_ID = "wme-nlsc-overlay";
    const SCRIPT_NAME = "WME NLSC Overlay";
    const SCRIPT_VERSION = typeof __SCRIPT_VERSION__ === "string" ? __SCRIPT_VERSION__ : "";
    (async () => {
        // WME SDK is never in nested frames; bail to avoid noise.
        if (window.top !== window.self)
            return;
        if (!isAllowedWmeHost(window.location.hostname))
            return;
        const uw = window.unsafeWindow ?? window;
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
        const activeLayerColors = new Map();
        const refreshFilterStyles = () => {
            syncEyeCareStyles(state.eyeCareMode ?? "off", activeLayerColors);
        };
        const applyFilter = (tileLayer, code, color) => {
            const div = tileLayer?.div;
            if (div && div.style.filter) {
                div.style.filter = "";
            }
            activeLayerColors.set(code, color);
            refreshFilterStyles();
        };
        // OL tile layers indexed by NLSC code so the restacker can look them up
        // without scanning olMap.layers. Defaults + user-added entries both register
        // here via createTileLayer.
        const tileLayersByCode = new Map();
        const activatedLayers = new Set();
        const pendingVisTimers = new Map();
        let syncingCheckbox = false;
        // Re-stack every NLSC overlay around the editor band (algorithm lives in
        // ./restack so it can be unit-tested). Called at startup, on order changes,
        // and on olMap addlayer/removelayer events further below. At most one layer
        // is promoted above editor objects (roads, places, hazards) at a time —
        // state.aboveCode holds that slot, enforced by the controller's radio
        // semantics.
        const aboveSet = () => state.aboveCode ? new Set([state.aboveCode]) : new Set();
        const restackAll = () => {
            restackLayers(olMap, tileLayersByCode, state.layerOrder, aboveSet());
        };
        // NLSC WMTS axis order is /{z}/{y}/{x} — not slippy /{z}/{x}/{y}. OL 2.x
        // XYZ expands `${z}` / `${x}` / `${y}` placeholders verbatim, so swapping
        // x and y in the template handles the axis order naturally.
        const createTileLayer = (layer, visible, opacity, color) => {
            const urlTemplate = `https://wmts.nlsc.gov.tw/wmts/${layer.code}/default/GoogleMapsCompatible/\${z}/\${y}/\${x}`;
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
            if (visible)
                activatedLayers.add(layer.code);
            applyFilter(tileLayer, layer.code, color);
            return tileLayer;
        };
        // Track which checkbox names we successfully registered with the SDK, so
        // remove/setChecked calls don't blow up on names the SDK never accepted.
        const registeredCheckboxes = new Set();
        const safeAddCheckbox = (name, isChecked) => {
            try {
                sdk.LayerSwitcher.addLayerCheckbox({ name, isChecked });
                registeredCheckboxes.add(name);
            }
            catch (err) {
                // Most common cause: InvalidStateError on a duplicate name. The sidebar
                // row is the primary UI surface, so we keep going rather than aborting.
                console.warn(`[${SCRIPT_ID}] addLayerCheckbox(${name}) failed`, err);
            }
        };
        // Instant visual toggle before paint, followed by coalesced async commit
        // of OpenLayers tile loading and WME LayerSwitcher sync so rapid clicks in
        // the floating box / sidebar never block on synchronous map/UI redraws.
        const scheduleLayerVisibilityCommit = (layer, tileLayer, visible) => {
            const div = tileLayer.div;
            if (div) {
                if (!visible) {
                    div.style.display = "none";
                }
                else if (activatedLayers.has(layer.code)) {
                    div.style.display = "";
                }
            }
            if (pendingVisTimers.has(layer.code))
                return;
            const timer = setTimeout(() => {
                pendingVisTimers.delete(layer.code);
                if (tileLayersByCode.get(layer.code) !== tileLayer)
                    return;
                const want = Boolean(state.visible[layer.code]);
                if (want)
                    activatedLayers.add(layer.code);
                tileLayer.setVisibility(want);
                if (registeredCheckboxes.has(layer.name)) {
                    syncingCheckbox = true;
                    try {
                        if (sdk.LayerSwitcher.isLayerCheckboxChecked?.({ name: layer.name }) !== want) {
                            sdk.LayerSwitcher.setLayerCheckboxChecked({ name: layer.name, isChecked: want });
                        }
                    }
                    catch {
                        // checkbox may have been removed; ignore.
                    }
                    finally {
                        syncingCheckbox = false;
                    }
                }
            }, 0);
            pendingVisTimers.set(layer.code, timer);
        };
        const bindingFor = (layer, tileLayer) => ({
            layer,
            setLayerVisible: (v) => scheduleLayerVisibilityCommit(layer, tileLayer, v),
            setLayerOpacity: (o) => tileLayer.setOpacity(o),
            setLayerColor: (c) => applyFilter(tileLayer, layer.code, c),
        });
        // Defaults the user has explicitly removed stay un-registered until they
        // re-add them via the catalog picker. Without this guard, every reload would
        // resurrect deleted rows.
        const removedDefaultCodes = new Set(state.removedDefaults);
        const defaultEntries = NLSC_LAYERS.filter((layer) => !removedDefaultCodes.has(layer.code)).map((layer) => {
            const initialVisible = state.visible[layer.code] ?? false;
            const initialOpacity = state.opacity[layer.code] ?? layer.defaultOpacity;
            const initialColor = state.color[layer.code] ?? null;
            const tileLayer = createTileLayer(layer, initialVisible, initialOpacity, initialColor);
            return { layer, tileLayer };
        });
        uw.__nlscLayers = defaultEntries;
        console.log(`[${SCRIPT_ID}] registered ${defaultEntries.length} default NLSC tile layers`);
        const detectedLocale = detectWmeLocale(sdk, uw);
        const controller = new NlscController(state, defaultEntries.map(({ layer, tileLayer }) => bindingFor(layer, tileLayer)), detectedLocale);
        if (typeof document !== "undefined" && document.documentElement) {
            document.documentElement.style.setProperty("--nlsc-font-base", `${controller.getFontSize()}px`);
        }
        try {
            sdk.Events.on({
                eventName: "wme-user-settings-changed",
                eventHandler: () => controller.setDetectedLocale(detectWmeLocale(sdk, uw)),
            });
        }
        catch {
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
        let catalog = [];
        try {
            catalog = await fetchCatalog();
            console.log(`[${SCRIPT_ID}] fetched ${catalog.length} layers from NLSC capabilities`);
        }
        catch (err) {
            console.warn(`[${SCRIPT_ID}] NLSC catalog fetch failed`, err);
        }
        // Prefer the hardcoded NLSC_LAYERS metadata (tuned defaultOpacity / display
        // name) when a code appears in both. Also ensures the seed defaults are
        // present in the picker even if the catalog fetch failed.
        const catalogByCode = new Map(catalog.map((l) => [l.code, l]));
        for (const l of NLSC_LAYERS)
            catalogByCode.set(l.code, l);
        catalog = [...catalogByCode.values()];
        // Display-name resolver for the floating box, over the final merged catalog
        // (NLSC_LAYERS ∪ catalog). Built after the merge so the box resolves names
        // for both seed defaults and catalog layers. User layers added at runtime via
        // addUserLayer are catalog layers and so are already present in this map.
        const layerByCode = new Map();
        const layerByName = new Map();
        for (const l of NLSC_LAYERS) {
            layerByCode.set(l.code, l);
            layerByName.set(l.name, l);
        }
        for (const l of catalog) {
            if (!layerByCode.has(l.code))
                layerByCode.set(l.code, l);
            if (!layerByName.has(l.name))
                layerByName.set(l.name, l);
        }
        const registerCatalogLayer = (layer, visible, opacity, color) => {
            const tileLayer = createTileLayer(layer, visible, opacity, color);
            controller.addBinding(bindingFor(layer, tileLayer));
            safeAddCheckbox(layer.name, visible);
        };
        for (const code of state.userLayers) {
            if (tileLayersByCode.has(code))
                continue; // already registered as a seed default
            const layer = catalog.find((l) => l.code === code);
            if (!layer)
                continue;
            const visible = state.visible[code] ?? false;
            const opacity = state.opacity[code] ?? layer.defaultOpacity;
            const color = state.color[code] ?? null;
            registerCatalogLayer(layer, visible, opacity, color);
        }
        sdk.Events.on({
            eventName: "wme-layer-checkbox-toggled",
            eventHandler: ({ checked, name }) => {
                if (syncingCheckbox)
                    return;
                const layer = layerByName.get(name);
                if (!layer)
                    return;
                controller.setVisible(layer.code, checked);
            },
        });
        // Re-entry guard: every `setLayerIndex` call we make inside restackAll
        // fires a `changelayer` event, which we also subscribe to below. Without
        // this flag we'd loop forever as soon as the first restack runs.
        let restacking = false;
        const guardedRestack = () => {
            if (restacking)
                return;
            restacking = true;
            try {
                restackAll();
            }
            finally {
                restacking = false;
            }
        };
        const seedDefaultCodes = new Set(NLSC_LAYERS.map((l) => l.code));
        const addUserLayer = (code) => {
            if (tileLayersByCode.has(code))
                return null;
            const layer = catalog.find((l) => l.code === code);
            if (!layer)
                return null;
            const visible = state.visible[code] ?? true;
            const opacity = state.opacity[code] ?? layer.defaultOpacity;
            const color = state.color[code] ?? null;
            registerCatalogLayer(layer, visible, opacity, color);
            // Re-adding a previously-removed seed default clears its removal flag so
            // the next reload reinstates it via the normal default-registration loop.
            if (seedDefaultCodes.has(code)) {
                state.removedDefaults = state.removedDefaults.filter((c) => c !== code);
            }
            else if (!state.userLayers.includes(code)) {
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
        const removeUserLayer = (code) => {
            const tileLayer = tileLayersByCode.get(code);
            if (!tileLayer)
                return;
            const pendingTimer = pendingVisTimers.get(code);
            if (pendingTimer !== undefined) {
                clearTimeout(pendingTimer);
                pendingVisTimers.delete(code);
            }
            activatedLayers.delete(code);
            olMap.removeLayer(tileLayer);
            tileLayersByCode.delete(code);
            const layer = catalog.find((l) => l.code === code) ??
                NLSC_LAYERS.find((l) => l.code === code);
            if (layer && registeredCheckboxes.has(layer.name)) {
                try {
                    sdk.LayerSwitcher.removeLayerCheckbox({ name: layer.name });
                }
                catch {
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
        const registeredCodes = new Set(tileLayersByCode.keys());
        if (state.layerOrder.length === 0) {
            state.layerOrder = [
                ...state.userLayers.filter((c) => registeredCodes.has(c)).slice().reverse(),
                ...NLSC_LAYERS.map((l) => l.code).filter((c) => registeredCodes.has(c)),
            ];
        }
        else {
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
        const scheduleRestack = (label) => {
            if (restackScheduled)
                return;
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
            }
            catch (err) {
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

})();
