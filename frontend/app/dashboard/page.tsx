"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  FileText,
  Clock,
  MessageSquare,
  ArrowUpRight,
  Database,
  Activity,
  BookOpen,
  Calendar,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";

import { SiteHeader } from "@/components/site-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { HowToUse } from "@/components/ui/how-to-use";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth-context";
import { listDocuments, type DocumentResponse } from "@/lib/api/documents";
import { useGsapEntrance } from "@/lib/use-animation-system";
import { cn } from "@/lib/utils";
import { SpatialTelemetryCarousel } from "@/components/dashboard/spatial-telemetry-carousel";

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [docs, setDocs] = useState<DocumentResponse[]>([]);
  const [fetching, setFetching] = useState(true);

  const containerRef = useGsapEntrance(".gsap-dash", 0.04);

  useEffect(() => {
    router.prefetch("/chat");
    router.prefetch("/pathfinder");
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const loadDocs = async () => {
    try {
      const items = await listDocuments();
      setDocs(items);
    } catch (e) {
      toast.error("Failed to load documents", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    loadDocs();
  }, [user]);

  const totalDocs = docs.length;
  const processedDocs = docs.filter(
    (d) => d.status === "ocr_complete" || d.status === "indexed",
  ).length;
  const totalPages = docs.reduce((acc, d) => acc + (d.page_count || 0), 0);
  const totalBytes = docs.reduce((acc, d) => acc + (d.size_bytes || 0), 0);
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);

  if (loading || !user) return null;

  return (
    <div className="relative min-h-screen overflow-x-hidden pb-28 pt-14 text-foreground selection:bg-primary/20 selection:text-foreground sm:pt-16">
      <SiteHeader />

      <main
        ref={containerRef}
        className="relative z-10 mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6 lg:px-8"
      >
        <div className="gsap-dash flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
          <div className="space-y-1">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Workspace Home / {totalDocs} files · {totalPages} pages
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Welcome back, {user.displayName || "Scholar"}
            </h1>
          </div>
          <ThemeToggle />
        </div>

        <HowToUse
          id="dashboard"
          className="gsap-dash"
          steps={[
            {
              title: "Upload your materials",
              description: "Start in Ingest to add PDFs, slides, or photos of handwritten notes.",
            },
            {
              title: "Map syllabus & gaps",
              description: "Add a course syllabus to scan note coverage and prioritize weak units.",
            },
            {
              title: "Study & switch themes",
              description: "Use RAG Chat, Planner, and Commons—or pick any of 5 themes above.",
            },
          ]}
        />

        {/* Row 1: Visual Image Slider + Workspace Overview */}
        <div className="gsap-dash grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <SpatialTelemetryCarousel
              totalMb={totalMb}
              className="h-full min-h-[380px] lg:min-h-[430px]"
            />
          </div>

          <div className="flex flex-col justify-between space-y-6 rounded-2xl border border-border bg-card/90 p-6 shadow-sm sm:p-8 lg:col-span-5">
            <div className="space-y-3">
              <span className="inline-flex w-fit items-center rounded-md border border-border bg-muted/60 px-2.5 py-1 text-xs font-medium text-muted-foreground">
                Polaris Workspace
              </span>

              <h1 className="text-balance text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl">
                Study Workspace
              </h1>

              <p className="max-w-md text-xs leading-relaxed text-muted-foreground sm:text-sm">
                Welcome back,{" "}
                <span className="font-medium text-foreground">{user.displayName || "Scholar"}</span>
                . Your uploaded course notes, syllabi, and study tools are ready.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button
                onClick={() => router.push("/ingest")}
                className="h-9 gap-2 rounded-xl bg-foreground px-4 text-xs font-semibold text-background hover:opacity-90"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                <span>Ingest Notes</span>
              </Button>

              <Button
                onClick={() => router.push("/chat")}
                variant="outline"
                className="h-9 gap-2 rounded-xl border-border px-4 text-xs font-medium hover:bg-muted"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Study Chat</span>
              </Button>

              <Button
                onClick={() => router.push("/community")}
                variant="ghost"
                className="h-9 gap-1 rounded-xl px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                <span>Community</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Row 2: Workspace Bento Grid */}
        <div className="gsap-dash space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Workspace Tools
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-12">
            {/* Ingested Course Files Summary */}
            <div className="bento-card flex flex-col justify-between space-y-4 p-5 md:col-span-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">Ingested Files</span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-muted/60 text-muted-foreground">
                  <FileText className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tabular-nums tracking-tight text-foreground">
                    {totalDocs}
                  </span>
                  <span className="text-xs font-medium text-emerald-500">
                    {processedDocs} indexed
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {totalPages} pages · {totalMb} MB
                  </span>
                  <Link href="/ingest" className="font-medium text-foreground hover:underline">
                    Studio →
                  </Link>
                </div>
              </div>
            </div>

            {/* Course Ingestion */}
            <Link
              href="/ingest"
              className="bento-card group flex flex-col justify-between space-y-4 p-5 md:col-span-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
                  <UploadCloud className="h-4 w-4" />
                </div>
                <Badge
                  variant="outline"
                  className="rounded-md border-border text-[11px] font-medium"
                >
                  Ingestion
                </Badge>
              </div>
              <div>
                <h3 className="flex items-center justify-between text-sm font-semibold text-foreground sm:text-base">
                  <span>Course Ingestion</span>
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Upload lecture PDFs, slides, and notes to index text for instant search.
                </p>
              </div>
            </Link>

            {/* Study Chat */}
            <Link
              href="/chat"
              className="bento-card group flex flex-col justify-between space-y-4 p-5 md:col-span-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
                  <MessageSquare className="h-4 w-4" />
                </div>
                <Badge
                  variant="outline"
                  className="rounded-md border-border text-[11px] font-medium"
                >
                  Cited Chat
                </Badge>
              </div>
              <div>
                <h3 className="flex items-center justify-between text-sm font-semibold text-foreground sm:text-base">
                  <span>Study Chat</span>
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Ask questions across your uploaded materials with page-level citations.
                </p>
              </div>
            </Link>

            {/* Syllabus Explorer */}
            <Link
              href="/syllabus"
              className="bento-card group flex flex-col justify-between space-y-3 p-5 md:col-span-6"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
                  <BookOpen className="h-4 w-4" />
                </div>
                <Badge
                  variant="outline"
                  className="rounded-md border-border text-[11px] font-medium"
                >
                  Curriculum
                </Badge>
              </div>
              <div>
                <h3 className="flex items-center justify-between text-sm font-semibold text-foreground sm:text-base">
                  <span>Syllabus Explorer</span>
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Organize course modules and subtopics with lecture recommendations.
                </p>
              </div>
            </Link>

            {/* Revision Timetable */}
            <Link
              href="/plan"
              className="bento-card group flex flex-col justify-between space-y-3 p-5 md:col-span-6"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
                  <Calendar className="h-4 w-4" />
                </div>
                <Badge
                  variant="outline"
                  className="rounded-md border-border text-[11px] font-medium"
                >
                  Schedule
                </Badge>
              </div>
              <div>
                <h3 className="flex items-center justify-between text-sm font-semibold text-foreground sm:text-base">
                  <span>Revision Timetable</span>
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Build daily study blocks and track exam prep sessions ahead of deadlines.
                </p>
              </div>
            </Link>
          </div>
        </div>

        {/* Row 3: Recent Documents + Study Status */}
        <div className="gsap-dash grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="bento-card space-y-4 p-5 sm:p-6 lg:col-span-7">
            <div className="flex items-center justify-between border-b border-border pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-muted/60 text-foreground">
                  <Database className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Recent Course Files</h3>
                  <p className="text-xs text-muted-foreground">
                    Uploaded documents in your workspace
                  </p>
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push("/ingest")}
                className="h-8 gap-1 rounded-xl border-border text-xs font-medium hover:bg-muted"
              >
                <span>Open Studio</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </div>

            {fetching ? (
              <div className="flex items-center justify-center gap-2 p-8 text-center text-xs text-muted-foreground">
                <Clock className="h-4 w-4 animate-spin" />
                <span>Loading indexed documents...</span>
              </div>
            ) : docs.length === 0 ? (
              <div className="space-y-3 p-8 text-center text-xs text-muted-foreground">
                <FileText className="mx-auto h-7 w-7 text-muted-foreground/50" />
                <p>No documents uploaded yet. Upload notes to start searching.</p>
                <Button
                  onClick={() => router.push("/ingest")}
                  size="sm"
                  className="gap-1.5 rounded-xl bg-foreground text-xs font-semibold text-background hover:opacity-90"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>Upload Files</span>
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {docs.slice(0, 4).map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/50 p-3 transition-colors hover:border-foreground/20"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-foreground">{d.filename}</p>
                        <p className="text-[11px] tabular-nums text-muted-foreground">
                          {((d.size_bytes || 0) / (1024 * 1024)).toFixed(2)} MB ·{" "}
                          {d.page_count || 1} pages
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          "rounded-md border px-2 py-0.5 text-[11px] font-medium",
                          d.status === "ocr_complete"
                            ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-500"
                            : "border-border bg-muted text-muted-foreground",
                        )}
                      >
                        {d.status === "ocr_complete" ? "Ready" : d.status}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          router.push(
                            `/chat?q=Explain%20key%20concepts%20from%20${encodeURIComponent(d.filename)}`,
                          )
                        }
                        className="h-7 px-2 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        Ask RAG
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bento-card flex flex-col justify-between space-y-4 p-5 sm:p-6 lg:col-span-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-3.5">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-muted-foreground" />
                  <h3 className="text-sm font-semibold text-foreground">Study Overview</h3>
                </div>
                <Badge variant="outline" className="rounded-md border-border text-[11px]">
                  Synced
                </Badge>
              </div>

              <div className="space-y-1.5 rounded-xl border border-border bg-background/50 p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">Next Exam Target</span>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    24 days left
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Review missing syllabus topics and recent course notes ahead of exams.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push("/twin")}
                className="h-9 w-full rounded-xl border-border text-xs font-medium hover:bg-muted"
              >
                Inspect Twin
              </Button>
              <Button
                onClick={() => router.push("/plan")}
                size="sm"
                className="h-9 w-full rounded-xl bg-foreground text-xs font-semibold text-background hover:opacity-90"
              >
                View Timetable
              </Button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
