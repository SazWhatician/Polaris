"use client";

import React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  category?: string;
  title: string;
  description: string;
  icon: LucideIcon;
  badgeText?: string;
  badgeVariant?: "emerald" | "indigo" | "amber" | "purple";
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  category = "Workspace",
  title,
  description,
  icon: Icon,
  badgeText,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card/90 p-5 shadow-sm backdrop-blur-md transition-colors sm:p-7",
        className,
      )}
    >
      <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
        <div className="flex items-start gap-4 sm:items-center">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground sm:h-12 sm:w-12">
            <Icon className="h-5 w-5" />
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">{category}</span>
              {badgeText && (
                <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground/80">
                  {badgeText}
                </span>
              )}
            </div>

            <h1 className="text-balance text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {title}
            </h1>

            <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {description}
            </p>
          </div>
        </div>

        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border/60 pt-3 md:border-t-0 md:pt-0">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
