import { api } from "./client";

export interface PolarisUser {
  uid: string;
  email: string | null;
  email_verified: boolean;
  name: string | null;
  picture: string | null;
  username: string | null;
  role: string;
  is_banned: boolean;
  is_demo: boolean;
  demo_expires_at: string | null;
}

export interface AuthTokenPayload {
  access_token: string;
  token_type: string;
  expires_at: string;
  needs_username: boolean;
  user: PolarisUser;
}

export interface DemoSessionPayload extends AuthTokenPayload {
  duration_seconds: number;
  max_uploads: number;
  max_chats: number;
}

export interface AdminUserRecord {
  uid: string;
  email: string | null;
  display_name: string | null;
  username: string | null;
  photo_url: string | null;
  role: string;
  is_banned: boolean;
  banned_reason: string | null;
  banned_at: string | null;
  created_at: string;
  last_login_at: string;
}

export interface AdminUsersPayload {
  items: AdminUserRecord[];
  total: number;
  active_count: number;
  banned_count: number;
}

export async function fetchCurrentUser(): Promise<PolarisUser> {
  return api<PolarisUser>("/api/me");
}

export async function startDemoSession(): Promise<DemoSessionPayload> {
  return api<DemoSessionPayload>("/api/auth/demo", { method: "POST", auth: false });
}

export async function loginWithPassword(
  email: string,
  password: string,
): Promise<AuthTokenPayload> {
  return api<AuthTokenPayload>("/api/auth/login", {
    method: "POST",
    auth: false,
    body: JSON.stringify({ email, password }),
  });
}

export async function registerWithPassword(params: {
  email: string;
  password: string;
  display_name?: string;
  username?: string;
}): Promise<AuthTokenPayload> {
  return api<AuthTokenPayload>("/api/auth/register", {
    method: "POST",
    auth: false,
    body: JSON.stringify(params),
  });
}

export async function claimCommunityUsername(username: string): Promise<PolarisUser> {
  return api<PolarisUser>("/api/auth/username", {
    method: "POST",
    body: JSON.stringify({ username }),
  });
}

export interface UsernameAvailabilityPayload {
  username: string;
  available: boolean;
  reason: string | null;
}

export async function checkUsernameAvailability(
  username: string,
): Promise<UsernameAvailabilityPayload> {
  return api<UsernameAvailabilityPayload>(
    `/api/auth/username-available?username=${encodeURIComponent(username)}`,
    { auth: false },
  );
}

export async function updateUserProfile(params: {
  display_name?: string;
  picture?: string;
}): Promise<PolarisUser> {
  return api<PolarisUser>("/api/auth/profile", {
    method: "PATCH",
    body: JSON.stringify(params),
  });
}

export async function listAdminUsers(
  q = "",
  status: "all" | "active" | "banned" = "all",
): Promise<AdminUsersPayload> {
  const qs = new URLSearchParams();
  if (q.trim()) qs.set("q", q.trim());
  if (status !== "all") qs.set("status", status);
  const queryStr = qs.toString();
  return api<AdminUsersPayload>(`/api/admin/users${queryStr ? `?${queryStr}` : ""}`);
}

export async function banAdminUser(uid: string, reason?: string): Promise<AdminUserRecord> {
  return api<AdminUserRecord>(`/api/admin/users/${encodeURIComponent(uid)}/ban`, {
    method: "POST",
    body: JSON.stringify({ reason: reason || null }),
  });
}

export async function unbanAdminUser(uid: string): Promise<AdminUserRecord> {
  return api<AdminUserRecord>(`/api/admin/users/${encodeURIComponent(uid)}/unban`, {
    method: "POST",
  });
}
