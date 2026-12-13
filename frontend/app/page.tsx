"use client";

import React from "react";
import Link from "next/link";
import type { Route } from "next";
import { ArrowRight, ChevronRight, Layers, Search, ShieldCheck } from "lucide-react";

import { SiteHeader } from "@/components/site-header";
import { Scene } from "@/components/Scene";
import { CascadeHandScrollSection } from "@/components/landing/cascade-hand-scroll-section";
import { DreamyCloudsParallaxSection } from "@/components/landing/dreamy-clouds-parallax-section";
import { SculptureShowcaseSection } from "@/components/landing/sculpture-showcase-section";
import { CodexQuillScrollSection } from "@/components/landing/codex-quill-scroll-section";
import { SectionReveal } from "@/components/landing/reveal";
import { ReactorFooter } from "@/components/reactor-footer";
import { AnimatedShaderCard } from "@/components/ui/animated-shader-card";
import { useAuth } from "@/lib/auth-context";

export default function Home() {
  const { user } = useAuth();

  return (
    <div className="relative min-h-screen bg-black text-foreground selection:bg-primary/30 selection:text-foreground">
      {/* 1. UNIFIED SITE HEADER */}
      <SiteHeader />

      {/* 2. MAIN SCROLLABLE CONTENT */}
      <div className="relative z-10 rounded-b-[36px] border-b border-white/[0.08] bg-black shadow-[0_50px_100px_rgba(0,0,0,0.95)] sm:rounded-b-[56px]">
        {/* SCENE 1: Interactive 3D Hero */}
        <Scene />

        {/* SCENE 2: Multi-Device Workspace Showcase */}
        <CascadeHandScrollSection />

        {/* SCENE 3: Syllabus-Connected Core */}
        <DreamyCloudsParallaxSection />

        {/* SCENE 4: Sticky 2.5D Knowledge Relief Sculpture (Right before handwritten notes) */}
        <SculptureShowcaseSection />

        {/* SCENE 5: Manuscript OCR & Grounded Citations */}
        <CodexQuillScrollSection />

        {/* SCENE 6: Core Workspace Modules */}
        <section
          id="features-section"
          className="relative z-20 mx-auto max-w-7xl space-y-14 px-6 py-24 sm:py-32"
        >
          {/* Workspace Overview Banner */}
          <SectionReveal>
            <AnimatedShaderCard className="mx-auto max-w-4xl">
              <div className="relative z-10 space-y-5 p-8 text-center sm:p-14">
                <div className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur-xl">
                  Study Workspace
                </div>

                <h2 className="mx-auto max-w-2xl text-balance text-2xl font-semibold tracking-tight text-white sm:text-4xl">
                  Everything your coursework needs, grounded in one place
                </h2>

                <p className="mx-auto max-w-2xl text-sm leading-relaxed text-zinc-300 sm:text-base">
                  Upload lecture notes, textbooks, and syllabi to get page-cited answers, trace
                  prerequisite gaps, and build structured weekly study plans.
                </p>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  {user ? (
                    <Link
                      href="/dashboard"
                      className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 sm:text-sm"
                    >
                      <span>Open Dashboard</span>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  ) : (
                    <>
                      <Link
                        href="/login?mode=signup"
                        className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 sm:text-sm"
                      >
                        <span>Sign Up</span>
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                      <Link
                        href="/login"
                        className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-white/[0.12] sm:text-sm"
                      >
                        <span>Login</span>
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </AnimatedShaderCard>
          </SectionReveal>

          {/* 3 Clean Feature Cards */}
          <div className="grid grid-cols-1 gap-6 pt-2 md:grid-cols-3">
            <SectionReveal delay={0.05} y={20} className="flex">
              <FeatureModuleCard
                href="/chat"
                icon={<Search className="h-5 w-5 text-white/90" />}
                category="Retrieval"
                title="Grounded RAG Chat"
                description="Ask detailed questions across your PDFs and receive page-level citations with highlighted source excerpts."
                actionLabel="Open RAG Chat"
              />
            </SectionReveal>
            <SectionReveal delay={0.14} y={20} className="flex">
              <FeatureModuleCard
                href="/graph"
                icon={<Layers className="h-5 w-5 text-white/90" />}
                category="Structure"
                title="Concept Topology"
                description="Inspect how course concepts connect across modules and trace prerequisite dependencies visually."
                actionLabel="Explore Graph"
              />
            </SectionReveal>
            <SectionReveal delay={0.23} y={20} className="flex">
              <FeatureModuleCard
                href="/gaps"
                icon={<ShieldCheck className="h-5 w-5 text-white/90" />}
                category="Diagnostics"
                title="Prerequisite Gap Analysis"
                description="Identify weak or uncovered syllabus topics early and jump directly into targeted lectures and notes."
                actionLabel="Check Gaps"
              />
            </SectionReveal>
          </div>
        </section>

        {/* Subtle Bottom Spacer */}
        <div className="h-10 w-full bg-transparent" />
      </div>

      {/* 3. DRAWER-REVEAL 3D FOOTER */}
      <div className="relative w-full overflow-hidden">
        <ReactorFooter customModelUrl="/models/bouche_a_levres.glb" />
      </div>
    </div>
  );
}

function FeatureModuleCard({
  href,
  icon,
  category,
  title,
  description,
  actionLabel,
}: {
  href: Route;
  icon: React.ReactNode;
  category: string;
  title: string;
  description: string;
  actionLabel: string;
}) {
  return (
    <Link
      href={href}
      className="group flex w-full flex-col justify-between rounded-2xl border border-white/10 bg-zinc-950/90 p-7 transition-colors hover:border-white/25 hover:bg-zinc-900/90"
    >
      <div>
        <div className="mb-6 flex items-center justify-between">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]">
            {icon}
          </div>
          <span className="text-[11px] font-medium text-zinc-400">{category}</span>
        </div>

        <h3 className="mb-2 text-lg font-semibold tracking-tight text-white">{title}</h3>

        <p className="text-sm leading-relaxed text-zinc-400 transition-colors group-hover:text-zinc-300">
          {description}
        </p>
      </div>

      <div className="mt-7 flex items-center justify-between border-t border-white/[0.08] pt-4 text-xs font-medium text-zinc-400 transition-colors group-hover:text-white">
        <span>{actionLabel}</span>
        <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}
