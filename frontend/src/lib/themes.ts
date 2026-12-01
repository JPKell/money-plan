/**
 * Purpose: Define the 8 application color themes (each with light and dark modes) and storage helpers.
 * Role: util
 * Patterns: none
 * Tests: frontend/tests/TopNavbar.test.tsx
 * Invariants: Pure configuration and safe browser storage helpers; no server-only dependencies.
 */

export type ThemeId =
  | "slate"
  | "ocean"
  | "forest"
  | "sunset"
  | "plum"
  | "rose"
  | "sand"
  | "indigo";

export type ColorMode = "light" | "dark";

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  swatchLight: string;
  swatchDark: string;
}

export const THEME_STORAGE_KEY = "money_plan_theme";
export const MODE_STORAGE_KEY = "money_plan_color_mode";

export const THEMES: ThemeDefinition[] = [
  { id: "slate", label: "Classic Slate", swatchLight: "#0f172a", swatchDark: "#38bdf8" },
  { id: "ocean", label: "Ocean Blue", swatchLight: "#0369a1", swatchDark: "#38bdf8" },
  { id: "forest", label: "Forest Emerald", swatchLight: "#047857", swatchDark: "#34d399" },
  { id: "sunset", label: "Warm Sunset", swatchLight: "#c2410c", swatchDark: "#fb923c" },
  { id: "plum", label: "Royal Plum", swatchLight: "#7e22ce", swatchDark: "#c084fc" },
  { id: "rose", label: "Berry Rose", swatchLight: "#be123c", swatchDark: "#fb7185" },
  { id: "sand", label: "Desert Sand", swatchLight: "#92400e", swatchDark: "#fbbf24" },
  { id: "indigo", label: "Nordic Indigo", swatchLight: "#4338ca", swatchDark: "#818cf8" },
];

export function isThemeId(value: string | null): value is ThemeId {
  return THEMES.some((t) => t.id === value);
}

export function isColorMode(value: string | null): value is ColorMode {
  return value === "light" || value === "dark";
}

export function applyThemeAttributes(theme: ThemeId, mode: ColorMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.setAttribute("data-mode", mode);
  document.documentElement.style.colorScheme = mode;
}
