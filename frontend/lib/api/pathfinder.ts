import { api } from "./client";

export type SkillStatus = "ready" | "weak" | "missing";
export type SkillPriority = "core" | "recommended";
export type GoalSource = "preset" | "custom" | "jd";
export type EvidenceType = "notes" | "syllabus" | "graph" | "twin" | "semantic";
export type ProjectDifficulty = "starter" | "intermediate" | "capstone";

export interface EvidenceSource {
  source_type: EvidenceType;
  label: string;
  detail: string;
  score: number;
}

export interface RecommendedProject {
  title: string;
  description: string;
  target_skills: string[];
  difficulty: ProjectDifficulty;
  estimated_hours: number;
  completed: boolean;
}

export interface RoadmapPhase {
  phase: number;
  title: string;
  goal: string;
  skills: string[];
  estimated_weeks: number;
}

export interface AgentTraceStep {
  step: string;
  tool: string;
  thought: string;
  observation: string;
}

export interface CareerGoal {
  id: string;
  title: string;
  description: string;
  source?: GoalSource;
  required_skills: string[];
  recommended_projects: RecommendedProject[];
  milestones: string[];
}

export interface SkillGap {
  skill: string;
  status: SkillStatus;
  match_score: number;
  priority: SkillPriority;
  evidence: EvidenceSource[];
  action_hint: string;
  completed: boolean;
}

export interface CareerPlan {
  plan_id: string;
  career_goal: CareerGoal;
  skill_gaps: SkillGap[];
  ready_skills: string[];
  weak_skills: string[];
  missing_skills: string[];
  readiness_score: number;
  recommended_projects: RecommendedProject[];
  learning_path: string[];
  roadmap_phases: RoadmapPhase[];
  agent_trace: AgentTraceStep[];
  strengths_summary: string;
  next_action: string;
  summary: string;
  used_llm: boolean;
  updated_at: string;
}

export interface PathfinderStateResponse {
  latest_plan: CareerPlan | null;
  history: CareerPlan[];
}

export interface AnalyzeCareerRequest {
  career_goal_id?: string;
  custom_role?: string;
  job_description?: string;
  use_rag?: boolean;
}

export interface PathfinderProgressPatch {
  plan_id?: string;
  skill?: string;
  project_title?: string;
  completed: boolean;
}

export interface PathfinderAskResponse {
  answer: string;
  referenced_skills: string[];
  used_notes: boolean;
  used_llm: boolean;
}

export async function fetchCareerGoals(): Promise<CareerGoal[]> {
  return api<CareerGoal[]>("/api/pathfinder/goals");
}

export async function fetchPathfinderState(): Promise<PathfinderStateResponse> {
  return api<PathfinderStateResponse>("/api/pathfinder/state");
}

export async function analyzeCareerPath(input: string | AnalyzeCareerRequest): Promise<CareerPlan> {
  const payload: AnalyzeCareerRequest =
    typeof input === "string" ? { career_goal_id: input, use_rag: true } : input;
  return api<CareerPlan>("/api/pathfinder/analyze", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updatePathfinderProgress(
  patch: PathfinderProgressPatch,
): Promise<CareerPlan> {
  return api<CareerPlan>("/api/pathfinder/progress", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export async function askPathfinderAgent(
  question: string,
  planId?: string,
): Promise<PathfinderAskResponse> {
  return api<PathfinderAskResponse>("/api/pathfinder/ask", {
    method: "POST",
    body: JSON.stringify({ question, plan_id: planId }),
  });
}
