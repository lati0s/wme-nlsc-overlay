import { describe, expect, it } from "vitest";
import { detectDevMode } from "../../src/dev";

describe("detectDevMode", () => {
  it("returns false by default and for production GM_info", () => {
    expect(detectDevMode({})).toBe(false);
    expect(
      detectDevMode({
        buildDev: false,
        gmInfo: {
          scriptMetaStr: "// @name WME NLSC Overlay\n// @version 0.4.1",
          script: {
            name: "WME NLSC Overlay",
            version: "0.4.1",
            requires: [],
          },
        },
        pageWindow: {},
      }),
    ).toBe(false);
  });

  it("returns true when buildDev is true", () => {
    expect(detectDevMode({ buildDev: true })).toBe(true);
  });

  it("returns true when GM_info script name or version indicates dev", () => {
    expect(
      detectDevMode({
        gmInfo: { script: { name: "WME NLSC Overlay (Dev)", version: "0.4.1" } },
      }),
    ).toBe(true);
    expect(
      detectDevMode({
        gmInfo: { script: { name: "WME NLSC Overlay", version: "0.4.1-dev" } },
      }),
    ).toBe(true);
  });

  it("returns true when GM_info scriptMetaStr or requires uses file://", () => {
    expect(
      detectDevMode({
        gmInfo: {
          scriptMetaStr:
            "// @name WME NLSC Overlay\n// @require     file:///C:/repo/dist/wme-nlsc-overlay.user.js",
          script: { name: "WME NLSC Overlay", version: "0.4.1" },
        },
      }),
    ).toBe(true);

    expect(
      detectDevMode({
        gmInfo: {
          script: {
            name: "WME NLSC Overlay",
            version: "0.4.1",
            requires: ["file:///C:/repo/dist/wme-nlsc-overlay.user.js"],
          },
        },
      }),
    ).toBe(true);

    expect(
      detectDevMode({
        gmInfo: {
          script: {
            name: "WME NLSC Overlay",
            version: "0.4.1",
            options: {
              override: {
                use_requires: ["file:///C:/repo/dist/wme-nlsc-overlay.user.js"],
              },
            },
          },
        },
      }),
    ).toBe(true);
  });

  it("returns true when pageWindow exposes __harnessGmFetch__", () => {
    expect(
      detectDevMode({
        pageWindow: { __harnessGmFetch__: () => {} },
      }),
    ).toBe(true);
  });
});
