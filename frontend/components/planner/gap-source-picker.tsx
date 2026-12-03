"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, BookOpen, Check, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";

import { ApiError } from "@/lib/api/client";
import type { PriorityLevel, TopicGapInput } from "@/lib/api/planner";
import {
  getSyllabusCoverage,
  listSyllabi,
  type SyllabusCoverage,
  type SyllabusResponse,
  type Topic,
} from "@/lib/api/syllabus";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface EditableTopicRow extends TopicGapInput {
  enabled: boolean;
  statusLabel: string;
}

interface GapSourcePickerProps {
  onChange: (payload: { syllabusId: string | null; topicGaps: TopicGapInput[] }) => void;
}

function collectLeafTopics(topics: Topic[]): Topic[] {
  const leaves: Topic[] = [];
  for (const node of topics) {
    const children = node.children ?? node.subtopics ?? [];
    if (children.length === 0) {
      leaves.push(node);
    } else {
      leaves.push(...collectLeafTopics(children));
    }
  }
  return leaves;
}

function buildRowsFromSyllabus(
  syllabus: SyllabusResponse,
  coverage: SyllabusCoverage | null,
): EditableTopicRow[] {
  const leaves = collectLeafTopics(syllabus.tree);
  const rows: EditableTopicRow[] = [];

  for (const leaf of leaves) {
    if (leaf.manual_status === "mastered") continue;
    const cov = coverage?.topics[leaf.id];
    const isPinned = leaf.manual_status === "pinned";

    if (coverage && cov && cov.status === "good" && !isPinned) {
      continue;
    }

    let priority: PriorityLevel = "medium";
    let statusLabel = "Unscanned";

    if (isPinned) {
      priority = "high";
      statusLabel = "Pinned";
    } else if (cov) {
      if (cov.status === "none") {
        priority = "high";
        statusLabel = "Gap (0%)";
      } else if (cov.status === "partial") {
        priority = "medium";
        statusLabel = `Partial (${Math.round(cov.score)}%)`;
      }
    }

    rows.push({
      topic_id: leaf.id,
      topic_title: leaf.title,
      priority,
      estimated_hours: leaf.estimated_hours ?? null,
      current_coverage: cov?.score ?? null,
      prerequisite_ids: [],
      notes: "",
      enabled: true,
      statusLabel,
    });
  }

  return rows;
}

