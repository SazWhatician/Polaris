"use client";

import React, { useState } from "react";
import Link from "next/link";
import { BookOpen, FileText, Layers, Compass, Search, FolderOpen, ArrowLeft } from "lucide-react";
import { EmptyState, EmptyStateVariant } from "@/components/ui/empty-state";
import { CrystalGlow } from "@/components/ui/crystal-glow";
import { HowToUse } from "@/components/ui/how-to-use";
import { SiteHeader } from "@/components/site-header";
import { cn } from "@/lib/utils";

const VARIANTS: { id: EmptyStateVariant; label: string; icon: React.ReactNode }[] = [
  { id: "syllabus", label: "Syllabus Empty", icon: <BookOpen className="h-3.5 w-3.5" /> },
  { id: "documents", label: "Documents Empty", icon: <FileText className="h-3.5 w-3.5" /> },
  { id: "graph", label: "Topology Empty", icon: <Layers className="h-3.5 w-3.5" /> },
  { id: "gaps", label: "Gap Matrix Empty", icon: <Compass className="h-3.5 w-3.5" /> },
  { id: "search", label: "Search Zero Results", icon: <Search className="h-3.5 w-3.5" /> },
  { id: "general", label: "General Fallback", icon: <FolderOpen className="h-3.5 w-3.5" /> },
];

export default function EmptyStatePage() {
  const [activeVariant, setActiveVariant] = useState<EmptyStateVariant>("syllabus");

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-primary/30 selection:text-foreground">
      <SiteHeader />

      <main className="mx-auto max-w-[1360px] space-y-8 px-4 py-12 pt-20 sm:px-6 sm:py-16 sm:pt-24">
        {/* Top Breadcrumb & Page Info */}
        <div className="flex flex-col justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end">
          <div className="space-y-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Workspace</span>
            </Link>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <CrystalGlow as="h1" fontSize={28} fontWeight={900} className="tracking-tight">
                Academic Empty State Matrix
              </CrystalGlow>
              <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-primary">
                Interactive State View
              </span>
            </div>

            <p className="max-w-xl text-xs font-light text-muted-foreground sm:text-sm">
              Preview and verify Polaris zero-data states across vector retrieval, syllabus parsing,
              concept topologies, and search matrices.
            </p>
          </div>
        </div>

        <HowToUse
          id="empty"
          steps={[
            {
              title: "Choose a workspace surface",
              description: "Select any tab below to inspect its empty-data layout.",
            },
            {
              title: "Check theme contrast",
              description:
                "Switch between the 5 workspace themes to verify border and action legibility.",
            },
            {
              title: "Test primary CTAs",
              description: "Follow each card's action button to confirm it routes cleanly.",
            },
          ]}
        />

        {/* Variant Selectors */}
        <div className="flex w-fit flex-wrap items-center gap-1.5 rounded-xl border border-border/70 bg-card/40 p-1.5">
          {VARIANTS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveVariant(tab.id)}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all",
                activeVariant === tab.id
                  ? "bg-foreground font-bold text-background shadow-sm"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Dynamic Empty State Display Container */}
        <div className="flex min-h-[440px] items-center justify-center rounded-xl border border-border/70 bg-card/25 px-4 py-12">
          {activeVariant === "syllabus" && (
            <EmptyState
              variant="syllabus"
              primaryAction={{
                label: "Upload Syllabus PDF",
                href: "/syllabus",
              }}
              secondaryAction={{
                label: "Load Sample Math Syllabus",
                href: "/syllabus?demo=true",
              }}
            />
          )}

          {activeVariant === "documents" && (
            <EmptyState
              variant="documents"
              primaryAction={{
                label: "Ingest Coursework",
                href: "/ingest",
              }}
              secondaryAction={{
                label: "Supported Formats Guide",
                href: "/chat",
              }}
            />
          )}

          {activeVariant === "graph" && (
            <EmptyState
              variant="graph"
              primaryAction={{
                label: "Generate Topology",
                href: "/graph",
              }}
              secondaryAction={{
                label: "Explore Knowledge Mesh",
                href: "/dashboard",
              }}
            />
          )}

          {activeVariant === "gaps" && (
            <EmptyState
              variant="gaps"
              primaryAction={{
                label: "Run Diagnostic Scan",
                href: "/gaps",
              }}
              secondaryAction={{
                label: "View Recommended Lectures",
                href: "/resources",
              }}
            />
          )}

          {activeVariant === "search" && (
            <EmptyState
              variant="search"
              primaryAction={{
                label: "Clear Search Filters",
                onClick: () => setActiveVariant("general"),
              }}
              secondaryAction={{
                label: "Ask Polaris Copilot",
                href: "/chat",
              }}
            />
          )}

          {activeVariant === "general" && (
            <EmptyState
              variant="general"
              primaryAction={{
                label: "Create Revision Plan",
                href: "/plan",
              }}
              secondaryAction={{
                label: "Back to Home",
                href: "/",
              }}
            />
          )}
        </div>
      </main>
    </div>
  );
}
