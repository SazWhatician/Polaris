"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code,
  Compass,
  ExternalLink,
  FileText,
  History,
  MessageSquare,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Terminal,
  Youtube,
} from "lucide-react";
import { toast } from "sonner";

import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { HowToUse } from "@/components/ui/how-to-use";
import { PageHeader } from "@/components/ui/page-header";
import { TelemetryRibbon } from "@/components/ui/telemetry-ribbon";
import {
  analyzeCareerPath,
  askPathfinderAgent,
  fetchCareerGoals,
  fetchPathfinderState,
  updatePathfinderProgress,
  type CareerGoal,
  type CareerPlan,
  type PathfinderAskResponse,
  type SkillGap,
} from "@/lib/api/pathfinder";
import { quickDiscoverResources, type ResourceItem } from "@/lib/api/resources";
import { useAuth } from "@/lib/auth-context";
import { useGsapEntrance } from "@/lib/use-animation-system";
import { cn } from "@/lib/utils";

type Mode = "preset" | "custom";
type SkillFilter = "all" | "missing" | "weak" | "ready";

interface FollowUpEntry {
  id: string;
  question: string;
  response: PathfinderAskResponse;
}

const STARTER_QUESTIONS = [
  "What should I study first this week?",
  "Which portfolio project gives the highest ROI?",
  "How do I close my missing core skills fastest?",
];

