"use client";

import React, { useRef } from "react";
import Image from "next/image";
import { motion, useScroll, useTransform } from "framer-motion";
import { Compass, Layers, ShieldCheck } from "lucide-react";
import { SectionReveal } from "./reveal";

export function DreamyCloudsParallaxSection() {
  const containerRef = useRef<HTMLDivElement>(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start end", "end start"],
  });

  // Parallax transform physics for the 2 cloud layers and the central Liquid P
  const cloudLeftX = useTransform(scrollYProgress, [0.1, 0.5, 0.9], ["-5%", "-35%", "-65%"]);
  const cloudRightX = useTransform(scrollYProgress, [0.1, 0.5, 0.9], ["5%", "35%", "65%"]);
  const cloudScale = useTransform(scrollYProgress, [0.1, 0.5, 0.9], [1, 1.25, 1.45]);
  const cloudOpacity = useTransform(scrollYProgress, [0, 0.35, 0.7, 1], [0.4, 0.95, 0.8, 0.2]);

  const pScale = useTransform(scrollYProgress, [0.15, 0.5, 0.85], [0.75, 1.15, 1]);
  const pOpacity = useTransform(scrollYProgress, [0.1, 0.35, 0.8, 0.95], [0, 1, 1, 0.3]);
  const pY = useTransform(scrollYProgress, [0, 1], [80, -80]);

  return (
    <section
      ref={containerRef}
      id="dreamy-clouds-section"
      data-testid="dreamy-clouds-section"
      className="relative flex min-h-[130vh] w-full select-none flex-col items-center justify-center overflow-hidden overflow-x-clip bg-black py-24 text-white sm:py-36"
    >
      {/* Top Black Dissolve for seamless section blending */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-30 h-32 bg-gradient-to-b from-black via-black/75 to-transparent sm:h-44"
      />
      {/* 1. Deep Celestial Atmospheric Radial Glow */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(99,102,241,0.15)_0%,rgba(168,85,247,0.08)_40%,transparent_75%)]" />

      {/* 2. Tactical Starfield / Coordinate Mesh */}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:4rem_4rem] opacity-40" />

      {/* 3. PARALLAX CLOUD LAYER 1: DRIFTING LEFT */}
      <motion.div
        style={{
          x: cloudLeftX,
          scale: cloudScale,
          opacity: cloudOpacity,
        }}
        className="pointer-events-none absolute inset-y-0 -left-20 z-10 flex w-[90vw] max-w-[1200px] items-center justify-center sm:-left-40"
      >
        <img
          src="/clouddd.png"
          alt="Celestial Cloud Drift Left"
          className="h-auto w-full select-none object-contain opacity-90 mix-blend-screen"
        />
      </motion.div>

      {/* 4. PARALLAX CLOUD LAYER 2: DRIFTING RIGHT & ROTATED */}
      <motion.div
        style={{
          x: cloudRightX,
          scale: cloudScale,
          opacity: cloudOpacity,
        }}
        className="pointer-events-none absolute inset-y-0 -right-20 z-10 flex w-[90vw] max-w-[1200px] items-center justify-center sm:-right-40"
      >
        <img
          src="/clouddd.png"
          alt="Celestial Cloud Drift Right"
          className="h-auto w-full rotate-180 scale-x-[-1] select-none object-contain opacity-90 mix-blend-screen"
        />
      </motion.div>

      {/* 5. CENTRAL POLARIS ARCHITECTURE CORE */}
      <div className="pointer-events-auto relative z-20 mx-auto flex max-w-4xl flex-col items-center justify-center space-y-8 px-4 text-center">
        {/* Top Header Tag */}
        <SectionReveal y={16}>
          <motion.div
            style={{ opacity: pOpacity }}
            className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur-xl"
          >
            Core Architecture
          </motion.div>
        </SectionReveal>

        {/* Headline */}
        <SectionReveal delay={0.08} y={20}>
          <motion.div style={{ opacity: pOpacity }} className="space-y-3">
            <h2 className="text-3xl font-semibold leading-tight tracking-tight text-white sm:text-5xl">
              Built around your syllabus
            </h2>
            <p className="mx-auto max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
              Your notes, textbooks, and course modules share one structured workspace—so every
              answer points back to the exact page you studied.
            </p>
          </motion.div>
        </SectionReveal>

        {/* Central Polaris Star Emblem with Orbital Rings */}
        <motion.div
          style={{
            scale: pScale,
            opacity: pOpacity,
            y: pY,
          }}
          className="relative my-4 flex items-center justify-center"
        >
          {/* Orbital Rings */}
          <div className="pointer-events-none absolute flex aspect-square w-72 animate-[spin_60s_linear_infinite] items-center justify-center rounded-full border border-white/[0.12] sm:w-96 md:w-[440px]">
            <div className="h-[82%] w-[82%] animate-[spin_40s_linear_infinite_reverse] rounded-full border border-dashed border-white/[0.08]" />
            <div className="h-[60%] w-[60%] rounded-full border border-white/[0.1]" />
          </div>

          {/* Floating Polaris Emblem */}
          <div className="pointer-events-auto relative flex aspect-square w-52 items-center justify-center transition-transform duration-500 hover:scale-[1.03] sm:w-64 md:w-80 lg:w-96">
            <Image
              src="/polaris-standalone.png"
              alt="Polaris Emblem"
              fill
              sizes="(max-width: 768px) 256px, (max-width: 1024px) 320px, 384px"
              className="pointer-events-none select-none object-contain drop-shadow-[0_12px_40px_rgba(0,0,0,0.65)]"
              priority
            />
          </div>
        </motion.div>

        {/* Feature Pills */}
        <SectionReveal delay={0.14} y={18}>
          <motion.div
            style={{ opacity: pOpacity }}
            className="flex flex-wrap items-center justify-center gap-2.5 pt-2 text-xs"
          >
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-zinc-200">
              <ShieldCheck className="h-3.5 w-3.5 text-white/75" />
              <span>Page-cited answers</span>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-zinc-200">
              <Compass className="h-3.5 w-3.5 text-white/75" />
              <span>Source verification</span>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-zinc-200">
              <Layers className="h-3.5 w-3.5 text-white/75" />
              <span>Prerequisite mapping</span>
            </div>
          </motion.div>
        </SectionReveal>
      </div>

      {/* 6. Bottom Ambient Fade Out */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-44 bg-gradient-to-t from-black via-black/80 to-transparent" />
    </section>
  );
}

export default DreamyCloudsParallaxSection;
