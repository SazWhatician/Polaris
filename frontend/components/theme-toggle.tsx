"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Check, Crown, Flame, Gem, Moon, Palette, Sun } from "lucide-react";

import { POLARIS_THEMES, THEME_ORDER, type PolarisThemeName } from "@/lib/polaris-themes";
import { cn } from "@/lib/utils";

export interface ThemeOption {
  id: PolarisThemeName;
  name: string;
  tagline: string;
  icon: React.ReactNode;
  colorDot: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: "dark",
    name: POLARIS_THEMES.dark.displayName,
    tagline: POLARIS_THEMES.dark.tagline,
    icon: <Moon className="h-3.5 w-3.5" />,
    colorDot: "bg-indigo-500",
  },
  {
    id: "light",
    name: POLARIS_THEMES.light.displayName,
    tagline: POLARIS_THEMES.light.tagline,
    icon: <Sun className="h-3.5 w-3.5" />,
    colorDot: "bg-slate-300",
  },
  {
    id: "theme-amber",
    name: POLARIS_THEMES["theme-amber"].displayName,
    tagline: POLARIS_THEMES["theme-amber"].tagline,
    icon: <Flame className="h-3.5 w-3.5" />,
    colorDot: "bg-amber-400",
  },
  {
    id: "theme-ivory",
    name: POLARIS_THEMES["theme-ivory"].displayName,
    tagline: POLARIS_THEMES["theme-ivory"].tagline,
    icon: <Crown className="h-3.5 w-3.5" />,
    colorDot: "bg-[#9a6d28]",
  },
  {
    id: "theme-emerald",
    name: POLARIS_THEMES["theme-emerald"].displayName,
    tagline: POLARIS_THEMES["theme-emerald"].tagline,
    icon: <Gem className="h-3.5 w-3.5" />,
    colorDot: "bg-[#c9a84c]",
  },
];

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const current = (
    THEME_ORDER.includes(theme as PolarisThemeName) ? theme : "dark"
  ) as PolarisThemeName;

  if (compact) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 px-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] opacity-65">
          <Palette className="h-3 w-3" />
          <span>Appearance ({THEME_ORDER.length})</span>
        </div>
        <div className="grid grid-cols-1 gap-1">
          {THEME_OPTIONS.map((opt) => {
            const meta = POLARIS_THEMES[opt.id];
            const active = current === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTheme(opt.id)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors",
                  active
                    ? "border-primary/60 bg-primary/10 font-semibold"
                    : "border-transparent hover:bg-white/10",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="flex h-4 w-6 shrink-0 overflow-hidden rounded border border-white/20"
                  >
                    <span className="h-full w-1/2" style={{ backgroundColor: meta.swatchBg }} />
                    <span className="h-full w-1/2" style={{ backgroundColor: meta.swatchAccent }} />
                  </span>
                  <span className="truncate">{opt.name}</span>
                </span>
                {active && <Check className="h-3 w-3 shrink-0 text-primary" />}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Theme selector"
      className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-card/85 p-1 backdrop-blur-md"
    >
      {THEME_OPTIONS.map((opt) => {
        const meta = POLARIS_THEMES[opt.id];
        const active = current === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={`${opt.name} — ${opt.tagline}`}
            onClick={() => setTheme(opt.id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
              active
                ? "border-primary/50 bg-primary/10 font-semibold text-foreground"
                : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            <span
              aria-hidden="true"
              className="flex h-3.5 w-5 shrink-0 overflow-hidden rounded-sm border border-border/80"
            >
              <span className="h-full w-1/2" style={{ backgroundColor: meta.swatchBg }} />
              <span className="h-full w-1/2" style={{ backgroundColor: meta.swatchAccent }} />
            </span>
            <span className="hidden sm:inline">{meta.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
