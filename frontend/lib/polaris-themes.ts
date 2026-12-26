/**
 * Polaris theme registry — single source of truth tying `next-themes` classes,
 * shader palettes, and visual swatch metadata together across 5 distinct themes:
 *
 *   • dark          → Obsidian (cool architectural dark, indigo-violet accent)
 *   • light         → Paper Light (crisp alabaster light, slate ink, indigo accent)
 *   • theme-amber   → Gilded Gold (warm espresso dark, brushed gold accent & glow)
 *   • theme-ivory   → Atelier Ivory (luxury parchment light, antique bronze & sharp editorial edges)
 *   • theme-emerald → Noir Emerald (midnight pine luxury dark, champagne-gold & jade trim)
 */

export type PolarisThemeName = "dark" | "light" | "theme-amber" | "theme-ivory" | "theme-emerald";

export interface AuroraPalette {
  base: string;
  bgDepth: string;
  atmosphere1: string;
  atmosphere2: string;
  atmosphereStrength: number;
  atmosphereMix: number;
  band1: string;
  band2: string;
  band3: string;
  band4: string;
  band5: string;
  band5Alpha: number;
  auroraStrength: number;
  cursorTint: string;
  cursorStrength: number;
  starWarm: string;
  starCool: string;
  starIntensity: number;
  bloomStrength: number;
  vignetteMin: number;
  grainAmount: number;
}

export interface LiquidPalette {
  color1: string;
  color2: string;
  color3: string;
  color4: string;
}

export interface LightBloomPalette {
  variant: "bloom" | "shafts";
  direction: "bottom" | "top" | "left" | "right";
  background: string;
  baseColor: string;
  accentColor: string;
  speed: number;
  hover: number;
  light: { rise: number; spread: number };
  shafts: { count: number; amount: number; drift: number };
  finish: { grain: number; vignette: number };
}

export interface PolarisTheme {
  id: PolarisThemeName;
  displayName: string;
  shortLabel: string;
  tagline: string;
  mode: "dark" | "light";
  swatchBg: string;
  swatchCard: string;
  swatchAccent: string;
  aurora: AuroraPalette;
  liquid: LiquidPalette;
  lightBloom: LightBloomPalette;
}

