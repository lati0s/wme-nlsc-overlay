import { describe, expect, it } from "vitest";
import { isAllowedWmeHost } from "../../src/host";

describe("isAllowedWmeHost", () => {
  it("accepts www.waze.com and beta.waze.com", () => {
    expect(isAllowedWmeHost("www.waze.com")).toBe(true);
    expect(isAllowedWmeHost("beta.waze.com")).toBe(true);
  });

  it("rejects non-WME or untrusted hostnames", () => {
    expect(isAllowedWmeHost("waze.com")).toBe(false);
    expect(isAllowedWmeHost("status.waze.com")).toBe(false);
    expect(isAllowedWmeHost("www.waze.com.evil.example")).toBe(false);
    expect(isAllowedWmeHost("localhost")).toBe(false);
    expect(isAllowedWmeHost("")).toBe(false);
  });
});
