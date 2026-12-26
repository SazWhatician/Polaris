"use client";

import React from "react";

import { cn } from "@/lib/utils";

export interface TelemetryItem {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "primary" | "emerald" | "amber" | "rose";
}

const TONE_CLASS: Record<NonNullable<TelemetryItem["tone"]>, string> = {
  default: "text-foreground",
  primary: "text-primary",
  emerald: "text-emerald-600 dark:text-emerald-400",
  amber: "text-amber-600 dark:text-amber-400",
  rose: "text-rose-600 dark:text-rose-400",
};

interface TelemetryRibbonProps {
  items: TelemetryItem[];
  className?: string;
}

export function TelemetryRibbon({ items, className }: TelemetryRibbonProps) {
  const colsClass =
    items.length >= 4
      ? "sm:grid-cols-2 lg:grid-cols-4"
      : items.length === 3
        ? "sm:grid-cols-3"
        : items.length === 2
          ? "sm:grid-cols-2"
          : "grid-cols-1";

  return (
    <section
      className={cn(
        "grid grid-cols-1 divide-y divide-border/60 rounded-xl border border-border/70 bg-card/40 sm:divide-x sm:divide-y-0",
        colsClass,
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="flex flex-col justify-between gap-1 px-4 py-3.5">
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            {item.label}
          </span>
          <div className="flex flex-wrap items-baseline gap-2">
            <span
              className={cn(
                "font-mono text-xl font-semibold tabular-nums tracking-tight sm:text-2xl",
                TONE_CLASS[item.tone ?? "default"],
              )}
            >
              {item.value}
            </span>
            {item.hint && (
              <span className="truncate text-[11px] text-muted-foreground">{item.hint}</span>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
