"use client";

import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, HelpCircle } from "lucide-react";

import { cn } from "@/lib/utils";

export interface HowToUseStep {
  title: string;
  description: string;
}

interface HowToUseProps {
  id: string;
  title?: string;
  steps: HowToUseStep[];
  defaultOpen?: boolean;
  className?: string;
}

export function HowToUse({
  id,
  title = "How to use",
  steps,
  defaultOpen = false,
  className,
}: HowToUseProps) {
  const storageKey = `polaris_howto_${id}`;
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === "1") setOpen(true);
      else if (saved === "0") setOpen(false);
    } catch {}
  }, [storageKey]);

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  return (
    <section
      aria-label={title}
      className={cn(
        "overflow-hidden rounded-xl border border-border/65 bg-card/35 transition-colors",
        className,
      )}
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/30"
      >
        <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
          <HelpCircle className="h-3.5 w-3.5 text-primary" />
          <span>{title}</span>
          <span className="hidden font-sans text-[11px] font-normal normal-case tracking-normal text-muted-foreground/80 sm:inline">
            — {steps.length} quick steps
          </span>
        </span>

        <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          <span>{open ? "Hide" : "Show"}</span>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {open && (
        <ol className="grid grid-cols-1 divide-y divide-border/50 border-t border-border/60 md:grid-cols-3 md:divide-x md:divide-y-0">
          {steps.map((step, idx) => (
            <li key={step.title} className="flex gap-3 px-4 py-3.5">
              <span className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-xs font-semibold text-foreground">{step.title}</h3>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {step.description}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
