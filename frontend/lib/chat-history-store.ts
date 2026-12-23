import { api } from "@/lib/api/client";
import { type Citation } from "@/lib/api/chat";

export interface ChatSessionMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  timestamp: string;
}

export interface ChatSession {
  id: string;
  userId?: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatSessionMessage[];
  documentIds?: string[];
  model?: string;
  citationCount: number;
}

interface ServerChatSession {
  id: string;
  user_id: string;
  title: string;
  model?: string | null;
  document_ids?: string[];
  messages: ChatSessionMessage[];
  citation_count: number;
  created_at: string;
  updated_at: string;
}

const STORAGE_KEY_PREFIX = "polaris_chat_sessions_v2:";

function storageKey(uid?: string): string {
  return `${STORAGE_KEY_PREFIX}${uid || "anon"}`;
}

function fromServer(s: ServerChatSession): ChatSession {
  return {
    id: s.id,
    userId: s.user_id,
    title: s.title,
    model: s.model ?? undefined,
    documentIds: s.document_ids ?? [],
    messages: Array.isArray(s.messages) ? s.messages : [],
    citationCount: s.citation_count ?? 0,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
  };
}

function toServerPayload(session: ChatSession) {
  return {
    title: session.title,
    model: session.model ?? null,
    document_ids: session.documentIds ?? [],
    messages: session.messages,
    citation_count: session.citationCount,
    created_at: session.createdAt,
    updated_at: session.updatedAt,
  };
}

function writeCache(uid: string | undefined, sessions: ChatSession[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(sessions));
    window.dispatchEvent(new CustomEvent("polaris:chat-history-updated", { detail: sessions }));
  } catch (err) {
    console.error("Failed to cache chat sessions", err);
  }
}

export function getStoredChatSessions(uid?: string): ChatSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatSession[]) : [];
  } catch {
    return [];
  }
}

export async function fetchChatSessions(uid?: string, isDemo = false): Promise<ChatSession[]> {
  const cached = getStoredChatSessions(uid);
  if (!uid || isDemo) return cached;
  try {
    const rows = await api<ServerChatSession[]>("/api/chat/sessions");
    const mapped = rows.map(fromServer);
    writeCache(uid, mapped);
    return mapped;
  } catch (err) {
    console.warn("Could not fetch server chat sessions; using local cache", err);
    return cached;
  }
}

export function saveChatSession(
  session: ChatSession,
  options?: { isDemo?: boolean },
): void {
  if (typeof window === "undefined") return;
  const uid = session.userId;
  const sessions = getStoredChatSessions(uid);
  const existingIndex = sessions.findIndex((s) => s.id === session.id);
  const updated =
    existingIndex >= 0
      ? sessions.map((s, idx) => (idx === existingIndex ? session : s))
      : [session, ...sessions];
  updated.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  writeCache(uid, updated);

  if (uid && !options?.isDemo) {
    void api(`/api/chat/sessions/${encodeURIComponent(session.id)}`, {
      method: "PUT",
      body: JSON.stringify(toServerPayload(session)),
    }).catch((err) => {
      console.warn("Failed to sync chat session to server", err);
    });
  }
}

export function deleteChatSession(
  id: string,
  options?: { uid?: string; isDemo?: boolean },
): void {
  if (typeof window === "undefined") return;
  const uid = options?.uid;
  const updated = getStoredChatSessions(uid).filter((s) => s.id !== id);
  writeCache(uid, updated);

  if (uid && !options?.isDemo) {
    void api(`/api/chat/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }).catch((err) => {
      console.warn("Failed to delete chat session on server", err);
    });
  }
}

export function clearAllChatSessions(options?: { uid?: string; isDemo?: boolean }): void {
  if (typeof window === "undefined") return;
  const uid = options?.uid;
  writeCache(uid, []);

  if (uid && !options?.isDemo) {
    void api("/api/chat/sessions", {
      method: "DELETE",
    }).catch((err) => {
      console.warn("Failed to clear chat sessions on server", err);
    });
  }
}
