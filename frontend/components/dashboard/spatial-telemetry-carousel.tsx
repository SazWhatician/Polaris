"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

interface ShowcaseSlide {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  imageSrc: string;
  badge: string;
  objectPosition?: string;
}

const SLIDES: ShowcaseSlide[] = [
  {
    id: "slide-course-library",
    label: "Course Library",
    title: "Grounded Study Search",
    subtitle: "Query lecture slides, textbooks, and notes with page-level citations.",
    imageSrc: "/dashboard-slides/slide-1-scholar.jpg",
    badge: "Cited Answers",
    objectPosition: "object-[50%_20%]",
  },
  {
    id: "slide-topic-structure",
    label: "Topic Map",
    title: "Connected Course Topics",
    subtitle: "Inspect related concepts and prerequisite chapters across courses.",
    imageSrc: "/dashboard-slides/slide-2-connection.jpg",
    badge: "Concept Links",
    objectPosition: "object-[50%_22%]",
  },
  {
    id: "slide-handwritten-ocr",
    label: "Document OCR",
    title: "Handwritten Note Capture",
    subtitle: "Extract clean equations and diagrams from scanned sheets and photos.",
    imageSrc: "/dashboard-slides/slide-3-quill.jpg",
    badge: "PDF & Photo OCR",
    objectPosition: "object-center",
  },
  {
    id: "slide-syllabus-codex",
    label: "Syllabus Breakdown",
    title: "Interactive Module Tree",
    subtitle: "Break course syllabi into modules with curated lecture playlists.",
    imageSrc: "/dashboard-slides/slide-4-vista.jpg",
    badge: "Module Tracker",
    objectPosition: "object-[50%_38%]",
  },
  {
    id: "slide-guided-prep",
    label: "Exam Prep",
    title: "Focused Revision Path",
    subtitle: "Prioritize missing syllabus coverage before midterms and finals.",
    imageSrc: "/dashboard-slides/slide-5-signal.jpg",
    badge: "Gap Analysis",
    objectPosition: "object-[50%_22%]",
  },
];

interface Props {
  totalMb?: number | string;
  className?: string;
}

export function SpatialTelemetryCarousel({ totalMb = 0, className }: Props) {
  const numericMb = typeof totalMb === "string" ? Number.parseFloat(totalMb) : totalMb;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % SLIDES.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [paused]);

  const activeSlide = SLIDES[index] ?? SLIDES[0]!;
  const goPrev = () => setIndex((prev) => (prev - 1 + SLIDES.length) % SLIDES.length);
  const goNext = () => setIndex((prev) => (prev + 1) % SLIDES.length);

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={cn(
        "grid grid-cols-1 overflow-hidden rounded-3xl border border-black/10 bg-zinc-950 text-white shadow-lg dark:border-white/15 sm:grid-cols-12",
        className,
      )}
    >
      {/* Left Artwork Stage: Sized near 1:1 / 4:5 so >= 70% of portrait artworks stay visible */}
      <div className="relative min-h-[300px] w-full overflow-hidden bg-black sm:col-span-7 sm:min-h-[410px]">
        {SLIDES.map((slide, idx) => {
          const isActive = idx === index;
          return (
            <div
              key={slide.id}
              aria-hidden={!isActive}
              className={cn(
                "absolute inset-0 transition-opacity duration-500 ease-out will-change-[opacity]",
                isActive ? "z-10 opacity-100" : "pointer-events-none z-0 opacity-0",
              )}
            >
              <Image
                src={slide.imageSrc}
                alt={slide.title}
                fill
                priority={idx < 2}
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 58vw, 440px"
                className={cn("object-cover", slide.objectPosition || "object-center")}
              />
            </div>
          );
        })}

        {/* Subtle edge vignette only at right/bottom seam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 bg-gradient-to-t from-black/45 via-transparent to-transparent sm:bg-gradient-to-r sm:from-transparent sm:via-transparent sm:to-zinc-950/80"
        />

        <span className="absolute left-3.5 top-3.5 z-20 inline-flex items-center rounded-full border border-white/15 bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white">
          {activeSlide.badge}
        </span>
      </div>

      {/* Right Gallery Caption & Controls Panel */}
      <div className="flex flex-col justify-between gap-4 bg-zinc-950 p-5 sm:col-span-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          {Number.isFinite(numericMb) && numericMb > 0 ? (
            <span className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium tabular-nums text-zinc-200">
              {numericMb.toFixed(1)} MB indexed
            </span>
          ) : (
            <span className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
              Showcase {String(index + 1).padStart(2, "0")} /{" "}
              {String(SLIDES.length).padStart(2, "0")}
            </span>
          )}

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Resume slideshow" : "Pause slideshow"}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white transition-colors hover:bg-white/15"
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          </button>
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            {activeSlide.label}
          </p>
          <h3 className="text-lg font-semibold tracking-tight text-white sm:text-xl">
            {activeSlide.title}
          </h3>
          <p className="text-xs leading-relaxed text-zinc-400">{activeSlide.subtitle}</p>
        </div>

        <div className="space-y-3 border-t border-white/10 pt-3.5">
          <div className="grid grid-cols-5 gap-1.5">
            {SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setIndex(idx)}
                aria-label={`View slide ${s.label}`}
                className={cn(
                  "relative aspect-square w-full overflow-hidden rounded-lg border transition-opacity",
                  idx === index
                    ? "border-white opacity-100 ring-1 ring-white/50"
                    : "border-white/15 opacity-50 hover:opacity-90",
                )}
              >
                <Image src={s.imageSrc} alt={s.label} fill sizes="48px" className="object-cover" />
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] text-zinc-500">
              {paused ? "Paused" : "Auto-advancing"}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous slide"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-white transition-colors hover:bg-white/15"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Next slide"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-white transition-colors hover:bg-white/15"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
