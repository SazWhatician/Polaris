import { ApiError, api } from "./client";

export type PriorityLevel = "high" | "medium" | "low";
export type BlockType = "learn" | "review" | "mock";
export type DiffChangeType = "added" | "removed" | "rescheduled" | "duration_changed";

export interface TopicGapInput {
  topic_id: string;
  topic_title: string;
  priority: PriorityLevel;
  estimated_hours?: number | null;
  current_coverage?: number | null;
  prerequisite_ids?: string[];
  notes?: string;
}

export interface StudyBlock {
  block_id: string;
  topic_id: string;
  topic_title: string;
  allocated_minutes: number;
  priority: PriorityLevel;
  block_type: BlockType;
  notes: string;
  completed: boolean;
  completed_at?: string | null;
}

export interface DaySchedule {
  date: string;
  available_hours: number;
  is_rest_day: boolean;
  blocks: StudyBlock[];
}

export interface RevisionPlan {
  plan_id: string;
  user_id: string;
  exam_date: string;
  daily_hours: number;
  weekend_hours?: number | null;
  rest_weekdays: number[];
  syllabus_id?: string | null;
  parent_plan_id?: string | null;
  schedules: DaySchedule[];
  total_hours_allocated: number;
  completion_percent: number;
  unscheduled_topic_ids: string[];
  created_at: string;
}

export interface PlanSummary {
  plan_id: string;
  exam_date: string;
  daily_hours: number;
  total_hours_allocated: number;
  completion_percent: number;
  parent_plan_id?: string | null;
  created_at: string;
}

export interface PlanDiffItem {
  change_type: DiffChangeType;
  topic_id: string;
  topic_title: string;
  old_date?: string | null;
  new_date?: string | null;
  old_dates: string[];
  new_dates: string[];
  old_minutes?: number | null;
  new_minutes?: number | null;
  details: string;
}

export interface PlanDiffResponse {
  old_plan_id: string;
  new_plan_id: string;
  diffs: PlanDiffItem[];
}

export interface PlannerRunRequest {
  exam_date: string;
  daily_hours: number;
  weekend_hours?: number | null;
  rest_weekdays?: number[];
  max_block_minutes?: number;
  include_spaced_reviews?: boolean;
  syllabus_id?: string | null;
  topic_gaps?: TopicGapInput[];
  enrich_with_llm?: boolean;
}

export function getDefaultExamDate(daysAhead = 14): string {
  const target = new Date();
  target.setDate(target.getDate() + daysAhead);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, "0");
  const day = String(target.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export async function startPlannerRun(
  req: PlannerRunRequest,
): Promise<{ thread_id: string; status: string }> {
  return api<{ thread_id: string; status: string }>("/api/agents/planner/run", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

export async function pollPlannerRun(
  threadId: string,
  signal?: AbortSignal,
): Promise<{ status: "running" } | { status: "done"; plan: RevisionPlan }> {
  try {
    const res = await api<RevisionPlan | { detail?: string }>(
      `/api/agents/planner/runs/${encodeURIComponent(threadId)}`,
      {
        method: "GET",
        signal,
      },
    );
    if (res && typeof res === "object" && "plan_id" in res && typeof res.plan_id === "string") {
      return { status: "done", plan: res as RevisionPlan };
    }
    return { status: "running" };
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 404) {
        return { status: "running" };
      }
      const detail =
        err.body && typeof err.body === "object" && "detail" in err.body
          ? String((err.body as { detail?: unknown }).detail ?? err.message)
          : err.message;
      throw new Error(detail);
    }
    throw err;
  }
}

export async function getLatestPlan(): Promise<RevisionPlan | null> {
  return api<RevisionPlan | null>("/api/agents/planner/latest", {
    method: "GET",
  });
}

export async function getPlanHistory(limit = 15): Promise<PlanSummary[]> {
  return api<PlanSummary[]>(`/api/agents/planner/history?limit=${limit}`, {
    method: "GET",
  });
}

export async function getPlanDiff(comparePlanId: string): Promise<PlanDiffResponse> {
  return api<PlanDiffResponse>(
    `/api/agents/planner/diff?compare_plan_id=${encodeURIComponent(comparePlanId)}`,
    {
      method: "GET",
    },
  );
}

export async function toggleBlockCompletion(
  planId: string,
  blockId: string,
  completed: boolean,
): Promise<RevisionPlan> {
  return api<RevisionPlan>(
    `/api/agents/planner/${encodeURIComponent(planId)}/blocks/${encodeURIComponent(blockId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ completed }),
    },
  );
}

export async function rebalancePlan(
  planId: string,
  req?: { daily_hours?: number; weekend_hours?: number },
): Promise<{ thread_id: string; status: string }> {
  return api<{ thread_id: string; status: string }>(
    `/api/agents/planner/${encodeURIComponent(planId)}/rebalance`,
    {
      method: "POST",
      body: JSON.stringify(req ?? {}),
    },
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function formatIcsDateTime(isoDate: string, totalMinutesFromMidnight: number): string {
  const [yStr = "2026", mStr = "01", dStr = "01"] = isoDate.split("-");
  const base = new Date(Number(yStr), Number(mStr) - 1, Number(dStr), 0, 0, 0, 0);
  base.setMinutes(totalMinutesFromMidnight);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  const hh = String(base.getHours()).padStart(2, "0");
  const mm = String(base.getMinutes()).padStart(2, "0");
  return `${y}${m}${d}T${hh}${mm}00`;
}

export function exportPlanToIcs(plan: RevisionPlan): void {
  const now = new Date();
  const stamp = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    String(now.getUTCDate()).padStart(2, "0"),
    "T",
    String(now.getUTCHours()).padStart(2, "0"),
    String(now.getUTCMinutes()).padStart(2, "0"),
    String(now.getUTCSeconds()).padStart(2, "0"),
    "Z",
  ].join("");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Polaris//Revision Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const day of plan.schedules) {
    if (day.is_rest_day || day.blocks.length === 0) continue;
    let cursorMinutes = 9 * 60; // 09:00 local start
    for (const block of day.blocks) {
      const startStr = formatIcsDateTime(day.date, cursorMinutes);
      cursorMinutes += block.allocated_minutes;
      const endStr = formatIcsDateTime(day.date, cursorMinutes);
      const summary = `[Polaris ${block.block_type.toUpperCase()}] ${block.topic_title}`;

      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${block.block_id}@polaris.local`);
      lines.push(`DTSTAMP:${stamp}`);
      lines.push(`DTSTART:${startStr}`);
      lines.push(`DTEND:${endStr}`);
      lines.push(`SUMMARY:${escapeIcsText(summary)}`);
      lines.push(`DESCRIPTION:${escapeIcsText(block.notes || "")}`);
      lines.push("END:VEVENT");
    }
  }

  lines.push("END:VCALENDAR");
  const blob = new Blob([lines.join("\r\n") + "\r\n"], {
    type: "text/calendar;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `polaris-revision-plan-${plan.exam_date}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
