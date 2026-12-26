"use client";

import React from "react";
import type { LucideIcon } from "lucide-react";
import { useAnimeCounter } from "@/lib/use-animation-system";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: number | string;
  numericValue?: number;
  suffix?: string;
  prefix?: string;
  icon: LucideIcon;
  trend?: string;
  trendPositive?: boolean;
  tag?: string;
  colorScheme?: "primary" | "emerald" | "purple" | "amber" | "rose";
  className?: string;
}

export function StatCard({
  label,
  value,
  numericValue,
  suffix = "",
  prefix = "",
  icon: Icon,
  trend,
  trendPositive = true,
  tag,
  className,
}: StatCardProps) {
  const targetNum =
    typeof numericValue === "number" ? numericValue : typeof value === "number" ? value : null;
  const animatedNumber = useAnimeCounter(targetNum ?? 0, 900);
  const displayVal = targetNum !== null ? `${prefix}${animatedNumber}${suffix}` : value;

  return (
    <div
      className={cn(
        "flex select-none flex-col justify-between gap-2 rounded-xl border border-border/70 bg-card/40 px-4 py-3.5 transition-colors hover:border-border",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
          {label}
        </span>
        <Icon className="h-3.5 w-3.5 shrink-0 text-primary/80" />
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono text-2xl font-semibold tabular-nums tracking-tight text-foreground">
          {displayVal}
        </span>

        {(trend || tag) && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {trend && (
              <span
                className={cn(
                  "font-mono text-[10px] font-medium",
                  trendPositive
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400",
                )}
              >
                {trend}
              </span>
            )}
            {tag && <span className="text-muted-foreground">· {tag}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
