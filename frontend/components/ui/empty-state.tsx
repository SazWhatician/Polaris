"use client";

import React from "react";
import Link from "next/link";
import { BookOpen, FileText, Layers, Search, ArrowRight, FolderOpen, Compass } from "lucide-react";
import { cn } from "@/lib/utils";

export type EmptyStateVariant = "syllabus" | "documents" | "graph" | "gaps" | "search" | "general";

export interface EmptyStateAction {
  label: string;
  href?: React.ComponentProps<typeof Link>["href"];
  onClick?: () => void;
  icon?: React.ReactNode;
}

export interface EmptyStateProps {
  variant?: EmptyStateVariant;
  title?: string;
  description?: string;
  primaryAction?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  icon?: React.ReactNode;
  className?: string;
}

const VARIANT_DEFAULTS: Record<
  EmptyStateVariant,
  {
    icon: React.ReactNode;
    title: string;
    description: string;
  }
> = {
  syllabus: {
    icon: <BookOpen className="h-7 w-7 text-foreground/70" />,
    title: "No Course Syllabi Uploaded",
    description:
      "Upload your university course syllabus to automatically extract topic hierarchies, prerequisite trees, and revision milestones.",
  },
  documents: {
    icon: <FileText className="h-7 w-7 text-foreground/70" />,
    title: "Document Index is Empty",
    description:
      "Index your lecture notes, textbook PDFs, or lecture slides to enable grounded citation searches with bounding-box verification.",
  },
  graph: {
    icon: <Layers className="h-7 w-7 text-foreground/70" />,
    title: "Knowledge Topology Unmapped",
    description:
      "No concept clusters have been indexed yet. Ingest your course materials to visualize interconnected prerequisite pathways in real time.",
  },
  gaps: {
    icon: <Compass className="h-7 w-7 text-foreground/70" />,
    title: "Diagnostic Matrix Clear",
    description:
      "Run your first diagnostic gap scan to identify missing foundation concepts and obtain targeted video lecture recommendations.",
  },
  search: {
    icon: <Search className="h-7 w-7 text-foreground/70" />,
    title: "No Matching Coordinates Found",
    description:
      "We couldn't locate any indexed citations matching your query. Try broadening your terms or upload additional study materials.",
  },
  general: {
    icon: <FolderOpen className="h-7 w-7 text-foreground/70" />,
    title: "Nothing Here Yet",
    description:
      "This section is waiting for academic data. Start by creating a plan or importing course materials.",
  },
};

export function EmptyState({
  variant = "general",
  title,
  description,
  primaryAction,
  secondaryAction,
  icon,
  className,
}: EmptyStateProps) {
  const defaults = VARIANT_DEFAULTS[variant];

  const resolvedIcon = icon ?? defaults.icon;
  const resolvedTitle = title ?? defaults.title;
  const resolvedDescription = description ?? defaults.description;

  return (
    <div
      data-testid={`empty-state-${variant}`}
      className={cn(
        "bento-card relative mx-auto flex max-w-xl flex-col items-center justify-center p-8 text-center sm:p-12",
        className,
      )}
    >
      {/* Center Icon Box */}
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-muted/40">
        {resolvedIcon}
      </div>

      {/* Title */}
      <h3 className="mb-2 text-lg font-semibold tracking-tight text-foreground">{resolvedTitle}</h3>

      {/* Description */}
      <p className="mb-6 max-w-md text-xs leading-relaxed text-muted-foreground sm:text-sm">
        {resolvedDescription}
      </p>

      {/* Action Buttons */}
      {(primaryAction || secondaryAction) && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {primaryAction &&
            (primaryAction.href ? (
              <Link
                href={primaryAction.href}
                className="flex items-center gap-2 rounded-xl bg-foreground px-4 py-2 text-xs font-medium text-background transition-opacity hover:opacity-90"
              >
                <span>{primaryAction.label}</span>
                {primaryAction.icon ?? <ArrowRight className="h-3.5 w-3.5" />}
              </Link>
            ) : (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-foreground px-4 py-2 text-xs font-medium text-background transition-opacity hover:opacity-90"
              >
                <span>{primaryAction.label}</span>
                {primaryAction.icon ?? <ArrowRight className="h-3.5 w-3.5" />}
              </button>
            ))}

          {secondaryAction &&
            (secondaryAction.href ? (
              <Link
                href={secondaryAction.href}
                className="rounded-xl border border-border bg-muted/40 px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <span>{secondaryAction.label}</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={secondaryAction.onClick}
                className="cursor-pointer rounded-xl border border-border bg-muted/40 px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <span>{secondaryAction.label}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
