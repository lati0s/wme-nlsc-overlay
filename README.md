# WME NLSC Overlay

**語言 / Language：** [繁體中文（台灣）](#繁體中文) | [English](#english)

---

## 繁體中文

這是一個為 **Waze Map Editor（WME）** 設計的 Tampermonkey 使用者腳本，可在地圖編輯器中疊加 **內政部國土測繪中心（NLSC）** 的 WMTS 圖磚作為視覺參考圖層，協助台灣 Waze 編者核對道路幾何形狀、地名與行政區界。

本工具 **並非** Waze 官方套件，僅依現狀提供個人參考使用。

### 安裝方式

> **從 Greasy Fork 安裝：** [https://greasyfork.org/zh-TW/scripts/579472-wme-nlsc-overlay](https://greasyfork.org/zh-TW/scripts/579472-wme-nlsc-overlay)

請先在瀏覽器安裝使用者腳本管理擴充功能——[Tampermonkey](https://www.tampermonkey.net/)（Chrome / Edge / Firefox）、[Violentmonkey](https://violentmonkey.github.io/) 或 [Greasemonkey](https://www.greasespot.net/)（Firefox）。安裝擴充功能後，開啟上方 Greasy Fork 連結並點擊 **「安裝此腳本」** 即可；後續版本更新會依腳本管理器的檢查排程自動推送。

### 功能特色

- **NLSC 側邊欄分頁**：在 WME 右側側邊欄提供專屬控制面板，集中管理各項圖層設定。
- **預設常用圖層**：開箱即預載 `EMAP5`（臺灣通用電子地圖）、`TOWN`（鄉鎮區界）與 `CITY`（縣市界），可依需求移除並隨時由目錄重新加回。
- **可拖曳懸浮視窗**：無須切換右側「地圖圖層」面板，即可在畫面中快速開關各圖層、切換護眼模式並調整懸浮視窗不透明度。
- **護眼模式**：內建「原色」、「暖紙」、「霧灰」、「柔暗」四種視覺模式，降低長時間編輯的白底藍光刺激，並自動保護航照／正射影像圖層不被反相變色。
- **全縮放層級延伸顯示**：依國土測繪中心各圖層原生最高層級請求圖磚，放大至 WME 22 級時自動於瀏覽器端延伸放大顯示，圖層不消失且不發出 404 請求。
- **獨立不透明度滑桿**：可針對每個圖層分別微調透明度，方便與 WME 道路或衛星影像對照。
- **拖曳排序與置頂釘選**：支援拖曳調整圖層上下順序，並可將單一圖層「置於 WME 物件上方」以覆蓋顯示在道路與地標之上。
- **圖層自訂染色**：支援為單一圖層（例如行政區界線）指定自訂顏色，快速區分多層參考線。
- **完整圖資目錄選單**：即時讀取 NLSC WMTS Capabilities 目錄，自由新增其他國土測繪圖層。
- **WME 原生圖層選單雙向同步**：所有 NLSC 圖層皆會同步出現在 WME 右側原生「地圖圖層」選單中，兩處開關狀態即時連動。
- **介面多語系支援**：支援「自動」（跟隨 WME 語系）、「繁體中文」與「English」即時切換，涵蓋側邊欄、懸浮視窗、常用圖層名稱及服務使用條款彈窗。
- **設定自動保存**：圖層開關、不透明度、排序、自訂顏色、懸浮視窗位置、護眼模式與介面語言皆自動儲存於 `localStorage`。
- **正式版／測試版與主框架防護**：同時支援正式版（`www.waze.com`）與測試版（`beta.waze.com`）WME，且僅於最上層主編輯視窗執行，不會重複載入於巢狀 iframe。

### 使用說明

安裝完成後，請開啟 **[https://www.waze.com/editor](https://www.waze.com/editor)**（或測試版 **[https://beta.waze.com/editor](https://beta.waze.com/editor)**）。腳本會在 WME 右側側邊欄新增 **NLSC Overlay** 分頁，並可開啟畫面上的懸浮視窗進行快速操作。

安裝或使用本腳本即代表您同意**[服務使用條款](TERMS.md)**，並應一併遵守內政部國土測繪中心所公告之[服務使用條款](https://maps.nlsc.gov.tw)。

### 注意事項

- 國土測繪中心 WMTS 圖磚網址採用 `{z}/{y}/{x}` 座標軸順序，而非一般常見的 Web Mercator `{z}/{x}/{y}`，本腳本已於內部自動轉換處理。
- 圖磚資料由內政部國土測繪中心（NLSC）直接提供，資料授權與使用規範請參閱國土測繪中心官方條款。
- 本專案與 Waze 無任何隸屬、合作或背書關係。

### 授權條款

[MIT](LICENSE) © Waze Community Taiwan.

---

## English

A Tampermonkey userscript that overlays Taiwan **NLSC (National Land Surveying and Mapping Center)** WMTS tiles inside the Waze Map Editor (WME) as a visual reference layer. It is intended to help Taiwan-based Waze editors cross-check road geometry, place names, and administrative boundaries against authoritative cadastral imagery.

This is **not** a Waze-official tool and is provided as-is.

### Install

> **Install from Greasy Fork:** [https://greasyfork.org/en/scripts/579472-wme-nlsc-overlay](https://greasyfork.org/en/scripts/579472-wme-nlsc-overlay)

You need a userscript manager first — [Tampermonkey](https://www.tampermonkey.net/) (Chrome / Edge / Firefox), [Violentmonkey](https://violentmonkey.github.io/), or [Greasemonkey](https://www.greasespot.net/) (Firefox). Once installed, open the Greasy Fork link and click **Install this script**; updates are delivered automatically on your userscript manager's check schedule.

### Features

- **NLSC sidebar tab** in the WME right sidebar with per-layer controls.
- **Seed layers** — `EMAP5`, `TOWN`, and `CITY` pre-configured out of the box (removable and re-addable anytime).
- **Floating quick-toggle box** — draggable overlay panel to toggle layer visibility, switch eye-care mode, and adjust panel opacity without opening the sidebar.
- **Eye-care mode** — four visual presets (**原色 / Off**, **暖紙 / Paper**, **霧灰 / Muted**, **柔暗 / Soft Dark**) to reduce eye strain during long editing sessions, while automatically dimming aerial/orthophoto layers without color inversion.
- **Zoom-22 client overzoom** — respects each NLSC layer's native max zoom when fetching tiles and scales cleanly in the browser up to WME zoom 22 without disappearing or issuing 404 requests.
- **Opacity sliders** — adjust transparency independently per layer.
- **Drag to reorder** layers, and pin one **above WME objects** when you need the imagery on top.
- **Per-layer color tinting** for quick visual differentiation.
- **Catalog picker** — browse the full NLSC WMTS capabilities catalog and add any additional layer on demand.
- **LayerSwitcher sync** so NLSC layers also appear in WME's native layer menu.
- **Multilingual UI** — live switching between **Auto** (follows WME locale), **繁體中文**, and **English** across the sidebar, floating panel, known NLSC layer titles, and Terms dialog.
- **Persisted settings** — visibility, opacity, order, color, floating box position, eye-care mode, and language choices are saved to `localStorage` across sessions.
- **Production & Beta support, top-frame gated** — runs on both `www.waze.com` and `beta.waze.com`, strictly in the main WME editor and never in nested iframes.

### Usage

After installing, open **[https://www.waze.com/editor](https://www.waze.com/editor)** (or **[https://beta.waze.com/editor](https://beta.waze.com/editor)**). The script attaches an **NLSC Overlay** tab to the WME right sidebar and provides a floating overlay box where you can quickly toggle layers, adjust opacity, switch eye-care mode, reorder layers, and add more layers from the NLSC catalog.

By installing or using this script you agree to the **[Terms of Service](TERMS.md)**, which also incorporate the NLSC's own [Terms of Use](https://maps.nlsc.gov.tw).

### Notes

- NLSC WMTS uses non-standard tile axis order `{z}/{y}/{x}` instead of the usual Web Mercator `{z}/{x}/{y}`. The script handles this internally.
- Tile data is served by the Taiwan National Land Surveying and Mapping Center (NLSC); please refer to NLSC's own terms for the data itself.
- Not affiliated with or endorsed by Waze.

### License

[MIT](LICENSE) © Waze Community Taiwan.
