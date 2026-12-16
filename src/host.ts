/** WME hostnames permitted by the userscript's `@match` rules in metablock.json. */
export const ALLOWED_WME_HOSTS: ReadonlySet<string> = new Set([
  "www.waze.com",
  "beta.waze.com",
]);

/** Returns true if `hostname` is a supported WME host. */
export function isAllowedWmeHost(hostname: string): boolean {
  return ALLOWED_WME_HOSTS.has(hostname);
}
