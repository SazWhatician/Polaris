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
    <header
      className={cn(
        "flex flex-col justify-between gap-5 border-b border-border/70 pb-5 lg:flex-row lg:items-end",
        className,
      )}
    >
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
          <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span>{category}</span>
          {badgeText && (
            <>
              <span>/</span>
              <span className="truncate text-foreground">{badgeText}</span>
            </>
          )}
        </div>

        <h1 className="text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>

        <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
          {description}
        </p>
      </div>

      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
