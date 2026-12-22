/**
 * Terms-of-service dialog. Adds a "服務使用條款" / "Terms of Service" footer link
 * to the sidebar that opens a modal with the full TOS text. Content mirrors
 * TERMS.md in the repo root; keep both in sync when editing.
 */
import { getMessages, type ResolvedLocale } from "./i18n";
import { darkRule } from "./theme";

const STYLE_ID = "nlsc-terms-styles";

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

function injectStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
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

export interface TermsLocaleSource {
  getLocale(): ResolvedLocale;
  onLanguageChange(handler: (locale: ResolvedLocale) => void): void;
}

export function openTermsDialog(locale: ResolvedLocale = "zh-TW"): void {
  injectStyles();
  if (document.querySelector(".nlsc-modal-backdrop")) return;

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

  const close = (): void => {
    backdrop.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") close();
  };

  closeBtn.addEventListener("click", close);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });
  modal.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("keydown", onKey);

  document.body.appendChild(backdrop);
  closeBtn.focus();
}

export function renderTermsLink(
  container: HTMLElement,
  localeSource?: TermsLocaleSource,
): HTMLButtonElement {
  injectStyles();
  const footer = document.createElement("div");
  footer.className = "nlsc-terms-footer";

  const link = document.createElement("button");
  link.type = "button";
  link.className = "nlsc-terms-link";

  const syncLabel = (locale: ResolvedLocale): void => {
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