export const POLARIS_THEMES: Record<PolarisThemeName, PolarisTheme> = {
  /* ── 1 · Obsidian — cool architectural dark */
  dark: {
    id: "dark",
    displayName: "Obsidian",
    shortLabel: "Dark",
    tagline: "Deep slate dark with indigo focus",
    mode: "dark",
    swatchBg: "#09090b",
    swatchCard: "#18181b",
    swatchAccent: "#6366f1",
    aurora: {
      base: "#020616",
      bgDepth: "#0A1338",
      atmosphere1: "#1E3A8A",
      atmosphere2: "#4C1D95",
      atmosphereStrength: 0.14,
      atmosphereMix: 0,
      band1: "#4C68C6",
      band2: "#A78BFA",
      band3: "#6366F1",
      band4: "#1E3A8A",
      band5: "#F5C74A",
      band5Alpha: 0.4,
      auroraStrength: 0.9,
      cursorTint: "#7C3AED",
      cursorStrength: 0.32,
      starWarm: "#FFF0C4",
      starCool: "#DAE6FF",
      starIntensity: 1.0,
      bloomStrength: 0.4,
      vignetteMin: 0.42,
      grainAmount: 0.01,
    },
    liquid: {
      color1: "#3B5BDB",
      color2: "#7C3AED",
      color3: "#EC4899",
      color4: "#FFFFFF",
    },
    lightBloom: {
      variant: "shafts",
      direction: "bottom",
      background: "#020616",
      baseColor: "#6B2BF5",
      accentColor: "#EFE6FF",
      speed: 90,
      hover: 115,
      light: { rise: 78, spread: 72 },
      shafts: { count: 18, amount: 72, drift: 75 },
      finish: { grain: 12, vignette: 28 },
    },
  },

  /* ── 2 · Paper Light — crisp minimalist light */
  light: {
    id: "light",
    displayName: "Paper Light",
    shortLabel: "Light",
    tagline: "Airy alabaster daylight workspace",
    mode: "light",
    swatchBg: "#f8fafc",
    swatchCard: "#ffffff",
    swatchAccent: "#4f46e5",
    aurora: {
      base: "#FAF6F0",
      bgDepth: "#F0E4D5",
      atmosphere1: "#E8D4E0",
      atmosphere2: "#DCE7F0",
      atmosphereStrength: 0.55,
      atmosphereMix: 1.0,
      band1: "#000000",
      band2: "#000000",
      band3: "#000000",
      band4: "#000000",
      band5: "#000000",
      band5Alpha: 0.0,
      auroraStrength: 0.0,
      cursorTint: "#E7B8C4",
      cursorStrength: 0.28,
      starWarm: "#000000",
      starCool: "#000000",
      starIntensity: 0.0,
      bloomStrength: 0.0,
      vignetteMin: 0.92,
      grainAmount: 0.006,
    },
    liquid: {
      color1: "#0F172A",
      color2: "#4C1D95",
      color3: "#DB2777",
      color4: "#F5E8ED",
    },
    lightBloom: {
      variant: "bloom",
      direction: "bottom",
      background: "#FAF6F0",
      baseColor: "#E8B4CB",
      accentColor: "#FFFFFF",
      speed: 65,
      hover: 95,
      light: { rise: 68, spread: 76 },
      shafts: { count: 12, amount: 40, drift: 45 },
      finish: { grain: 6, vignette: 12 },
    },
  },

  /* ── 3 · Gilded Gold — espresso obsidian with brushed gold accent */
  "theme-amber": {
    id: "theme-amber",
    displayName: "Gilded Gold",
    shortLabel: "Gold",
    tagline: "Warm espresso dark with luminous gold",
    mode: "dark",
    swatchBg: "#0d0904",
    swatchCard: "#1a1207",
    swatchAccent: "#e5a94b",
    aurora: {
      base: "#0B0703",
      bgDepth: "#1F1408",
      atmosphere1: "#3E1E0A",
      atmosphere2: "#7C2D12",
      atmosphereStrength: 0.2,
      atmosphereMix: 0,
      band1: "#F59E0B",
      band2: "#FDA34F",
      band3: "#C2410C",
      band4: "#7C2D12",
      band5: "#FFE5B4",
      band5Alpha: 0.45,
      auroraStrength: 1.1,
      cursorTint: "#E5A94B",
      cursorStrength: 0.34,
      starWarm: "#FFC97A",
      starCool: "#FFE9BA",
      starIntensity: 0.85,
      bloomStrength: 0.42,
      vignetteMin: 0.4,
      grainAmount: 0.012,
    },
    liquid: {
      color1: "#7C2D12",
      color2: "#F59E0B",
      color3: "#FCD34D",
      color4: "#FFFBEB",
    },
    lightBloom: {
      variant: "shafts",
      direction: "bottom",
      background: "#0B0703",
      baseColor: "#C2410C",
      accentColor: "#FCD34D",
      speed: 95,
      hover: 120,
      light: { rise: 82, spread: 72 },
      shafts: { count: 18, amount: 76, drift: 80 },
      finish: { grain: 14, vignette: 30 },
    },
  },

  /* ── 4 · Atelier Ivory — luxury parchment editorial light */
  "theme-ivory": {
    id: "theme-ivory",
    displayName: "Atelier Ivory",
    shortLabel: "Ivory",
    tagline: "Luxury parchment with antique bronze",
    mode: "light",
    swatchBg: "#f6f1e6",
    swatchCard: "#fbf8f1",
    swatchAccent: "#9a6d28",
    aurora: {
      base: "#F6F1E6",
      bgDepth: "#EAE0CE",
      atmosphere1: "#DECDB0",
      atmosphere2: "#E7DFD2",
      atmosphereStrength: 0.48,
      atmosphereMix: 1.0,
      band1: "#000000",
      band2: "#000000",
      band3: "#000000",
      band4: "#000000",
      band5: "#000000",
      band5Alpha: 0.0,
      auroraStrength: 0.0,
      cursorTint: "#C9A25B",
      cursorStrength: 0.22,
      starWarm: "#000000",
      starCool: "#000000",
      starIntensity: 0.0,
      bloomStrength: 0.0,
      vignetteMin: 0.94,
      grainAmount: 0.012,
    },
    liquid: {
      color1: "#1E1812",
      color2: "#7C5620",
      color3: "#C9A25B",
      color4: "#F6F1E6",
    },
    lightBloom: {
      variant: "bloom",
      direction: "bottom",
      background: "#F6F1E6",
      baseColor: "#C9A25B",
      accentColor: "#FFFDF8",
      speed: 55,
      hover: 80,
      light: { rise: 64, spread: 70 },
      shafts: { count: 10, amount: 30, drift: 35 },
      finish: { grain: 10, vignette: 10 },
    },
  },

  /* ── 5 · Noir Emerald — midnight luxury racing-green & champagne gold */
  "theme-emerald": {
    id: "theme-emerald",
    displayName: "Noir Emerald",
    shortLabel: "Emerald",
    tagline: "Midnight emerald with champagne gold",
    mode: "dark",
    swatchBg: "#040d0a",
    swatchCard: "#091813",
    swatchAccent: "#c9a84c",
    aurora: {
      base: "#040D0A",
      bgDepth: "#0B241B",
      atmosphere1: "#064E3B",
      atmosphere2: "#134E4A",
      atmosphereStrength: 0.22,
      atmosphereMix: 0,
      band1: "#10B981",
      band2: "#2DD4BF",
      band3: "#047857",
      band4: "#064E3B",
      band5: "#D4AF37",
      band5Alpha: 0.5,
      auroraStrength: 0.85,
      cursorTint: "#C9A84C",
      cursorStrength: 0.28,
      starWarm: "#FDE68A",
      starCool: "#A7F3D0",
      starIntensity: 0.78,
      bloomStrength: 0.36,
      vignetteMin: 0.42,
      grainAmount: 0.012,
    },
    liquid: {
      color1: "#064E3B",
      color2: "#10B981",
      color3: "#D4AF37",
      color4: "#ECFDF5",
    },
    lightBloom: {
      variant: "shafts",
      direction: "bottom",
      background: "#040D0A",
      baseColor: "#047857",
      accentColor: "#D4AF37",
      speed: 78,
      hover: 100,
      light: { rise: 74, spread: 70 },
      shafts: { count: 16, amount: 64, drift: 65 },
      finish: { grain: 14, vignette: 32 },
    },
  },
};

export const THEME_ORDER: PolarisThemeName[] = [
  "dark",
  "light",
  "theme-amber",
  "theme-ivory",
  "theme-emerald",
];

export function getTheme(name: string | undefined): PolarisTheme {
  if (!name) return POLARIS_THEMES.dark;
  return POLARIS_THEMES[name as PolarisThemeName] ?? POLARIS_THEMES.dark;
}
