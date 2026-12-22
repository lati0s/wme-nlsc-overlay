/**
 * Dark-theme ancestor selectors supported by the userscript UI:
 * - WME native dark theme: `[wz-theme="dark"]`
 * - WME Studio dark theme: `[data-wme-studio-theme="dark"]`
 * - Generic dark theme fallback: `[data-theme="dark"]`
 */
export const DARK_THEME_SELECTORS = [
  '[wz-theme="dark"]',
  '[data-wme-studio-theme="dark"]',
  '[data-theme="dark"]',
] as const;

/**
 * Expand one or more comma-separated selectors across every supported
 * dark-theme ancestor selector and return a single CSS rule string.
 */
export function darkRule(selectors: string, declarations: string): string {
  const expanded = selectors
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((sel) => DARK_THEME_SELECTORS.map((prefix) => `${prefix} ${sel}`))
    .join(", ");
  return `${expanded} { ${declarations} }`;
}