export function GapSourcePicker({ onChange }: GapSourcePickerProps) {
  const [syllabi, setSyllabi] = useState<SyllabusResponse[]>([]);
  const [selectedSyllabusId, setSelectedSyllabusId] = useState<string>("");
  const [hasCoverage, setHasCoverage] = useState<boolean>(false);
  const [rows, setRows] = useState<EditableTopicRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingTopics, setLoadingTopics] = useState<boolean>(false);

  const [customTitle, setCustomTitle] = useState("");
  const [customPriority, setCustomPriority] = useState<PriorityLevel>("high");
  const [customHours, setCustomHours] = useState<string>("1.5");

  // Load saved syllabi once on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const res = await listSyllabi();
        if (cancelled) return;
        setSyllabi(res.items);
        if (res.items.length > 0 && res.items[0]) {
          setSelectedSyllabusId(res.items[0].id);
        }
      } catch {
        if (!cancelled) setSyllabi([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load coverage whenever selected syllabus changes
  useEffect(() => {
    if (!selectedSyllabusId) {
      setHasCoverage(false);
      return;
    }
    const syllabus = syllabi.find((s) => s.id === selectedSyllabusId);
    if (!syllabus) return;

    let cancelled = false;
    (async () => {
      try {
        setLoadingTopics(true);
        let cov: SyllabusCoverage | null = null;
        try {
          cov = await getSyllabusCoverage(syllabus.id);
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) {
            cov = null;
          }
        }
        if (cancelled) return;
        setHasCoverage(cov !== null);
        setRows(buildRowsFromSyllabus(syllabus, cov));
      } finally {
        if (!cancelled) setLoadingTopics(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedSyllabusId, syllabi]);

  // Emit enabled TopicGapInput[] upward
  useEffect(() => {
    const active = rows
      .filter((r) => r.enabled)
      .map(({ enabled: _e, statusLabel: _s, ...gap }) => ({
        ...gap,
        estimated_hours:
          gap.estimated_hours && gap.estimated_hours > 0 ? gap.estimated_hours : undefined,
      }));
    onChange({
      syllabusId: selectedSyllabusId || null,
      topicGaps: active,
    });
  }, [rows, selectedSyllabusId, onChange]);

  const toggleRow = (topicId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.topic_id === topicId ? { ...r, enabled: !r.enabled } : r)),
    );
  };

  const updatePriority = (topicId: string, priority: PriorityLevel) => {
    setRows((prev) => prev.map((r) => (r.topic_id === topicId ? { ...r, priority } : r)));
  };

  const updateHours = (topicId: string, raw: string) => {
    const parsed = parseFloat(raw);
    const val = Number.isFinite(parsed) && parsed > 0 ? Math.min(100, parsed) : null;
    setRows((prev) =>
      prev.map((r) => (r.topic_id === topicId ? { ...r, estimated_hours: val } : r)),
    );
  };

  const removeCustomRow = (topicId: string) => {
    setRows((prev) => prev.filter((r) => r.topic_id !== topicId));
  };

  const addCustomTopic = () => {
    const trimmed = customTitle.trim();
    if (!trimmed) return;
    const hrs = parseFloat(customHours);
    const id = `custom_${Date.now().toString(36)}`;
    setRows((prev) => [
      ...prev,
      {
        topic_id: id,
        topic_title: trimmed,
        priority: customPriority,
        estimated_hours: Number.isFinite(hrs) && hrs > 0 ? Math.min(100, hrs) : null,
        current_coverage: null,
        prerequisite_ids: [],
        notes: "",
        enabled: true,
        statusLabel: "Custom",
      },
    ]);
    setCustomTitle("");
  };

  const enabledCount = rows.filter((r) => r.enabled).length;

  return (
    <Card className="bento-card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">Weak & Uncovered Topics</h3>
          <span className="rounded-full border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-bold text-muted-foreground">
            {enabledCount} selected
          </span>
        </div>

        {syllabi.length > 0 && (
          <div className="flex items-center gap-2">
            <select
              aria-label="Select source syllabus"
              value={selectedSyllabusId}
              onChange={(e) => setSelectedSyllabusId(e.target.value)}
              className="h-8 rounded-xl border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              {syllabi.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {!hasCoverage && !loadingTopics && (
              <Link
                href="/syllabus"
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 font-mono text-[10px] font-semibold text-amber-500 hover:bg-amber-500/15"
              >
                Unscanned — Scan in /syllabus
              </Link>
            )}
          </div>
        )}
      </div>

      {loading || loadingTopics ? (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Hydrating syllabus topics & coverage gaps...</span>
        </div>
      ) : syllabi.length === 0 && rows.length === 0 ? (
        <div className="space-y-2 rounded-2xl border border-dashed border-border/80 bg-muted/20 p-5 text-center text-xs text-muted-foreground">
          <AlertCircle className="mx-auto h-5 w-5 text-muted-foreground" />
          <p>No syllabi uploaded yet. Upload one or add custom topics below to schedule.</p>
          <div className="flex items-center justify-center gap-3 pt-1">
            <Link href="/syllabus" className="font-semibold text-primary hover:underline">
              Go to /syllabus
            </Link>
            <span>·</span>
            <Link href="/gaps" className="font-semibold text-primary hover:underline">
              Analyze in /gaps
            </Link>
          </div>
        </div>
      ) : rows.length === 0 ? (
        <div className="space-y-1.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center text-xs text-emerald-500">
          <Sparkles className="mx-auto h-4 w-4" />
          <p className="font-medium">
            All scanned topics in this syllabus are marked mastered or covered. Add custom review
            topics below if needed.
          </p>
        </div>
      ) : (
        <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
          {rows.map((row) => (
            <div
              key={row.topic_id}
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors",
                row.enabled
                  ? "border-border/80 bg-muted/30"
                  : "border-border/40 bg-muted/10 opacity-60",
              )}
            >
              <button
                type="button"
                onClick={() => toggleRow(row.topic_id)}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <span
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                    row.enabled
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background",
                  )}
                >
                  {row.enabled && <Check className="h-3 w-3" />}
                </span>
                <span className="truncate font-medium text-foreground">{row.topic_title}</span>
                <span className="shrink-0 rounded-md border border-border/60 bg-background/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {row.statusLabel}
                </span>
              </button>

              <div className="flex items-center gap-2">
                <select
                  aria-label={`Priority for ${row.topic_title}`}
                  value={row.priority}
                  onChange={(e) => updatePriority(row.topic_id, e.target.value as PriorityLevel)}
                  className="h-7 rounded-lg border border-border bg-background px-2 font-mono text-[10px] font-semibold uppercase text-foreground"
                >
                  <option value="high">High</option>
                  <option value="medium">Med</option>
                  <option value="low">Low</option>
                </select>

                <Input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="50"
                  placeholder="Auto"
                  value={row.estimated_hours ?? ""}
                  onChange={(e) => updateHours(row.topic_id, e.target.value)}
                  aria-label={`Hours for ${row.topic_title}`}
                  className="h-7 w-16 rounded-lg border-border bg-background px-2 font-mono text-[11px]"
                />
                <span className="font-mono text-[10px] text-muted-foreground">h</span>

                {row.statusLabel === "Custom" && (
                  <button
                    type="button"
                    onClick={() => removeCustomRow(row.topic_id)}
                    aria-label={`Remove ${row.topic_title}`}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Manual Custom Topic Entry */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
        <Input
          type="text"
          placeholder="Add custom study topic..."
          value={customTitle}
          onChange={(e) => setCustomTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustomTopic();
            }
          }}
          className="h-8 min-w-[180px] flex-1 rounded-xl border-border bg-background text-xs"
        />
        <select
          aria-label="Custom topic priority"
          value={customPriority}
          onChange={(e) => setCustomPriority(e.target.value as PriorityLevel)}
          className="h-8 rounded-xl border border-border bg-background px-2.5 text-xs text-foreground"
        >
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <Input
          type="number"
          step="0.5"
          min="0.5"
          max="40"
          value={customHours}
          onChange={(e) => setCustomHours(e.target.value)}
          aria-label="Custom topic hours"
          className="h-8 w-20 rounded-xl border-border bg-background text-xs"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addCustomTopic}
          className="h-8 rounded-xl text-xs"
        >
          <Plus className="mr-1 h-3.5 w-3.5" />
          Add Topic
        </Button>
      </div>
    </Card>
  );
}
