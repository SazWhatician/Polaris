"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  FileText,
  MessageSquare,
  Target,
  Upload,
  X,
} from "lucide-react";

import {
  type ManualStatus,
  type Topic,
  type TopicCoverage,
  mapCoverageStatusToUi,
} from "@/lib/api/syllabus";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface CoverageInspectorDrawerProps {
  topic: Topic | null;
  coverage: TopicCoverage | null;
  onClose: () => void;
  onToggleManualStatus: (topicId: string, next: ManualStatus) => Promise<void>;
}

export function CoverageInspectorDrawer({
  topic,
  coverage,
  onClose,
  onToggleManualStatus,
}: CoverageInspectorDrawerProps) {
  const [updatingStatus, setUpdatingStatus] = useState<ManualStatus | null>(null);

  useEffect(() => {
    if (!topic) return;
    const handleKey = (evt: KeyboardEvent) => {
      if (evt.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [topic, onClose]);

  if (!topic) return null;

  const manualStatus: ManualStatus = topic.manual_status || "none";
  const uiStatus = mapCoverageStatusToUi(coverage?.status, manualStatus);

  const handleOverride = async (target: ManualStatus) => {
    const next: ManualStatus = manualStatus === target ? "none" : target;
    setUpdatingStatus(target);
    try {
      await onToggleManualStatus(topic.id, next);
    } finally {
      setUpdatingStatus(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-background/75 backdrop-blur-sm duration-200 animate-in fade-in"
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-lg flex-col border-l border-border/80 bg-card shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border/80 bg-muted/20 p-5">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase",
                  uiStatus === "mastered"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                    : uiStatus === "learning"
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-500"
                      : uiStatus === "gap"
                        ? "border-rose-500/30 bg-rose-500/10 text-rose-500"
                        : "border-border bg-muted text-muted-foreground",
                )}
              >
                {uiStatus === "mastered"
                  ? "Mastered"
                  : uiStatus === "learning"
                    ? "In Review"
                    : uiStatus === "gap"
                      ? "Gap Detected"
                      : "Unscanned"}
              </span>

              {manualStatus === "pinned" && (
                <span className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                  Pinned for Exam
                </span>
              )}

              {topic.estimated_hours != null && topic.estimated_hours > 0 && (
                <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {topic.estimated_hours} hrs
                </span>
              )}
            </div>
            <h3 className="text-base font-bold leading-snug text-foreground">{topic.title}</h3>
            {topic.description && (
              <p className="text-xs leading-relaxed text-muted-foreground">{topic.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close coverage inspector"
            className="rounded-xl p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Inspector Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Score Breakdown */}
          <div className="space-y-3 rounded-2xl border border-border/80 bg-muted/20 p-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Score Breakdown
              </span>
              <span className="font-mono text-sm font-bold text-primary">
                {coverage ? `${Math.round(coverage.score)}%` : "Not Scanned"}
              </span>
            </div>

            {coverage ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-border/60 bg-card/80 p-2.5 text-center">
                    <p className="font-mono text-[10px] text-muted-foreground">Combined</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-foreground">
                      {Math.round(coverage.score)}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-card/80 p-2.5 text-center">
                    <p className="font-mono text-[10px] text-muted-foreground">Retrieval</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-foreground">
                      {Math.round(coverage.retrieval_score)}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-card/80 p-2.5 text-center">
                    <p className="font-mono text-[10px] text-muted-foreground">Rubric LLM</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-foreground">
                      {Math.round(coverage.llm_score)}%
                    </p>
                  </div>
                </div>

                {coverage.reason && (
                  <p className="rounded-xl border border-border/50 bg-card/60 p-3 text-xs leading-relaxed text-foreground">
                    {coverage.reason}
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Run a coverage scan on this syllabus to inspect vector retrieval hits, rubric grading
                rationale, and missing concepts.
              </p>
            )}
          </div>

          {/* Missing Concepts Pills */}
          {coverage && coverage.missing_concepts.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-500">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Missing Concepts ({coverage.missing_concepts.length})</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {coverage.missing_concepts.map((concept, idx) => (
                  <Link
                    key={`${concept}-${idx}`}
                    href={`/chat?q=${encodeURIComponent(`Explain ${concept} in the context of ${topic.title}`)}`}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-400 transition-colors hover:border-amber-500/40 hover:bg-amber-500/15 hover:text-amber-300"
                    title={`Study ${concept} in /chat`}
                  >
                    <span>{concept}</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Matched Chunks / Citations */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-primary" />
                Matched Note Citations ({coverage?.matched_chunks.length ?? 0})
              </span>
            </div>

            {!coverage || coverage.matched_chunks.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border/80 bg-muted/20 p-5 text-center text-xs text-muted-foreground">
                {coverage
                  ? "No indexed study notes met the similarity threshold for this topic."
                  : "Citations appear here after running a coverage scan."}
              </div>
            ) : (
              <div className="space-y-2.5">
                {coverage.matched_chunks.map((chunk, idx) => (
                  <div
                    key={`${chunk.document_id}-${chunk.page_number}-${idx}`}
                    className="space-y-1.5 rounded-2xl border border-border/70 bg-muted/20 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-semibold text-foreground">
                        {chunk.document_name}
                      </span>
                      <div className="flex shrink-0 items-center gap-2 font-mono text-[10px]">
                        <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                          p. {chunk.page_number}
                        </span>
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-bold text-primary">
                          {Math.round(chunk.score * 100)}%
                        </span>
                      </div>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">{chunk.snippet}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Manual Overrides */}
          <div className="space-y-2.5 rounded-2xl border border-border/80 bg-muted/15 p-4">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Manual Overrides
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={manualStatus === "mastered" ? "default" : "outline"}
                disabled={updatingStatus !== null}
                onClick={() => void handleOverride("mastered")}
                className={cn(
                  "gap-1.5 rounded-xl text-xs font-semibold",
                  manualStatus === "mastered" &&
                    "bg-emerald-600 text-white hover:bg-emerald-600/90",
                )}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Mark Mastered (Offline/Textbook)</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={manualStatus === "pinned" ? "default" : "outline"}
                disabled={updatingStatus !== null}
                onClick={() => void handleOverride("pinned")}
                className="gap-1.5 rounded-xl text-xs font-semibold"
              >
                <Bookmark className="h-3.5 w-3.5" />
                <span>Pin for Exam</span>
              </Button>
            </div>
          </div>

          {/* Deep Links */}
          <div className="space-y-2 border-t border-border/60 pt-4">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Next Study Actions
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Link
                href={`/chat?q=${encodeURIComponent(topic.title)}`}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-muted/40 px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
              >
                <MessageSquare className="h-3.5 w-3.5 text-primary" />
                <span>Study in /chat</span>
              </Link>
              <Link
                href={`/gaps?topic=${encodeURIComponent(topic.id)}`}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-muted/40 px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
              >
                <Target className="h-3.5 w-3.5 text-amber-500" />
                <span>Analyze in /gaps</span>
              </Link>
              <Link
                href="/ingest"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-muted/40 px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
              >
                <Upload className="h-3.5 w-3.5 text-emerald-500" />
                <span>Upload Missing Notes</span>
              </Link>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
