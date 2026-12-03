import { getIdToken } from "@/lib/supabase";
import { api } from "./client";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export type CoverageStatus = "good" | "partial" | "none";
export type ManualStatus = "mastered" | "pinned" | "none";
export type UiMasteryStatus = "mastered" | "learning" | "gap" | "unscanned";

export function mapCoverageStatusToUi(
  backendStatus?: "good" | "partial" | "none",
  manualStatus?: "mastered" | "pinned" | "none",
): UiMasteryStatus {
  if (manualStatus === "mastered") return "mastered";
  if (!backendStatus) return "unscanned";
  if (backendStatus === "good") return "mastered";
  if (backendStatus === "partial") return "learning";
  return "gap";
}

export interface SyllabusMetadata {
  estimated_total_hours: number | null;
  exam_dates: string[];
  recommended_textbooks: string[];
  grading_notes: string | null;
}

export interface Topic {
  id: string;
  title: string;
  description: string | null;
  estimated_hours?: number | null;
  manual_status?: ManualStatus;
  children: Topic[];
  /** @deprecated Legacy alias preserved for backward compatibility */
  subtopics?: Topic[];
}

export interface SyllabusResponse {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  tree: Topic[];
  metadata?: SyllabusMetadata;
}

export interface SyllabusListResponse {
  items: SyllabusResponse[];
}

export interface MatchedChunkRef {
  document_id: string;
  document_name: string;
  page_number: number;
  score: number;
  snippet: string;
}

export interface TopicCoverage {
  topic_id: string;
  score: number;
  retrieval_score: number;
  llm_score: number;
  status: CoverageStatus;
  reason: string;
  missing_concepts: string[];
  matched_chunks: MatchedChunkRef[];
  /** @deprecated Legacy alias preserved for backward compatibility */
  explanation?: string;
}

export interface SyllabusCoverage {
  syllabus_id: string;
  user_id?: string;
  overall_score: number;
  previous_overall_score?: number | null;
  score_delta?: number | null;
  corpus_fingerprint: string;
  scoped_document_ids: string[];
  is_stale: boolean;
  topics: Record<string, TopicCoverage>;
  computed_at: string;
  /** @deprecated Legacy alias */
  updated_at?: string;
}

export interface CoverageComputeRequest {
  document_ids?: string[] | null;
  similarity_threshold?: number;
  retrieval_weight?: number;
  llm_weight?: number;
  force_recompute?: boolean;
}

export interface CoverageStartEvent {
  total_modules: number;
  syllabus_id: string;
}

export interface CoverageModuleScoredEvent {
  module_id: string;
  module_score: number;
  completed_modules: number;
  total_modules: number;
  topics: Record<string, TopicCoverage>;
}

export interface StreamCoverageCallbacks {
  onStart?: (data: CoverageStartEvent) => void;
  onModuleScored?: (data: CoverageModuleScoredEvent) => void;
  onDone?: (coverage: SyllabusCoverage) => void;
  onError?: (message: string) => void;
}

export async function createSyllabus(
  name: string,
  syllabusText?: string,
  documentId?: string,
): Promise<SyllabusResponse> {
  return api<SyllabusResponse>("/api/syllabus", {
    method: "POST",
    body: JSON.stringify({
      name,
      syllabus_text: syllabusText || null,
      document_id: documentId || null,
    }),
  });
}

export async function uploadSyllabusFile(name: string, file: File): Promise<SyllabusResponse> {
  const formData = new FormData();
  formData.append("name", name);
  formData.append("file", file);
  return api<SyllabusResponse>("/api/syllabus/upload", {
    method: "POST",
    body: formData,
  });
}

export async function listSyllabi(): Promise<SyllabusListResponse> {
  return api<SyllabusListResponse>("/api/syllabus", {
    method: "GET",
  });
}

export async function getSyllabus(syllabusId: string): Promise<SyllabusResponse> {
  return api<SyllabusResponse>(`/api/syllabus/${syllabusId}`, {
    method: "GET",
  });
}

export async function deleteSyllabus(syllabusId: string): Promise<void> {
  return api<void>(`/api/syllabus/${syllabusId}`, {
    method: "DELETE",
  });
}

