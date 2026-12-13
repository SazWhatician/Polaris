"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Layers, Loader2, Sparkles, Target } from "lucide-react";

import type { PointerOffset } from "./sculpture-canvas";
import { SectionReveal } from "./reveal";

const SculptureCanvas = dynamic(
  () => import("./sculpture-canvas").then((mod) => mod.SculptureCanvas),
  { ssr: false, loading: () => null },
);

const DEPTH_PILLARS = [
  {
    index: "01",
    icon: Layers,
    title: "Layered syllabus indexing",
    detail:
      "Every chapter, lecture slide, and formula sheet sits inside one structured topic hierarchy instead of scattered folders.",
  },
  {
    index: "02",
    icon: Target,
    title: "Cross-document prerequisite trace",
    detail:
      "See which foundational concepts underpin advanced modules so missing background never slows exam preparation.",
  },
  {
    index: "03",
    icon: Sparkles,
    title: "Tactile, distraction-free recall",
    detail:
      "Move straight from visual topic weightings into verified source excerpts and curated lecture breakdowns.",
  },
];

export function SculptureShowcaseSection() {
  const sectionRef = useRef<HTMLElement>(null);
  const pointerRef = useRef<PointerOffset>({ x: 0, y: 0 });
  const [isInView, setIsInView] = useState(false);
  const [isModelReady, setIsModelReady] = useState(false);

  // Lazy-mount WebGL scene only when near viewport
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsInView(true);
        }
      },
      { rootMargin: "350px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    pointerRef.current.x = Math.max(-1, Math.min(1, nx));
    pointerRef.current.y = Math.max(-1, Math.min(1, ny));
  };

  const handlePointerLeave = () => {
    pointerRef.current.x = 0;
    pointerRef.current.y = 0;
  };

  return (
    <section
      ref={sectionRef}
      id="sculpture-relief-section"
      data-testid="sculpture-relief-section"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative z-10 w-full overflow-x-clip bg-black text-white"
    >
      {/* Top & bottom obsidian dissolves for seamless section-to-section flow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-28 bg-gradient-to-b from-black via-black/75 to-transparent sm:h-40"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-28 bg-gradient-to-t from-black via-black/75 to-transparent sm:h-40"
      />

      <div className="grid min-h-[110vh] w-full grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN: Flush to left screen edge & sticky with restrained 2.5D cursor relief */}
        <div className="relative h-[52vh] min-h-[340px] w-full overflow-hidden lg:sticky lg:top-0 lg:col-span-6 lg:h-screen">
          {/* Soft studio backlight centered toward left sculpture */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_42%_50%,rgba(165,180,252,0.12)_0%,rgba(255,255,255,0.03)_36%,transparent_72%)]"
          />

          <div className="pointer-events-none relative h-full w-full">
            {isInView ? (
              <SculptureCanvas
                modelUrl="/models/sculpture_25d_pbr.glb"
                pointerRef={pointerRef}
                onLoaded={() => setIsModelReady(true)}
              />
            ) : null}
          </div>

          {!isModelReady && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
              <Loader2 className="h-5 w-5 animate-spin text-white/40" />
            </div>
          )}

          {/* Edge vignette so canvas blends naturally into black right/top/bottom without box seams */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-black via-black/50 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black to-transparent"
          />
        </div>

        {/* RIGHT COLUMN: Minimal editorial narrative scrolling cleanly beside the sticky sculpture */}
        <div className="relative z-10 flex flex-col justify-center px-6 py-20 sm:px-10 lg:col-span-6 lg:px-16 lg:py-36">
          <div className="mx-auto w-full max-w-xl space-y-12">
            <SectionReveal className="space-y-4">
              <span className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1 text-[11px] font-medium tracking-wide text-zinc-300">
                2.5D Knowledge Relief
              </span>

              <h2 className="text-balance text-3xl font-semibold leading-tight tracking-tight text-white sm:text-5xl">
                Sculpted around your coursework
              </h2>

              <p className="text-sm leading-relaxed text-zinc-400 sm:text-base">
                Instead of treating your notes as flat text blobs, Polaris preserves spatial
                hierarchy—connecting concepts, formulas, and prerequisites into a living study map
                before you even open your handwritten sheets.
              </p>
            </SectionReveal>

            <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
              {DEPTH_PILLARS.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <SectionReveal
                    key={item.index}
                    delay={0.08 * (idx + 1)}
                    y={18}
                    className="group flex items-start gap-4 py-6 transition-colors"
                  >
                    <span className="mt-0.5 font-mono text-xs tabular-nums text-zinc-500 transition-colors group-hover:text-white/80">
                      {item.index}
                    </span>
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <Icon className="h-4 w-4 text-zinc-400 transition-colors group-hover:text-white" />
                        <h3 className="text-sm font-semibold tracking-tight text-white sm:text-base">
                          {item.title}
                        </h3>
                      </div>
                      <p className="text-xs leading-relaxed text-zinc-400 sm:text-sm">
                        {item.detail}
                      </p>
                    </div>
                  </SectionReveal>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
