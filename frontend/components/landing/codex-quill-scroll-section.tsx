"use client";

import React, { useEffect, useRef } from "react";
import Image from "next/image";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { BookOpen, CheckCircle2, Feather, ScrollText, Shield } from "lucide-react";
import { SectionReveal } from "./reveal";

export function CodexQuillScrollSection() {
  const triggerRef = useRef<HTMLDivElement>(null);
  const canvasStageRef = useRef<HTMLDivElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const inkGlowRef = useRef<HTMLDivElement>(null);
  const lockBadgeRef = useRef<HTMLDivElement>(null);
  const textLeftRef = useRef<HTMLDivElement>(null);
  const textRightRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);

    const triggerEl = triggerRef.current;
    const stageEl = canvasStageRef.current;
    const handEl = handRef.current;
    const inkGlowEl = inkGlowRef.current;
    const lockBadgeEl = lockBadgeRef.current;
    const textLeftEl = textLeftRef.current;
    const textRightEl = textRightRef.current;
    const headerEl = headerRef.current;

    if (!triggerEl || !handEl) return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: triggerEl,
          start: "top top",
          end: "+=240%",
          pin: true,
          pinSpacing: true,
          scrub: 1,
          anticipatePin: 1,
          onUpdate: (self) => {
            // Pulse & lock when the hand lands exactly onto the open book manuscript
            if (self.progress > 0.8) {
              if (inkGlowEl)
                gsap.to(inkGlowEl, { opacity: 1, scale: 1.2, duration: 0.3, overwrite: "auto" });
              if (lockBadgeEl)
                gsap.to(lockBadgeEl, { opacity: 1, scale: 1, duration: 0.3, overwrite: "auto" });
            } else {
              if (inkGlowEl)
                gsap.to(inkGlowEl, { opacity: 0, scale: 0.5, duration: 0.25, overwrite: "auto" });
              if (lockBadgeEl)
                gsap.to(lockBadgeEl, { opacity: 0, scale: 0.9, duration: 0.25, overwrite: "auto" });
            }
          },
        },
      });

      // 1. Fullscreen book parallax breathing (smooth, no rotation)
      if (stageEl) {
        tl.fromTo(
          stageEl,
          { scale: 1.04, y: -15, force3D: true },
          { scale: 1.0, y: 15, ease: "none", force3D: true },
          0,
        );
      }

      // 2. Header text subtle elevation
      if (headerEl) {
        tl.fromTo(headerEl, { y: 0, opacity: 1 }, { y: -30, opacity: 0.9, ease: "none" }, 0);
      }

      // 3. The Hand + Quill pen glides smoothly down from above and sits proportionally on the book
      tl.fromTo(
        handEl,
        {
          y: -300,
          opacity: 0.15,
          scale: 1.05,
          force3D: true,
        },
        {
          y: 0,
          opacity: 1,
          scale: 1.0,
          ease: "power2.out",
          force3D: true,
        },
        0,
      );

      // 4. Floating glass telemetry cards glide into place
      if (textLeftEl) {
        tl.fromTo(
          textLeftEl,
          { x: -50, opacity: 0 },
          { x: 0, opacity: 1, ease: "power2.out" },
          0.3,
        );
      }

      if (textRightEl) {
        tl.fromTo(
          textRightEl,
          { x: 50, opacity: 0 },
          { x: 0, opacity: 1, ease: "power2.out" },
          0.3,
        );
      }
    }, triggerRef);

    return () => {
      ctx.revert();
    };
  }, []);

  return (
    <section
      ref={triggerRef}
      id="codex-manuscript-section"
      data-testid="codex-manuscript-section"
      className="z-15 relative flex h-screen min-h-screen w-full select-none flex-col items-center justify-between overflow-hidden bg-black text-white"
    >
      {/* Top & bottom obsidian dissolves for smooth entry/exit */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-28 bg-gradient-to-b from-black via-black/75 to-transparent sm:h-40"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-24 bg-gradient-to-t from-black via-black/70 to-transparent sm:h-36"
      />
      {/* ── 1. FULLSCREEN BOOK COVER BACKGROUND (bookoriginal.png Covering 100% Page Width) ── */}
      <div
        ref={canvasStageRef}
        className="pointer-events-none absolute inset-0 z-0 flex h-full w-full items-center justify-center overflow-hidden will-change-transform"
      >
        {/* Ambient Darkened Studio Lighting */}
        <div className="bg-radial pointer-events-none absolute inset-0 z-10 from-amber-500/10 via-transparent to-black" />

        {/* Dynamic Cover Stage that preserves exact 1672:941 aspect ratio while spanning 100vw and 100vh */}
        <div
          className="relative flex shrink-0 items-center justify-center"
          style={{
            width: "max(100vw, calc(100vh * (1672 / 941)))",
            height: "max(100vh, calc(100vw * (941 / 1672)))",
          }}
        >
          {/* BASE LAYER: Fullscreen bookoriginal.png spanning 100% of the stage */}
          <Image
            src="/bookoriginal.png"
            alt="Classical Illuminated Manuscript"
            fill
            priority
            sizes="100vw"
            className="h-full w-full object-cover object-center opacity-95 brightness-[0.98] contrast-[1.03] filter"
          />

          {/* OVERLAY LAYER: Smaller Hand & Feather Quill Proportionally Sized to Sit on the Book */}
          {/* Calibrated proportionally to book size: scale 45%, sitting right above the page crease and writing onto the manuscript */}
          <div
            ref={handRef}
            className="pointer-events-none absolute z-20 will-change-transform"
            style={{
              left: "26.0%",
              top: "5.68%",
              width: "35.88%",
              height: "56.43%",
            }}
          >
            <Image
              src="/handbook123.png"
              alt="Hand with Feather Quill Pen"
              fill
              priority
              sizes="(max-width: 768px) 50vw, 36vw"
              className="h-full w-full object-contain drop-shadow-[0_20px_40px_rgba(0,0,0,0.9)]"
            />

            {/* Subtle Ink Contact Point on Manuscript Page */}
            <div
              ref={inkGlowRef}
              className="pointer-events-none absolute flex items-center justify-center opacity-0"
              style={{
                top: "98.5%",
                left: "32.6%",
                transform: "translate(-50%, -50%)",
              }}
            >
              <div className="h-6 w-6 rounded-full bg-amber-400/30 blur-md" />
              <div className="absolute h-2.5 w-2.5 rounded-full bg-amber-200" />
            </div>
          </div>
        </div>

        {/* Cinematic Vignette Overlays */}
        <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-t from-black via-transparent to-black/80" />
        <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-black/60 via-transparent to-black/60" />
      </div>

      {/* ── 2. TOP HEADER TITLE & SUBTITLE ── */}
      <SectionReveal
        y={18}
        className="pointer-events-none relative z-30 max-w-3xl space-y-3 px-4 pt-12 text-center sm:pt-16"
      >
        <div ref={headerRef} className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/55 px-3.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur-xl">
            <Feather className="h-3.5 w-3.5 text-amber-300" />
            <span>Document Indexing</span>
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-semibold leading-tight tracking-tight text-white drop-shadow-xl sm:text-4xl">
              Handwritten notes, indexed cleanly
            </h2>
            <p className="mx-auto max-w-xl text-xs leading-relaxed text-zinc-200 drop-shadow-md sm:text-sm">
              Turn scanned handouts, handwritten equations, and lecture slides into searchable study
              material linked directly to your syllabus.
            </p>
          </div>
        </div>
      </SectionReveal>

      {/* ── 3. FLOATING ANNOTATION CARDS (Left & Right) ── */}
      <div className="pointer-events-none relative z-20 my-auto flex w-full max-w-7xl flex-1 items-center justify-between px-6">
        {/* Left Annotation Card */}
        <div
          ref={textLeftRef}
          className="pointer-events-auto z-30 hidden max-w-xs flex-col gap-2.5 rounded-2xl border border-white/15 bg-zinc-950/85 p-5 shadow-2xl backdrop-blur-xl md:flex"
        >
          <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-400">
            <BookOpen className="h-3.5 w-3.5 text-white/80" />
            <span>Capture</span>
          </div>
          <h4 className="text-sm font-semibold tracking-tight text-white">Structured OCR</h4>
          <p className="text-xs leading-relaxed text-zinc-300">
            Extract printed text, diagrams, and handwritten equations from scanned PDFs and photos
            with layout coordinates.
          </p>
          <div className="flex items-center gap-1.5 border-t border-white/[0.08] pt-2 text-[11px] text-zinc-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>Math & figure aware</span>
          </div>
        </div>

        {/* Right Annotation Card */}
        <div
          ref={textRightRef}
          className="pointer-events-auto z-30 hidden max-w-xs flex-col gap-2.5 rounded-2xl border border-white/15 bg-zinc-950/85 p-5 shadow-2xl backdrop-blur-xl md:flex"
        >
          <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-400">
            <ScrollText className="h-3.5 w-3.5 text-white/80" />
            <span>Verification</span>
          </div>
          <h4 className="text-sm font-semibold tracking-tight text-white">
            Exact Source Citations
          </h4>
          <p className="text-xs leading-relaxed text-zinc-300">
            Every response links back to exact page numbers and highlights the matching region
            inside your uploaded PDFs.
          </p>
          <div className="flex items-center gap-1.5 border-t border-white/[0.08] pt-2 text-[11px] text-zinc-400">
            <Shield className="h-3.5 w-3.5 text-white/80" />
            <span>Grounded in your documents</span>
          </div>
        </div>
      </div>

      {/* ── 4. BOTTOM STATUS & COMPLETION INDICATOR ── */}
      <div className="pointer-events-none relative z-20 flex w-full max-w-5xl flex-col items-center gap-3 px-6 pb-8">
        <div
          ref={lockBadgeRef}
          className="flex scale-90 items-center gap-2 rounded-full border border-white/15 bg-zinc-950/90 px-4 py-1.5 text-[11px] font-medium text-white/90 opacity-0 shadow-xl transition-all duration-300"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>Documents indexed and linked to syllabus</span>
        </div>

        {/* Bottom Status Bar */}
        <div className="flex w-full items-center justify-between border-t border-white/[0.08] pt-3 text-[11px] text-white/45">
          <span>OCR pipeline ready</span>
          <span className="hidden sm:inline">Page-level bounding boxes</span>
          <span>Polaris Workspace</span>
        </div>
      </div>
    </section>
  );
}

export default CodexQuillScrollSection;
