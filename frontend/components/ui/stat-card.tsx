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
        "flex select-none flex-col justify-between rounded-2xl border border-border bg-card/90 p-5 shadow-sm transition-colors hover:border-foreground/20",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
          <p className="truncate text-2xl font-semibold tabular-nums tracking-tight text-foreground">
            {displayVal}
          </p>

          {(trend || tag) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {trend && (
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                    trendPositive
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : "bg-rose-500/10 text-rose-600 dark:text-rose-400",
                  )}
                >
                  {trend}
                </span>
              )}
              {tag && <span className="text-[11px] text-muted-foreground">{tag}</span>}
            </div>
          )}
        </div>

        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/50 text-muted-foreground">
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}