export default function PathfinderPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("preset");
  const [goals, setGoals] = useState<CareerGoal[]>([]);
  const [loadingGoals, setLoadingGoals] = useState(true);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);

  const [customRole, setCustomRole] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [useRag, setUseRag] = useState(true);

  const [plan, setPlan] = useState<CareerPlan | null>(null);
  const [history, setHistory] = useState<CareerPlan[]>([]);
  const [analyzing, setAnalyzing] = useState(false);

  const [skillFilter, setSkillFilter] = useState<SkillFilter>("all");
  const [traceOpen, setTraceOpen] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Inline video discovery per skill
  const [expandedSkill, setExpandedSkill] = useState<string | null>(null);
  const [skillResources, setSkillResources] = useState<Record<string, ResourceItem[]>>({});
  const [loadingSkillRes, setLoadingSkillRes] = useState<string | null>(null);

  // Grounded follow-up Q&A
  const [askInput, setAskInput] = useState("");
  const [asking, setAsking] = useState(false);
  const [followUps, setFollowUps] = useState<FollowUpEntry[]>([]);

  const containerRef = useGsapEntrance(".gsap-pathfinder", 0.04);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const loadBootstrap = useCallback(async () => {
    setLoadingGoals(true);
    try {
      const [goalItems, state] = await Promise.all([
        fetchCareerGoals(),
        fetchPathfinderState().catch(() => ({ latest_plan: null, history: [] })),
      ]);
      setGoals(goalItems);
      setHistory(state.history || []);
      if (state.latest_plan) {
        setPlan(state.latest_plan);
        setSelectedGoalId(state.latest_plan.career_goal.id);
      } else if (goalItems[0]) {
        setSelectedGoalId(goalItems[0].id);
      }
    } catch (err) {
      toast.error("Failed to load Pathfinder", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoadingGoals(false);
    }
  }, []);

  useEffect(() => {
    if (user) void loadBootstrap();
  }, [user, loadBootstrap]);

  const handleAnalyzePreset = async (goalId?: string) => {
    const targetId = goalId || selectedGoalId;
    if (!targetId) return;

    setAnalyzing(true);
    setFollowUps([]);
    setExpandedSkill(null);
    try {
      const result = await analyzeCareerPath({ career_goal_id: targetId, use_rag: useRag });
      setPlan(result);
      setHistory((prev) =>
        [result, ...prev.filter((p) => p.plan_id !== result.plan_id)].slice(0, 5),
      );
      toast.success(`Analyzed ${result.career_goal.title}`);
    } catch (err) {
      toast.error("Analysis failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAnalyzeCustom = async (e?: FormEvent) => {
    e?.preventDefault();
    const role = customRole.trim();
    const jd = jobDescription.trim();
    if (!role && !jd) {
      toast.error("Enter a target role or paste a job description.");
      return;
    }

    setAnalyzing(true);
    setFollowUps([]);
    setExpandedSkill(null);
    try {
      const result = await analyzeCareerPath({
        custom_role: role || undefined,
        job_description: jd || undefined,
        use_rag: useRag,
      });
      setPlan(result);
      setHistory((prev) =>
        [result, ...prev.filter((p) => p.plan_id !== result.plan_id)].slice(0, 5),
      );
      toast.success(`Built custom roadmap for ${result.career_goal.title}`);
    } catch (err) {
      toast.error("Custom analysis failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleSkillDone = async (sg: SkillGap) => {
    if (!plan) return;
    const key = `skill:${sg.skill}`;
    setBusyKey(key);
    try {
      const updated = await updatePathfinderProgress({
        plan_id: plan.plan_id,
        skill: sg.skill,
        completed: !sg.completed,
      });
      setPlan(updated);
      setHistory((prev) => prev.map((p) => (p.plan_id === updated.plan_id ? updated : p)));
    } catch (err) {
      toast.error("Could not update progress", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const toggleProjectDone = async (title: string, completed: boolean) => {
    if (!plan) return;
    const key = `proj:${title}`;
    setBusyKey(key);
    try {
      const updated = await updatePathfinderProgress({
        plan_id: plan.plan_id,
        project_title: title,
        completed: !completed,
      });
      setPlan(updated);
      setHistory((prev) => prev.map((p) => (p.plan_id === updated.plan_id ? updated : p)));
    } catch (err) {
      toast.error("Could not update project", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleResources = async (skill: string) => {
    if (expandedSkill === skill) {
      setExpandedSkill(null);
      return;
    }
    setExpandedSkill(skill);
    if (skillResources[skill]) return;

    setLoadingSkillRes(skill);
    try {
      const res = await quickDiscoverResources(skill);
      setSkillResources((prev) => ({ ...prev, [skill]: res.resources.slice(0, 3) }));
    } catch (err) {
      toast.error("Resource lookup failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoadingSkillRes(null);
    }
  };

  const handleAsk = async (questionText?: string) => {
    const q = (questionText ?? askInput).trim();
    if (!q || !plan || asking) return;
    setAsking(true);
    try {
      const response = await askPathfinderAgent(q, plan.plan_id);
      setFollowUps((prev) => [{ id: `${Date.now()}`, question: q, response }, ...prev.slice(0, 4)]);
      setAskInput("");
    } catch (err) {
      toast.error("Could not answer question", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAsking(false);
    }
  };

  const filteredSkills = useMemo(() => {
    if (!plan) return [];
    const items = plan.skill_gaps;
    if (skillFilter === "all") return items;
    if (skillFilter === "ready") return items.filter((s) => s.completed || s.status === "ready");
    if (skillFilter === "weak") return items.filter((s) => !s.completed && s.status === "weak");
    return items.filter((s) => !s.completed && s.status === "missing");
  }, [plan, skillFilter]);

  const counts = useMemo(() => {
    if (!plan) return { total: 0, ready: 0, weak: 0, missing: 0 };
    const ready = plan.skill_gaps.filter((s) => s.completed || s.status === "ready").length;
    const weak = plan.skill_gaps.filter((s) => !s.completed && s.status === "weak").length;
    const missing = plan.skill_gaps.filter((s) => !s.completed && s.status === "missing").length;
    return { total: plan.skill_gaps.length, ready, weak, missing };
  }, [plan]);

  if (loading || !user) return null;

  return (
    <div className="min-h-screen pb-32 pt-14 text-foreground selection:bg-primary/25 selection:text-foreground sm:pt-16">
      <SiteHeader />

      <main
        ref={containerRef}
        className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6 lg:px-8"
      >
        {/* Editorial Masthead */}
        <div className="gsap-pathfinder">
          <PageHeader
            category="Agentic Career Pathfinder"
            title="Skill Matrix & Pathfinder"
            description="Evidence-backed LangGraph agent that audits your notes, syllabus, graph, and twin against any preset track or pasted job description."
            icon={Compass}
            badgeText={plan?.used_llm ? "AI-Grounded" : "Multi-Tool Agent"}
          />
        </div>

        <HowToUse
          id="pathfinder"
          className="gsap-pathfinder"
          steps={[
            {
              title: "Pick a role or paste a real JD",
              description:
                "Choose a preset engineering track or switch to Custom Role / JD Paste to decompose any internship listing.",
            },
            {
              title: "Inspect evidence & agent trace",
              description:
                "Every skill score cites your notes, syllabus coverage, graph nodes, or twin — expand the trace to see self-verification retries.",
            },
            {
              title: "Close gaps directly",
              description:
                "Check off mastered skills, fetch curated lectures inline, jump to RAG Chat, or ask the Pathfinder Agent what to do next.",
            },
          ]}
        />

        {/* Target Input Panel (Presets vs Custom Role / JD) */}
        <section className="gsap-pathfinder space-y-3 rounded-xl border border-border/70 bg-card/35 p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-3 border-b border-border/60 pb-3 sm:flex-row sm:items-center">
            <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-border/70 bg-muted/40 p-1">
              <button
                type="button"
                onClick={() => setMode("preset")}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  mode === "preset"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Preset Tracks
              </button>
              <button
                type="button"
                onClick={() => setMode("custom")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  mode === "custom"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Custom Role / Paste JD</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 font-mono text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={useRag}
                  onChange={(e) => setUseRag(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border accent-primary"
                />
                <span>Search uploaded notes (RAG)</span>
              </label>

              {history.length > 1 && (
                <div className="inline-flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5 text-muted-foreground" />
                  <select
                    aria-label="Recent Pathfinder analyses"
                    value={plan?.plan_id || ""}
                    onChange={(e) => {
                      const picked = history.find((h) => h.plan_id === e.target.value);
                      if (picked) {
                        setPlan(picked);
                        setFollowUps([]);
                        setExpandedSkill(null);
                      }
                    }}
                    className="rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-foreground focus:outline-none"
                  >
                    {history.map((h) => (
                      <option key={h.plan_id} value={h.plan_id}>
                        {h.career_goal.title} ({Math.round(h.readiness_score * 100)}%)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {mode === "preset" ? (
            loadingGoals ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>Loading career tracks...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {goals.map((g) => {
                  const isSelected =
                    plan?.career_goal.id === g.id || (!plan && selectedGoalId === g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={analyzing}
                      onClick={() => {
                        setSelectedGoalId(g.id);
                        void handleAnalyzePreset(g.id);
                      }}
                      data-agent-target={`career-goal-${g.id}`}
                      className={cn(
                        "group flex flex-col justify-between rounded-xl border p-4 text-left transition-colors disabled:opacity-60",
                        isSelected
                          ? "border-primary/60 bg-primary/5"
                          : "border-border/70 bg-card/40 hover:border-foreground/30",
                      )}
                    >
                      <div>
                        <div className="mb-2.5 flex items-center justify-between">
                          <span className="flex h-7 w-7 items-center justify-center rounded-md border border-border/70 bg-muted/50 text-foreground">
                            <Briefcase className="h-3.5 w-3.5" />
                          </span>
                          {isSelected && (
                            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-primary">
                              Active
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold text-foreground">{g.title}</h3>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {g.description}
                        </p>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-2.5 font-mono text-[10px] text-muted-foreground">
                        <span>{g.required_skills.length} skills</span>
                        <ArrowRight className="h-3 w-3 text-foreground transition-transform group-hover:translate-x-0.5" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <form onSubmit={handleAnalyzeCustom} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <div className="space-y-1.5 lg:col-span-1">
                  <label className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    Target Role Title
                  </label>
                  <input
                    type="text"
                    value={customRole}
                    onChange={(e) => setCustomRole(e.target.value)}
                    placeholder="e.g. Embedded Systems Engineer"
                    className="w-full rounded-lg border border-border/80 bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5 lg:col-span-2">
                  <label className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    Job Description / Internship Requirements (optional)
                  </label>
                  <textarea
                    rows={3}
                    value={jobDescription}
                    onChange={(e) => setJobDescription(e.target.value)}
                    placeholder="Paste a real job posting or list of required tools, frameworks, and concepts..."
                    className="w-full resize-y rounded-lg border border-border/80 bg-background px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={analyzing}
                  data-agent-target="analyze-career-btn"
                  className="gap-2 rounded-lg bg-foreground px-4 text-xs font-semibold text-background hover:opacity-90"
                >
                  {analyzing ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{analyzing ? "Running Agent..." : "Decompose & Audit Role"}</span>
                </Button>
              </div>
            </form>
          )}
        </section>

        {/* Running State */}
        {analyzing && (
          <section className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border/70 bg-card/35 px-6 py-12 text-center">
            <RefreshCw className="h-5 w-5 animate-spin text-primary" />
            <p className="text-sm font-medium text-foreground">
              Pathfinder agent is auditing your workspace…
            </p>
            <p className="max-w-md font-mono text-[11px] text-muted-foreground">
              resolve_goal → twin + graph + syllabus + qdrant → evaluate_skills → verify_retry →
              synthesize_roadmap
            </p>
          </section>
        )}

        {/* Active Plan Results */}
        {plan && !analyzing && (
          <div className="gsap-pathfinder space-y-5">
            {/* Telemetry Ribbon */}
            <TelemetryRibbon
              items={[
                {
                  label: "Readiness",
                  value: `${Math.round(plan.readiness_score * 100)}%`,
                  hint: plan.career_goal.title,
                  tone:
                    plan.readiness_score >= 0.7
                      ? "emerald"
                      : plan.readiness_score >= 0.35
                        ? "amber"
                        : "rose",
                },
                {
                  label: "Ready",
                  value: counts.ready,
                  hint: `of ${counts.total} skills`,
                  tone: "emerald",
                },
                {
                  label: "Weak / Partial",
                  value: counts.weak,
                  hint: "reinforce next",
                  tone: "amber",
                },
                {
                  label: "Missing",
                  value: counts.missing,
                  hint: plan.used_llm ? "AI-audited" : "heuristic match",
                  tone: counts.missing > 0 ? "rose" : "default",
                },
              ]}
            />

            {/* Role Summary & Next Action */}
            <section className="grid grid-cols-1 gap-4 rounded-xl border border-border/70 bg-card/35 p-5 lg:grid-cols-12">
              <div className="space-y-1.5 lg:col-span-8">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  <span>{plan.career_goal.source || "preset"} track</span>
                  <span>·</span>
                  <span>{plan.used_llm ? "LLM-tailored roadmap" : "evidence-matched roadmap"}</span>
                </div>
                <h2 className="text-xl font-semibold tracking-tight text-foreground">
                  {plan.career_goal.title}
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">{plan.summary}</p>
                {plan.strengths_summary && (
                  <p className="text-xs text-muted-foreground/90">{plan.strengths_summary}</p>
                )}
              </div>

              <div className="flex flex-col justify-between gap-3 border-t border-border/60 pt-4 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-primary">
                    Next Action
                  </span>
                  <p className="mt-1 text-xs leading-relaxed text-foreground">
                    {plan.next_action || "Review your first missing core skill below."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      plan.career_goal.source === "preset"
                        ? void handleAnalyzePreset(plan.career_goal.id)
                        : void handleAnalyzeCustom()
                    }
                    className="h-8 gap-1.5 rounded-lg text-xs"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Re-audit</span>
                  </Button>
                  <Link href="/plan">
                    <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-lg text-xs">
                      <span>Open Study Plan</span>
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  </Link>
                </div>
              </div>
            </section>

            {/* Collapsible Agent Execution Trace */}
            {plan.agent_trace.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-border/70 bg-card/30">
                <button
                  type="button"
                  onClick={() => setTraceOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-muted/30"
                >
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                    <Terminal className="h-3.5 w-3.5 text-primary" />
                    <span>Agent Trace ({plan.agent_trace.length} tool steps)</span>
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    <span>{traceOpen ? "Hide" : "Show"}</span>
                    {traceOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>
                {traceOpen && (
                  <ol className="divide-y divide-border/50 border-t border-border/60">
                    {plan.agent_trace.map((t, i) => (
                      <li
                        key={`${t.step}-${i}`}
                        className="grid grid-cols-1 gap-1.5 px-4 py-2.5 text-xs md:grid-cols-12 md:items-baseline md:gap-4"
                      >
                        <div className="flex items-center gap-2 md:col-span-3">
                          <span className="font-mono text-[10px] tabular-nums text-primary">
                            {String(i + 1).padStart(2, "0")}
                          </span>
                          <span className="truncate font-mono text-[11px] font-medium text-foreground">
                            {t.tool}
                          </span>
                        </div>
                        <p className="text-muted-foreground md:col-span-4">{t.thought}</p>
                        <p className="text-foreground/90 md:col-span-5">{t.observation}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}

            {/* Skill Evidence Matrix */}
            <section className="overflow-hidden rounded-xl border border-border/70 bg-card/35">
              <div className="flex flex-col justify-between gap-3 border-b border-border/60 px-4 py-3 sm:flex-row sm:items-center">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-foreground">Skill Evidence Matrix</h3>
                  <p className="text-xs text-muted-foreground">
                    Check off mastered skills to persist progress and recompute readiness live.
                  </p>
                </div>
                <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-border/70 bg-muted/40 p-1 text-xs">
                  {(
                    [
                      ["all", `All (${counts.total})`],
                      ["missing", `Missing (${counts.missing})`],
                      ["weak", `Weak (${counts.weak})`],
                      ["ready", `Ready (${counts.ready})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSkillFilter(id)}
                      className={cn(
                        "rounded-md px-2.5 py-1 font-mono text-[10px] font-medium transition-colors",
                        skillFilter === id
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-border/50">
                {filteredSkills.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                    No skills match this filter.
                  </p>
                ) : (
                  filteredSkills.map((sg) => {
                    const effectiveStatus = sg.completed ? "ready" : sg.status;
                    const pct = sg.completed ? 100 : Math.round(sg.match_score * 100);
                    const isOpen = expandedSkill === sg.skill;
                    const resources = skillResources[sg.skill] || [];

                    return (
                      <div
                        key={sg.skill}
                        className="px-4 py-3.5 transition-colors hover:bg-muted/20"
                      >
                        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start">
                          {/* Skill + status toggle */}
                          <div className="flex items-start gap-3 lg:col-span-4">
                            <button
                              type="button"
                              disabled={busyKey === `skill:${sg.skill}`}
                              onClick={() => void toggleSkillDone(sg)}
                              aria-label={`Mark ${sg.skill} as ${sg.completed ? "incomplete" : "complete"}`}
                              className={cn(
                                "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors",
                                sg.completed
                                  ? "border-emerald-500 bg-emerald-500 text-white"
                                  : "border-border/90 hover:border-primary",
                              )}
                            >
                              {sg.completed && <Check className="h-3 w-3" />}
                            </button>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={cn(
                                    "text-sm font-medium text-foreground",
                                    sg.completed && "line-through opacity-75",
                                  )}
                                >
                                  {sg.skill}
                                </span>
                                <span className="rounded border border-border/70 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                                  {sg.priority}
                                </span>
                              </div>
                              {sg.action_hint && (
                                <p className="text-[11px] leading-snug text-muted-foreground">
                                  {sg.action_hint}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Match bar */}
                          <div className="space-y-1 lg:col-span-2">
                            <div className="flex items-center justify-between font-mono text-[10px]">
                              <span
                                className={cn(
                                  "uppercase",
                                  effectiveStatus === "ready"
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : effectiveStatus === "weak"
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-rose-600 dark:text-rose-400",
                                )}
                              >
                                {effectiveStatus}
                              </span>
                              <span className="tabular-nums text-muted-foreground">{pct}%</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className={cn(
                                  "h-full rounded-full transition-all",
                                  effectiveStatus === "ready"
                                    ? "bg-emerald-500"
                                    : effectiveStatus === "weak"
                                      ? "bg-amber-500"
                                      : "bg-rose-500",
                                )}
                                style={{ width: `${Math.max(4, pct)}%` }}
                              />
                            </div>
                          </div>

                          {/* Evidence chips */}
                          <div className="flex flex-wrap gap-1.5 lg:col-span-4">
                            {sg.evidence.length > 0 ? (
                              sg.evidence.map((ev, i) => (
                                <span
                                  key={`${ev.label}-${i}`}
                                  title={ev.detail}
                                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-[10px] text-foreground/85"
                                >
                                  <span className="uppercase text-muted-foreground">
                                    {ev.source_type}:
                                  </span>
                                  <span className="truncate">{ev.label}</span>
                                </span>
                              ))
                            ) : (
                              <span className="font-mono text-[10px] italic text-muted-foreground">
                                No evidence found yet
                              </span>
                            )}
                          </div>

                          {/* Actions */}
                          <div className="flex flex-wrap items-center gap-1.5 lg:col-span-2 lg:justify-end">
                            <button
                              type="button"
                              onClick={() => void handleToggleResources(sg.skill)}
                              className="inline-flex items-center gap-1 rounded-md border border-border/70 px-2 py-1 font-mono text-[10px] font-medium text-foreground transition-colors hover:bg-muted/60"
                            >
                              <Youtube className="h-3 w-3 text-rose-500" />
                              <span>{isOpen ? "Close" : "Videos"}</span>
                            </button>
                            <Link
                              href={`/chat?q=${encodeURIComponent(
                                `Explain "${sg.skill}" clearly in the context of ${plan.career_goal.title} and connect it to any relevant parts of my uploaded notes.`,
                              )}`}
                              className="inline-flex items-center gap-1 rounded-md border border-border/70 px-2 py-1 font-mono text-[10px] font-medium text-foreground transition-colors hover:bg-muted/60"
                            >
                              <MessageSquare className="h-3 w-3 text-primary" />
                              <span>Ask RAG</span>
                            </Link>
                          </div>
                        </div>

                        {/* Inline Resource Discovery */}
                        {isOpen && (
                          <div className="mt-3 rounded-lg border border-border/60 bg-background/60 p-3">
                            {loadingSkillRes === sg.skill ? (
                              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                <span>Discovering lectures for {sg.skill}...</span>
                              </div>
                            ) : resources.length > 0 ? (
                              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                                {resources.map((r) => (
                                  <a
                                    key={r.video_id || r.url}
                                    href={r.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="group flex flex-col justify-between gap-1.5 rounded-lg border border-border/60 bg-card/50 p-2.5 text-xs transition-colors hover:border-primary/50"
                                  >
                                    <div className="flex items-start gap-2">
                                      <Play className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                                      <span className="line-clamp-2 font-medium text-foreground group-hover:text-primary">
                                        {r.title}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                                      <span className="truncate">{r.channel_title}</span>
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                    </div>
                                  </a>
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                No videos returned yet — try opening{" "}
                                <Link href="/resources" className="text-primary underline">
                                  Resources
                                </Link>
                                .
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Phased Roadmap + Portfolio Projects */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="space-y-3 rounded-xl border border-border/70 bg-card/35 p-5 lg:col-span-6">
                <div className="flex items-center justify-between border-b border-border/60 pb-2.5">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                    <BookOpen className="h-4 w-4 text-primary" />
                    <span>Phased Learning Roadmap</span>
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {plan.roadmap_phases.length} phases
                  </span>
                </div>

                {plan.roadmap_phases.length > 0 ? (
                  <ol className="divide-y divide-border/50">
                    {plan.roadmap_phases.map((phase) => (
                      <li key={phase.phase} className="flex gap-4 py-3 first:pt-1 last:pb-0">
                        <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                          {String(phase.phase).padStart(2, "0")}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <h4 className="text-sm font-medium text-foreground">{phase.title}</h4>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                              ~{phase.estimated_weeks}w
                            </span>
                          </div>
                          {phase.goal && (
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {phase.goal}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-1.5">
                            {phase.skills.map((s) => (
                              <span
                                key={s}
                                className="rounded border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-[10px] text-foreground"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    All required competencies look covered!
                  </p>
                )}
              </section>

              <section className="space-y-3 rounded-xl border border-border/70 bg-card/35 p-5 lg:col-span-6">
                <div className="flex items-center justify-between border-b border-border/60 pb-2.5">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Code className="h-4 w-4 text-primary" />
                    <span>Adaptive Portfolio Projects</span>
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {plan.recommended_projects.filter((p) => p.completed).length}/
                    {plan.recommended_projects.length} built
                  </span>
                </div>

                <div className="divide-y divide-border/50">
                  {plan.recommended_projects.map((proj) => (
                    <div key={proj.title} className="flex gap-3 py-3 first:pt-1 last:pb-0">
                      <button
                        type="button"
                        disabled={busyKey === `proj:${proj.title}`}
                        onClick={() => void toggleProjectDone(proj.title, proj.completed)}
                        aria-label={`Mark ${proj.title} as ${proj.completed ? "incomplete" : "complete"}`}
                        className={cn(
                          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors",
                          proj.completed
                            ? "border-emerald-500 bg-emerald-500 text-white"
                            : "border-border/90 hover:border-primary",
                        )}
                      >
                        {proj.completed && <CheckCircle2 className="h-3.5 w-3.5" />}
                      </button>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h4
                            className={cn(
                              "text-sm font-medium text-foreground",
                              proj.completed && "line-through opacity-75",
                            )}
                          >
                            {proj.title}
                          </h4>
                          <span className="font-mono text-[10px] uppercase text-muted-foreground">
                            {proj.difficulty} · {proj.estimated_hours}h
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {proj.description}
                        </p>
                        {proj.target_skills.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {proj.target_skills.map((s) => (
                              <span
                                key={s}
                                className="rounded border border-primary/25 bg-primary/5 px-1.5 py-0.5 font-mono text-[10px] text-primary"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* Ask Pathfinder Agent Follow-Up */}
            <section className="space-y-3 rounded-xl border border-border/70 bg-card/35 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Sparkles className="h-4 w-4 text-primary" />
                    <span>Ask Pathfinder Agent</span>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Ask follow-ups grounded in this roadmap and your uploaded course notes.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={asking}
                      onClick={() => void handleAsk(q)}
                      className="rounded-full border border-border/70 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAsk();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={askInput}
                  onChange={(e) => setAskInput(e.target.value)}
                  placeholder="Ask how to prep in 3 weeks, prioritize skills, or scope a capstone..."
                  className="flex-1 rounded-lg border border-border/80 bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none"
                />
                <Button
                  type="submit"
                  disabled={asking || !askInput.trim()}
                  className="gap-1.5 rounded-lg bg-foreground px-4 text-xs font-semibold text-background hover:opacity-90"
                >
                  {asking ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>Ask</span>
                </Button>
              </form>

              {followUps.length > 0 && (
                <div className="space-y-2.5 border-t border-border/60 pt-3">
                  {followUps.map((item) => (
                    <div
                      key={item.id}
                      className="space-y-1.5 rounded-lg border border-border/60 bg-background/60 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{item.question}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {item.response.used_llm ? "AI" : "Fallback"}
                          {item.response.used_notes ? " · Notes cited" : ""}
                        </span>
                      </div>
                      <p className="whitespace-pre-line leading-relaxed text-muted-foreground">
                        {item.response.answer}
                      </p>
                      {item.response.referenced_skills.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {item.response.referenced_skills.map((s) => (
                            <span
                              key={s}
                              className="rounded border border-primary/25 bg-primary/5 px-1.5 py-0.5 font-mono text-[10px] text-primary"
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
