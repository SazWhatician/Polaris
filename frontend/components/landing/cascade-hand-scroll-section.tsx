"use client";

import React, { useEffect, useRef } from "react";
import Image from "next/image";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { CheckCircle2, Smartphone } from "lucide-react";
import { SectionReveal } from "./reveal";

export function CascadeHandScrollSection() {
  const triggerRef = useRef<HTMLDivElement>(null);
  const cascadeRef = useRef<HTMLDivElement>(null);
  const handContainerRef = useRef<HTMLDivElement>(null);
  const wallGlowRef = useRef<HTMLDivElement>(null);
  const badgeRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Guarantee video playback
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.play().catch(() => {
        // Autoplay policy fallback
      });
    }
  }, []);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);

    const triggerEl = triggerRef.current;
    const cascadeEl = cascadeRef.current;
    const handEl = handContainerRef.current;
    const wallGlowEl = wallGlowRef.current;
    const badgeEl = badgeRef.current;

    if (!triggerEl || !handEl) return;

    // Create GSAP ScrollTrigger Timeline with native pinSpacing
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: triggerEl,
          start: "top top",
          end: "+=200%",
          pin: true,
          pinSpacing: true,
          scrub: 0.6,
          anticipatePin: 1,
          invalidateOnRefresh: true,
          onUpdate: (self) => {
            // Trigger wall impact pulse when reaching bottom
            if (self.progress > 0.88) {
              if (wallGlowEl) {
                gsap.to(wallGlowEl, { opacity: 1, duration: 0.25, overwrite: "auto" });
              }
              if (badgeEl) {
                gsap.to(badgeEl, { opacity: 1, scale: 1, duration: 0.25, overwrite: "auto" });
              }
            } else {
              if (wallGlowEl) {
                gsap.to(wallGlowEl, { opacity: 0, duration: 0.25, overwrite: "auto" });
              }
              if (badgeEl) {
                gsap.to(badgeEl, { opacity: 0, scale: 0.9, duration: 0.25, overwrite: "auto" });
              }
            }
          },
        },
      });

      // 1. Cascade background parallax scaling (smooth, no rotation)
      if (cascadeEl) {
        tl.fromTo(
          cascadeEl,
          { scale: 1.04, y: -20, opacity: 0.88, force3D: true },
          { scale: 1.0, y: 20, opacity: 1, ease: "none", force3D: true },
          0,
        );
      }

      // 2. Keep the oversized hand anchored past the bottom edge and glide it downward on scroll
      const isCompact = () => window.innerWidth < 640;
      tl.fromTo(
        handEl,
        {
          y: () => Math.round(window.innerHeight * (isCompact() ? 0.08 : 0.14)),
          scale: 1.0,
          rotation: 0,
          rotationZ: 0,
          rotationX: 0,
          force3D: true,
        },
        {
          y: () => Math.round(window.innerHeight * (isCompact() ? 0.28 : 0.36)),
          scale: 0.98,
          rotation: 0,
          rotationZ: 0,
          rotationX: 0,
          ease: "power1.inOut",
          force3D: true,
        },
        0,
      );
    }, triggerRef);

    // Pause background video when off-screen to conserve GPU memory
    const videoEl = videoRef.current;
    const videoObserver = new IntersectionObserver(
      ([entry]) => {
        if (!videoEl) return;
        if (entry?.isIntersecting) {
          videoEl.play().catch(() => {});
        } else {
          videoEl.pause();
        }
      },
      { rootMargin: "250px" },
    );
    if (triggerEl) videoObserver.observe(triggerEl);

    return () => {
      videoObserver.disconnect();
      ctx.revert();
    };
  }, []);

  return (
    <section
      ref={triggerRef}
      id="cascade-section"
      data-testid="cascade-hand-scroll-section"
      className="relative z-10 flex h-screen min-h-screen w-full select-none flex-col items-center justify-between overflow-hidden bg-black text-white"
    >
      {/* Top & bottom obsidian dissolves blending smoothly with adjacent sections */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-30 h-28 bg-gradient-to-b from-black via-black/75 to-transparent sm:h-40"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[25] h-40 bg-gradient-to-t from-black via-black/80 to-transparent sm:h-52"
        aria-hidden="true"
      />

      {/* 1. Fullscreen Cascade Phone Background (Spanning Entire Screen Width) */}
      <div
        ref={cascadeRef}
        className="pointer-events-none absolute inset-0 z-0 flex h-full w-full items-center justify-center overflow-hidden will-change-transform"
      >
        {/* Ambient Lighting */}
        <div className="bg-radial pointer-events-none absolute inset-0 z-10 from-primary/15 via-transparent to-black" />

        {/* Full Cover Image covering 100% width and height */}
        <div className="relative h-full min-h-screen w-full min-w-full">
          <Image
            src="/cascade.png"
            alt="Multi-Device Cascade Grid"
            fill
            priority
            sizes="100vw"
            className="h-full w-full scale-100 object-cover object-center opacity-90"
          />
        </div>

        {/* Vignette Overlay */}
        <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-t from-black via-transparent to-black/80" />
      </div>

      {/* 2. Top Header Text */}
      <SectionReveal
        y={18}
        className="pointer-events-none relative z-40 max-w-3xl space-y-2.5 px-4 pt-14 text-center sm:pt-16"
      >
        <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur-xl">
          <Smartphone className="h-3.5 w-3.5 text-white/75" />
          <span>Multi-device workspace</span>
        </div>

        <h2 className="text-2xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
          Study across every screen
        </h2>
      </SectionReveal>

      {/* 3. Full Hand + Video Composite anchored below the bottom edge so the PNG base never shows */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center overflow-visible">
        <div
          ref={handContainerRef}
          className="relative flex origin-bottom items-end justify-center will-change-transform"
        >
          {/* Ambient depth shadow behind phone */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-12 bottom-6 top-4 -z-10 bg-[radial-gradient(ellipse_at_45%_36%,rgba(0,0,0,0.85)_0%,transparent_68%)]"
          />

          {/* Oversized viewport-locked container (1024x1536 = 2:3 aspect ratio) */}
          <div className="relative aspect-[1024/1536] w-[min(110vw,64dvh)] max-w-[740px] drop-shadow-[0_32px_70px_rgba(0,0,0,0.95)]">
            {/* LAYER 1 (UNDERNEATH): Video aligned inside bezel with proportional corner radius */}
            <div
              className="absolute z-0 overflow-hidden bg-black shadow-inner"
              style={{
                top: "2.73%",
                left: "27.15%",
                width: "34.67%",
                height: "49.61%",
                borderRadius: "15% / 7.2%",
              }}
            >
              <video
                ref={videoRef}
                src="/login-video.mp4"
                autoPlay
                loop
                muted
                playsInline
                className="pointer-events-none h-full w-full select-none object-cover"
              />

              {/* Glass sheen highlight */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.08] to-transparent" />
            </div>

            {/* LAYER 2 (SECOND LAYER - ON TOP): ActualHand.png Overlay with transparent screen window */}
            <Image
              src="/ActualHand.png"
              alt="3D Hand Scroll"
              fill
              priority
              sizes="(max-width: 640px) 110vw, 740px"
              className="pointer-events-none relative z-10 object-contain object-bottom"
            />
          </div>
        </div>
      </div>

      {/* 4. Bottom Solid Wall Indicator & Dock Settle Bar */}
      <div className="pointer-events-none relative z-40 mt-auto flex w-full max-w-5xl flex-col items-center gap-3 px-6 pb-8">
        {/* Wall Hit Impact Flare */}
        <div
          ref={wallGlowRef}
          className="h-[2px] w-full bg-gradient-to-r from-transparent via-primary to-transparent opacity-0 shadow-[0_0_20px_rgba(99,102,241,0.8)] transition-opacity duration-300"
        />

        <div
          ref={badgeRef}
          className="flex scale-90 items-center gap-2 rounded-full border border-white/15 bg-zinc-950/90 px-3.5 py-1 text-[11px] font-medium text-white/90 opacity-0 shadow-xl transition-all duration-300"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>Synced across desktop and mobile</span>
        </div>

        <div className="flex w-full items-center justify-between border-t border-white/[0.08] pt-3 text-[11px] text-white/45">
          <span>Scroll timeline</span>
          <span className="hidden sm:inline">Unified study history</span>
          <span>Polaris Workspace</span>
        </div>
      </div>
    </section>
  );
}