export async function computeSyllabusCoverage(
  syllabusId: string,
  req?: CoverageComputeRequest,
): Promise<SyllabusCoverage> {
  return api<SyllabusCoverage>(`/api/syllabus/${syllabusId}/coverage`, {
    method: "POST",
    body: req ? JSON.stringify(req) : undefined,
  });
}

export async function getSyllabusCoverage(syllabusId: string): Promise<SyllabusCoverage> {
  return api<SyllabusCoverage>(`/api/syllabus/${syllabusId}/coverage`, {
    method: "GET",
  });
}

export async function patchSyllabusTree(
  syllabusId: string,
  tree: Topic[],
): Promise<SyllabusResponse> {
  return api<SyllabusResponse>(`/api/syllabus/${syllabusId}/tree`, {
    method: "PATCH",
    body: JSON.stringify({ tree }),
  });
}

export async function patchTopicManualStatus(
  syllabusId: string,
  topicId: string,
  manualStatus: ManualStatus,
): Promise<SyllabusResponse> {
  return api<SyllabusResponse>(
    `/api/syllabus/${syllabusId}/topics/${encodeURIComponent(topicId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ manual_status: manualStatus }),
    },
  );
}

export async function logVideoWatchedSignal(params: {
  topicId: string;
  topicTitle: string;
  videoId: string;
  videoTitle: string;
}): Promise<void> {
  await api("/api/twin/signals", {
    method: "POST",
    body: JSON.stringify({
      source: "syllabus",
      signal_type: "video_watched",
      topic_id: params.topicId,
      topic_title: params.topicTitle,
      concept_id: params.topicTitle,
      metadata: {
        video_id: params.videoId,
        video_title: params.videoTitle,
      },
    }),
  });
}

function parseSseFrame(
  rawFrame: string,
  callbacks: StreamCoverageCallbacks,
): SyllabusCoverage | null {
  const lines = rawFrame.split(/\r?\n/);
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) return null;
  const rawJson = dataLines.join("\n");

  try {
    const parsed = JSON.parse(rawJson);
    if (eventName === "start") {
      callbacks.onStart?.(parsed as CoverageStartEvent);
    } else if (eventName === "module_scored") {
      callbacks.onModuleScored?.(parsed as CoverageModuleScoredEvent);
    } else if (eventName === "done") {
      const finalCov = parsed as SyllabusCoverage;
      callbacks.onDone?.(finalCov);
      return finalCov;
    } else if (eventName === "error") {
      const msg =
        typeof parsed?.detail === "string"
          ? parsed.detail
          : "Streaming coverage scan encountered an error.";
      callbacks.onError?.(msg);
    }
  } catch (err) {
    callbacks.onError?.(err instanceof Error ? err.message : "Failed to parse SSE event payload.");
  }
  return null;
}

export async function streamSyllabusCoverage(
  syllabusId: string,
  req: CoverageComputeRequest = {},
  callbacks: StreamCoverageCallbacks = {},
  signal?: AbortSignal,
): Promise<SyllabusCoverage | null> {
  const token = await getIdToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}/api/syllabus/${syllabusId}/coverage/stream`, {
    method: "POST",
    headers,
    body: JSON.stringify(req),
    signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    let message = `${response.status} ${response.statusText}`;
    if (errText) {
      try {
        const parsed = JSON.parse(errText);
        if (typeof parsed?.detail === "string") message = parsed.detail;
      } catch {
        message = errText;
      }
    }
    callbacks.onError?.(message);
    throw new Error(message);
  }

  if (!response.body) {
    const msg = "Empty response stream from server.";
    callbacks.onError?.(msg);
    throw new Error(msg);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalCoverage: SyllabusCoverage | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const normalized = buffer.replace(/\r\n/g, "\n");
    const frames = normalized.split("\n\n");
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      const trimmed = frame.trim();
      if (!trimmed) continue;
      const cov = parseSseFrame(trimmed, callbacks);
      if (cov) finalCoverage = cov;
    }
  }

  const trailing = (buffer + decoder.decode()).replace(/\r\n/g, "\n").trim();
  if (trailing) {
    const cov = parseSseFrame(trailing, callbacks);
    if (cov) finalCoverage = cov;
  }

  return finalCoverage;
}
