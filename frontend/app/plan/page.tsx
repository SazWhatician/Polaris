"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  GitCompare,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { GapSourcePicker } from "@/components/planner/gap-source-picker";
import { PlanDiffDrawer } from "@/components/planner/plan-diff-drawer";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { HowToUse } from "@/components/ui/how-to-use";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { TelemetryRibbon } from "@/components/ui/telemetry-ribbon";
import {
  exportPlanToIcs,
  getDefaultExamDate,
  getLatestPlan,
  getPlanHistory,
  pollPlannerRun,
  rebalancePlan,
  startPlannerRun,
  toggleBlockCompletion,
  type BlockType,
  type PlanSummary,
  type RevisionPlan,
  type TopicGapInput,
} from "@/lib/api/planner";
import { useAuth } from "@/lib/auth-context";
import { useGsapEntrance } from "@/lib/use-animation-system";
import { cn } from "@/lib/utils";

const WEEKDAYS = [
  { idx: 0, label: "Mon" },
  { idx: 1, label: "Tue" },
  { idx: 2, label: "Wed" },
  { idx: 3, label: "Thu" },
  { idx: 4, label: "Fri" },
  { idx: 5, label: "Sat" },
  { idx: 6, label: "Sun" },
];

const BLOCK_TYPE_STYLES: Record<BlockType, { label: string; classes: string }> = {
  learn: {
    label: "Learn",
    classes: "border-primary/30 bg-primary/10 text-primary",
  },
  review: {
    label: "Review",
    classes: "border-amber-500/30 bg-amber-500/10 text-amber-500",
  },
  mock: {
    label: "Mock",
    classes: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500",
  },
};

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getDaysUntilExam(examDate: string): number {
  const [y = 2026, m = 1, d = 1] = examDate.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)));
}

