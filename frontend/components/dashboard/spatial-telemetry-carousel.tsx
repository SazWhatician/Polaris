"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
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
    objectPosition: "object-[50%_22%]",
  },
  {
    id: "slide-topic-structure",
    label: "Topic Map",
    title: "Connected Course Topics",
    subtitle: "Inspect related concepts and prerequisite chapters across courses.",
    imageSrc: "/dashboard-slides/slide-2-connection.jpg",
    badge: "Concept Links",
    objectPosition: "object-[50%_25%]",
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
    objectPosition: "object-[50%_40%]",
  },
  {
    id: "slide-guided-prep",
    label: "Exam Prep",
    title: "Focused Revision Path",
    subtitle: "Prioritize missing syllabus coverage before midterms and finals.",
    imageSrc: "/dashboard-slides/slide-5-signal.jpg",
    badge: "Gap Analysis",
    objectPosition: "object-[50%_25%]",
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
    }, 4500);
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
        "group relative flex min-h-[260px] flex-col justify-between overflow-hidden rounded-3xl border border-black/10 bg-zinc-950 text-white shadow-lg dark:border-white/15",
        className,
      )}
    >
      {/* Prominent Full-Bleed Slide Image */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeSlide.id}
          initial={{ opacity: 0.35, scale: 1.03 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0.35 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-0 z-0"
        >
          <Image
            src={activeSlide.imageSrc}
            alt={activeSlide.title}
            fill
            priority
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 35vw"
            className={cn(
              "object-cover transition-transform duration-700 group-hover:scale-105",
              activeSlide.objectPosition || "object-center",
            )}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/20" />
        </motion.div>
      </AnimatePresence>

      {/* Top Controls & Badge Bar */}
      <div className="relative z-10 flex items-center justify-between gap-2 p-4">
        <span className="inline-flex items-center rounded-full border border-white/20 bg-black/50 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md">
          {activeSlide.badge}
        </span>

        <div className="flex items-center gap-1.5">
          {Number.isFinite(numericMb) && numericMb > 0 && (
            <span className="rounded-full border border-white/20 bg-black/50 px-2.5 py-1 text-[11px] font-medium tabular-nums backdrop-blur-md">
              {numericMb.toFixed(1)} MB
            </span>
          )}
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Resume slideshow" : "Pause slideshow"}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-white/20"
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          </button>
        </div>
      </div>

      {/* Bottom Caption + Thumbnail Switcher */}
      <div className="relative z-10 space-y-3 p-4 pt-10">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-300">
            {activeSlide.label}
          </p>
          <h3 className="mt-0.5 text-lg font-bold tracking-tight text-white">
            {activeSlide.title}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-200/90">
            {activeSlide.subtitle}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2">
          {/* Interactive Image Strip */}
          <div className="flex items-center gap-1.5">
            {SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setIndex(idx)}
                aria-label={`View slide ${s.label}`}
                className={cn(
                  "relative h-7 w-10 overflow-hidden rounded-lg border transition-all",
                  idx === index
                    ? "scale-105 border-white ring-2 ring-white/40"
                    : "border-white/25 opacity-60 hover:opacity-100",
                )}
              >
                <Image src={s.imageSrc} alt={s.label} fill sizes="40px" className="object-cover" />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous slide"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-white/20"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next slide"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-white/20"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
