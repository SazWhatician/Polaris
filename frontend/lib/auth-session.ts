import type { PolarisUser } from "@/lib/api/auth";

export const TOKEN_STORAGE_KEY = "polaris_auth_token";
export const USER_STORAGE_KEY = "polaris_demo_user";
export const DEMO_EXPIRES_KEY = "polaris_demo_expires_at";

export interface StoredSession {
  token: string;
  user: PolarisUser;
  expiresAt?: string | null;
}

export function getStoredSession(): StoredSession | null {
  if (typeof window === "undefined") return null;
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    const rawUser = localStorage.getItem(USER_STORAGE_KEY);
    if (!token || !rawUser) return null;

    const user = JSON.parse(rawUser) as PolarisUser;
    const demoExpRaw = localStorage.getItem(DEMO_EXPIRES_KEY) || user.demo_expires_at;

    if (user.is_demo && demoExpRaw) {
      const expMs = Date.parse(demoExpRaw);
      if (!Number.isNaN(expMs) && Date.now() >= expMs) {
        clearStoredSession();
        window.dispatchEvent(new Event("polaris:demo-expired"));
        return null;
      }
    }

    return { token, user, expiresAt: demoExpRaw ?? null };
  } catch {
    return null;
  }
}

export function getStoredToken(): string | null {
  return getStoredSession()?.token ?? null;
}

export function saveStoredSession(params: {
  token: string;
  user: PolarisUser;
  expiresAt?: string | null;
}): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, params.token);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(params.user));
    if (params.user.is_demo && (params.expiresAt || params.user.demo_expires_at)) {
      localStorage.setItem(
        DEMO_EXPIRES_KEY,
        String(params.expiresAt || params.user.demo_expires_at),
      );
    } else {
      localStorage.removeItem(DEMO_EXPIRES_KEY);
    }
  } catch {}
}

export function clearStoredSession(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    localStorage.removeItem(DEMO_EXPIRES_KEY);
  } catch {}
}