export default function RevisionPlanPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const containerRef = useGsapEntrance(".gsap-plan", 0.05);

  const [examDate, setExamDate] = useState(() => getDefaultExamDate(14));
  const [dailyHours, setDailyHours] = useState<number>(2.5);
  const [weekendHours, setWeekendHours] = useState<string>("");
  const [restWeekdays, setRestWeekdays] = useState<number[]>([]);
  const [includeSpacedReviews, setIncludeSpacedReviews] = useState<boolean>(true);

  const [selectedSyllabusId, setSelectedSyllabusId] = useState<string | null>(null);
  const [topicGaps, setTopicGaps] = useState<TopicGapInput[]>([]);

  const [plan, setPlan] = useState<RevisionPlan | null>(null);
  const [history, setHistory] = useState<PlanSummary[]>([]);
  const [generating, setGenerating] = useState(false);
  const [rebalancing, setRebalancing] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPollers = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearPollers();
  }, [clearPollers]);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const [latest, hist] = await Promise.all([
          getLatestPlan().catch(() => null),
          getPlanHistory().catch(() => []),
        ]);
        if (cancelled) return;
        if (latest) setPlan(latest);
        setHistory(hist);
      } catch {
        // Fresh account with no plan yet
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleGapSourceChange = useCallback(
    (payload: { syllabusId: string | null; topicGaps: TopicGapInput[] }) => {
      setSelectedSyllabusId(payload.syllabusId);
      setTopicGaps(payload.topicGaps);
    },
    [],
  );

  const toggleRestDay = (weekdayIdx: number) => {
    setRestWeekdays((prev) =>
      prev.includes(weekdayIdx) ? prev.filter((d) => d !== weekdayIdx) : [...prev, weekdayIdx],
    );
  };

  const pollUntilDone = useCallback(
    (threadId: string, hadPriorPlan: boolean, mode: "generate" | "rebalance") => {
      clearPollers();
      const controller = new AbortController();
      abortRef.current = controller;

      const finish = async (nextPlan: RevisionPlan) => {
        clearPollers();
        setPlan(nextPlan);
        setGenerating(false);
        setRebalancing(false);

        const hist = await getPlanHistory().catch(() => []);
        setHistory(hist);

        const label =
          mode === "rebalance"
            ? "Unfinished topics rebalanced!"
            : "Revision plan generated successfully!";
        if (hadPriorPlan || hist.length > 1) {
          toast.success(label, {
            action: {
              label: "View Changes",
              onClick: () => setDiffOpen(true),
            },
          });
        } else {
          toast.success(label);
        }
      };

      pollTimerRef.current = setInterval(async () => {
        try {
          const pollRes = await pollPlannerRun(threadId, controller.signal);
          if (pollRes.status === "done") {
            await finish(pollRes.plan);
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          clearPollers();
          setGenerating(false);
          setRebalancing(false);
          toast.error("Plan generation failed", {
            description: err instanceof Error ? err.message : String(err),
          });
        }
      }, 1500);

      timeoutTimerRef.current = setTimeout(() => {
        clearPollers();
        setGenerating(false);
        setRebalancing(false);
        toast.error("Planner timed out waiting for schedule", {
          description: "Please try again in a few moments.",
        });
      }, 30000);
    },
    [clearPollers],
  );

  const handleGenerate = async () => {
    const hadPrior = plan !== null;
    const parsedWeekend = parseFloat(weekendHours);
    setGenerating(true);

    try {
      const res = await startPlannerRun({
        exam_date: examDate,
        daily_hours: dailyHours,
        weekend_hours:
          Number.isFinite(parsedWeekend) && parsedWeekend > 0 ? parsedWeekend : undefined,
        rest_weekdays: restWeekdays,
        max_block_minutes: 90,
        include_spaced_reviews: includeSpacedReviews,
        syllabus_id: selectedSyllabusId,
        topic_gaps: topicGaps,
      });

      toast.success("Revision plan task started!");
      pollUntilDone(res.thread_id, hadPrior, "generate");
    } catch (err) {
      setGenerating(false);
      toast.error("Plan generation failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleRebalance = async () => {
    if (!plan) return;
    const parsedWeekend = parseFloat(weekendHours);
    setRebalancing(true);

    try {
      const res = await rebalancePlan(plan.plan_id, {
        daily_hours: dailyHours,
        weekend_hours:
          Number.isFinite(parsedWeekend) && parsedWeekend > 0 ? parsedWeekend : undefined,
      });
      toast.info("Rebalancing unfinished study blocks...");
      pollUntilDone(res.thread_id, true, "rebalance");
    } catch (err) {
      setRebalancing(false);
      toast.error("Rebalance failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleToggleBlock = async (blockId: string, nextCompleted: boolean) => {
    if (!plan) return;
    const prevPlan = plan;

    const updatedSchedules = plan.schedules.map((day) => ({
      ...day,
      blocks: day.blocks.map((blk) =>
        blk.block_id === blockId ? { ...blk, completed: nextCompleted } : blk,
      ),
    }));
    const totalMins = updatedSchedules.reduce(
      (sum, d) => sum + d.blocks.reduce((bSum, b) => bSum + b.allocated_minutes, 0),
      0,
    );
    const doneMins = updatedSchedules.reduce(
      (sum, d) =>
        sum + d.blocks.reduce((bSum, b) => bSum + (b.completed ? b.allocated_minutes : 0), 0),
      0,
    );
    const optimisticPct = totalMins > 0 ? Math.round((doneMins / totalMins) * 1000) / 10 : 0.0;

    setPlan({
      ...plan,
      schedules: updatedSchedules,
      completion_percent: optimisticPct,
    });

    try {
      const saved = await toggleBlockCompletion(plan.plan_id, blockId, nextCompleted);
      setPlan(saved);
    } catch (err) {
      setPlan(prevPlan);
      toast.error("Could not update block status", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const hasUnfinishedPastBlocks = useMemo(() => {
    if (!plan) return false;
    const todayIso = getTodayIsoLocal();
    return plan.schedules.some(
      (d) => d.date < todayIso && d.blocks.some((b) => !b.completed && b.block_type === "learn"),
    );
  }, [plan]);

  if (loading || !user) return null;

  const daysUntilExam = plan ? getDaysUntilExam(plan.exam_date) : getDaysUntilExam(examDate);

  return (
    <div className="min-h-screen pb-32 pt-14 text-foreground selection:bg-primary/30 selection:text-foreground sm:pt-16">
      <SiteHeader />
      <main
        ref={containerRef}
        className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6 lg:px-8"
      >
        <div className="gsap-plan">
          <PageHeader
            category="Study Timetable"
            title="Revision Planner"
            description="Prerequisite-aware multi-block scheduler with spaced repetition, one-click rebalance, diffs, and calendar export."
            icon={Calendar}
            badgeText="Schedule Engine"
          />
        </div>

        <HowToUse
          id="plan"
          className="gsap-plan"
          steps={[
            {
              title: "Pick syllabus gaps",
              description:
                "Select a course syllabus or specific missing topics to schedule around.",
            },
            {
              title: "Set exam date & daily hours",
              description: "Enter your target exam horizon, weekday/weekend hours, and rest days.",
            },
            {
              title: "Check off & rebalance",
              description: "Mark blocks done, rebalance missed days, or export directly to .ics.",
            },
          ]}
        />

        {/* Source Topic Gaps Picker */}
        <div className="gsap-plan">
          <GapSourcePicker onChange={handleGapSourceChange} />
        </div>

        {/* Schedule Controls Card */}
        <Card className="gsap-plan bento-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
            <h3 className="text-sm font-semibold text-foreground">Schedule Settings</h3>
            <span className="text-xs text-muted-foreground">
              Constraints, rest days & spaced repetition
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Target Exam Date</label>
              <Input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                data-agent-target="exam-date-input"
                className="h-9 rounded-xl border-border bg-background text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                Weekday Study Hours
              </label>
              <Input
                type="number"
                step="0.5"
                min="0.5"
                max="12"
                value={dailyHours}
                onChange={(e) => setDailyHours(parseFloat(e.target.value) || 1)}
                data-agent-target="daily-hours-input"
                className="h-9 rounded-xl border-border bg-background text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                Weekend Hours (Optional)
              </label>
              <Input
                type="number"
                step="0.5"
                min="0.5"
                max="12"
                placeholder="Same as weekday"
                value={weekendHours}
                onChange={(e) => setWeekendHours(e.target.value)}
                className="h-9 rounded-xl border-border bg-background text-xs text-foreground"
              />
            </div>

            <div className="flex items-end">
              <Button
                onClick={handleGenerate}
                disabled={generating || rebalancing}
                data-agent-target="generate-plan-btn"
                className="h-9 w-full rounded-xl bg-foreground text-xs font-semibold text-background hover:opacity-90"
              >
                {generating ? (
                  <>
                    <Clock className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    <span>Computing Plan...</span>
                  </>
                ) : (
                  <>
                    <Calendar className="mr-1.5 h-3.5 w-3.5" />
                    <span>Generate Schedule</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-muted-foreground">Rest Days:</span>
              {WEEKDAYS.map((wd) => {
                const active = restWeekdays.includes(wd.idx);
                return (
                  <button
                    key={wd.idx}
                    type="button"
                    onClick={() => toggleRestDay(wd.idx)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 font-mono text-[10px] font-bold transition-colors",
                      active
                        ? "border-primary/40 bg-primary/15 text-primary"
                        : "border-border bg-background text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {wd.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setIncludeSpacedReviews((prev) => !prev)}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors",
                includeSpacedReviews
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                  : "border-border bg-background text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-3.5 w-3.5 items-center justify-center rounded border",
                  includeSpacedReviews
                    ? "border-emerald-500 bg-emerald-500 text-background"
                    : "border-border",
                )}
              >
                {includeSpacedReviews && <Check className="h-2.5 w-2.5" />}
              </span>
              <span>Spaced Repetition (+2d/+6d) & Exam Mock</span>
            </button>
          </div>
        </Card>

        {/* Active Study Schedule */}
        <div className="gsap-plan space-y-4">
          {plan ? (
            <>
              {/* Hairline Telemetry Strip */}
              <TelemetryRibbon
                items={[
                  {
                    label: "Total Allocated",
                    value: `${plan.total_hours_allocated}h`,
                    hint: `exam ${plan.exam_date}`,
                    tone: "primary",
                  },
                  {
                    label: "Completion",
                    value: `${Math.round(plan.completion_percent)}%`,
                    hint: `${plan.schedules.reduce((n, d) => n + d.blocks.length, 0)} blocks`,
                    tone: "emerald",
                  },
                  {
                    label: "Days Remaining",
                    value: `${daysUntilExam}d`,
                    hint: plan.parent_plan_id ? "rebalanced" : "active horizon",
                    tone: daysUntilExam <= 7 ? "amber" : "default",
                  },
                ]}
              />

              {/* Action Toolbar & Completion Progress Bar */}
              <Card className="bento-card space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    <span>Active Study Schedule</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={hasUnfinishedPastBlocks ? "default" : "outline"}
                      onClick={handleRebalance}
                      disabled={rebalancing || generating}
                      data-agent-target="rebalance-plan-btn"
                      className={cn(
                        "h-8 rounded-xl text-xs",
                        hasUnfinishedPastBlocks && "bg-amber-500 text-slate-950 hover:bg-amber-400",
                      )}
                    >
                      <RefreshCw
                        className={cn("mr-1.5 h-3.5 w-3.5", rebalancing && "animate-spin")}
                      />
                      <span>Rebalance Unfinished</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDiffOpen(true)}
                      data-agent-target="plan-diff-toggle"
                      className="h-8 rounded-xl text-xs"
                    >
                      <GitCompare className="mr-1.5 h-3.5 w-3.5" />
                      <span>Compare Revisions</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => exportPlanToIcs(plan)}
                      data-agent-target="export-ics-btn"
                      className="h-8 rounded-xl text-xs"
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      <span>Export .ics</span>
                    </Button>
                  </div>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, plan.completion_percent))}%` }}
                  />
                </div>
              </Card>

              {/* Overflow Warning */}
              {plan.unscheduled_topic_ids.length > 0 && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-400">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {plan.unscheduled_topic_ids.length} topic(s) didn&apos;t fit before exam day —
                    increase daily hours or remove rest days.
                  </span>
                </div>
              )}

              {/* Day-by-Day Cards */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {plan.schedules.map((day) => {
                  const allocatedMins = day.blocks.reduce((sum, b) => sum + b.allocated_minutes, 0);
                  const allocatedHrs = Math.round((allocatedMins / 60) * 10) / 10;

                  return (
                    <Card
                      key={day.date}
                      className="bento-card shadow-xs space-y-2.5 rounded-2xl border border-border/80 bg-card/85 p-4 backdrop-blur-xl"
                    >
                      <div className="flex items-center justify-between border-b border-border/40 pb-2">
                        <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-primary">
                          <Calendar className="h-3.5 w-3.5" />
                          <span>{day.date}</span>
                        </div>
                        {day.is_rest_day ? (
                          <span className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                            Rest Day
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {allocatedHrs} / {day.available_hours} hrs
                          </span>
                        )}
                      </div>

                      {day.blocks.length === 0 ? (
                        <p className="py-3 text-center text-[11px] text-muted-foreground">
                          {day.is_rest_day
                            ? "Scheduled rest day — recharge before upcoming sessions."
                            : "No blocks scheduled for this day."}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {day.blocks.map((block) => {
                            const typeBadge =
                              BLOCK_TYPE_STYLES[block.block_type] ?? BLOCK_TYPE_STYLES.learn;
                            return (
                              <div
                                key={block.block_id}
                                className={cn(
                                  "space-y-1.5 rounded-xl border p-2.5 text-xs transition-opacity",
                                  block.completed
                                    ? "border-emerald-500/30 bg-emerald-500/5 opacity-75"
                                    : "border-border/60 bg-muted/40",
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleToggleBlock(block.block_id, !block.completed)
                                    }
                                    className="flex min-w-0 flex-1 items-start gap-2 text-left"
                                  >
                                    <span
                                      className={cn(
                                        "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                                        block.completed
                                          ? "border-emerald-500 bg-emerald-500 text-background"
                                          : "border-border bg-background",
                                      )}
                                    >
                                      {block.completed && <Check className="h-3 w-3" />}
                                    </span>
                                    <span
                                      className={cn(
                                        "text-xs font-bold leading-snug text-foreground",
                                        block.completed && "text-muted-foreground line-through",
                                      )}
                                    >
                                      {block.topic_title}
                                    </span>
                                  </button>

                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <span
                                      className={cn(
                                        "rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase",
                                        typeBadge.classes,
                                      )}
                                    >
                                      {typeBadge.label}
                                    </span>
                                    <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 font-mono text-[9px] font-bold text-primary">
                                      {block.allocated_minutes}m
                                    </span>
                                  </div>
                                </div>

                                {block.notes && (
                                  <p className="pl-6 text-[11px] leading-relaxed text-muted-foreground">
                                    {block.notes}
                                  </p>
                                )}

                                <div className="flex items-center justify-between pl-6 pt-0.5">
                                  <span
                                    className={cn(
                                      "font-mono text-[10px] font-semibold uppercase",
                                      block.priority === "high"
                                        ? "text-rose-400"
                                        : block.priority === "medium"
                                          ? "text-amber-400"
                                          : "text-muted-foreground",
                                    )}
                                  >
                                    {block.priority} priority
                                  </span>

                                  <Link
                                    href={`/chat?q=${encodeURIComponent(block.topic_title)}`}
                                    className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-primary hover:underline"
                                  >
                                    <MessageSquare className="h-3 w-3" />
                                    <span>Study in /chat</span>
                                  </Link>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </>
          ) : (
            <Card className="space-y-2 rounded-2xl border border-border/80 bg-card/60 p-8 text-center text-xs text-muted-foreground">
              <AlertCircle className="mx-auto h-5 w-5 text-muted-foreground" />
              <p>
                No revision plan generated yet. Configure your topics and exam date above, then
                click Generate Schedule.
              </p>
            </Card>
          )}
        </div>
      </main>

      {plan && (
        <PlanDiffDrawer
          currentPlanId={plan.plan_id}
          parentPlanId={plan.parent_plan_id}
          history={history}
          open={diffOpen}
          onClose={() => setDiffOpen(false)}
        />
      )}
    </div>
  );
}
