"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, GitCompare, Loader2, X } from "lucide-react";

import {
  getPlanDiff,
  type DiffChangeType,
  type PlanDiffResponse,
  type PlanSummary,
} from "@/lib/api/planner";
import { cn } from "@/lib/utils";

interface PlanDiffDrawerProps {
  currentPlanId: string;
  parentPlanId?: string | null;
  history: PlanSummary[];
  open: boolean;
  onClose: () => void;
}

const BADGE_STYLES: Record<DiffChangeType, { label: string; classes: string }> = {
  added: {
    label: "Added",
    classes: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500",
  },
  removed: {
    label: "Removed",
    classes: "border-rose-500/30 bg-rose-500/10 text-rose-500",
  },
  rescheduled: {
    label: "Rescheduled",
    classes: "border-amber-500/30 bg-amber-500/10 text-amber-500",
  },
  duration_changed: {
    label: "Duration Changed",
    classes: "border-sky-500/30 bg-sky-500/10 text-sky-500",
  },
};

export function PlanDiffDrawer({
  currentPlanId,
  parentPlanId,
  history,
  open,
  onClose,
}: PlanDiffDrawerProps) {
  const candidates = useMemo(
    () => history.filter((item) => item.plan_id !== currentPlanId),
    [history, currentPlanId],
  );

  const [selectedOldId, setSelectedOldId] = useState<string>("");
  const [diff, setDiff] = useState<PlanDiffResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const preferred =
      (parentPlanId && candidates.find((c) => c.plan_id === parentPlanId)?.plan_id) ||
      candidates[0]?.plan_id ||
      "";
    setSelectedOldId(preferred);
  }, [open, parentPlanId, candidates]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (evt: KeyboardEvent) => {
      if (evt.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !selectedOldId) {
      setDiff(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await getPlanDiff(selectedOldId);
        if (!cancelled) setDiff(res);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to compute schedule diff.");
          setDiff(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, selectedOldId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-background/75 backdrop-blur-sm duration-200 animate-in fade-in"
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-xl flex-col border-l border-border/80 bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/80 bg-muted/20 p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
              <GitCompare className="h-3.5 w-3.5" />
              <span>Semantic Plan Diff</span>
            </div>
            <h3 className="text-base font-bold text-foreground">Compare Revision History</h3>
            <p className="text-xs text-muted-foreground">
              Inspect topics added, removed, rescheduled, or resized against an earlier plan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plan diff drawer"
            className="rounded-xl p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {candidates.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 bg-muted/20 p-6 text-center text-xs text-muted-foreground">
              No previous revision plans found yet. Generate or rebalance a plan to compare changes.
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Baseline Revision
                </label>
                <select
                  value={selectedOldId}
                  onChange={(e) => setSelectedOldId(e.target.value)}
                  className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground"
                >
                  {candidates.map((item) => (
                    <option key={item.plan_id} value={item.plan_id}>
                      {new Date(item.created_at).toLocaleString()} · Exam {item.exam_date} (
                      {item.total_hours_allocated}h · {item.completion_percent}% done)
                    </option>
                  ))}
                </select>
              </div>

              {loading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Computing semantic diff...</span>
                </div>
              ) : error ? (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-400">
                  {error}
                </div>
              ) : diff && diff.diffs.length === 0 ? (
                <div className="rounded-2xl border border-border/80 bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                  No topic-level differences detected between these two revisions.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {diff?.diffs.map((item, idx) => {
                    const badge = BADGE_STYLES[item.change_type];
                    return (
                      <div
                        key={`${item.topic_id}-${idx}`}
                        className="space-y-2 rounded-2xl border border-border/80 bg-muted/20 p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">{item.topic_title}</span>
                          <span
                            className={cn(
                              "shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase",
                              badge.classes,
                            )}
                          >
                            {badge.label}
                          </span>
                        </div>

                        {item.change_type === "rescheduled" && (
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-amber-400">
                            <span>{item.old_dates.join(", ") || item.old_date}</span>
                            <ArrowRight className="h-3 w-3" />
                            <span>{item.new_dates.join(", ") || item.new_date}</span>
                          </div>
                        )}

                        {item.change_type === "duration_changed" && (
                          <div className="flex items-center gap-1.5 font-mono text-[11px] text-sky-400">
                            <span>{item.old_minutes ?? 0}m</span>
                            <ArrowRight className="h-3 w-3" />
                            <span>{item.new_minutes ?? 0}m</span>
                          </div>
                        )}

                        {item.details && (
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {item.details}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
