/** Subset of Tampermonkey/Violentmonkey `GM_info` fields checked for dev detection. */
export interface GmInfoLike {
  scriptMetaStr?: string;
  script?: {
    name?: string;
    version?: string;
    requires?: readonly string[];
    options?: {
      override?: {
        use_requires?: readonly string[];
      };
    };
  };
}

export interface DetectDevModeInput {
  /** Build-time `__SCRIPT_DEV__` flag injected by Rollup (`build:watch` / `build:dev`). */
  buildDev?: boolean;
  /** Runtime `GM_info` object if exposed by the userscript manager. */
  gmInfo?: GmInfoLike;
  /** Page window object (`unsafeWindow ?? window`) for detecting manual test harness. */
  pageWindow?: { __harnessGmFetch__?: unknown };
}

const DEV_WORD_RE = /\bdev\b/i;
const REQUIRE_FILE_RE = /@require\s+file:\/\//i;

function hasFileRequire(list: readonly string[] | undefined): boolean {
  return Array.isArray(list) && list.some((entry) => entry.startsWith("file://"));
}

/**
 * Determine whether the userscript is running in local development / test mode.
 */
export function detectDevMode(input: DetectDevModeInput): boolean {
  if (input.buildDev === true) return true;

  const { gmInfo } = input;
  if (gmInfo) {
    const name = gmInfo.script?.name;
    if (typeof name === "string" && DEV_WORD_RE.test(name)) return true;

    const version = gmInfo.script?.version;
    if (typeof version === "string" && DEV_WORD_RE.test(version)) return true;

    if (
      typeof gmInfo.scriptMetaStr === "string" &&
      REQUIRE_FILE_RE.test(gmInfo.scriptMetaStr)
    ) {
      return true;
    }

    if (
      hasFileRequire(gmInfo.script?.requires) ||
      hasFileRequire(gmInfo.script?.options?.override?.use_requires)
    ) {
      return true;
    }
  }

  if (typeof input.pageWindow?.__harnessGmFetch__ === "function") return true;

  return false;
}
