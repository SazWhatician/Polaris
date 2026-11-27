import { clearStoredSession, getStoredToken } from "@/lib/auth-session";
import { loginWithPassword, registerWithPassword, type PolarisUser } from "@/lib/api/auth";

export interface UserProfileData {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  username?: string | null;
  role?: string;
}

/**
 * Initiates server-side Google OAuth so no API keys or client secrets
 * ever enter browser JS bundles or network query parameters.
 */
export async function signInWithGoogle(): Promise<PolarisUser | null> {
  if (typeof window !== "undefined") {
    window.location.assign("/api/auth/google/start");
  }
  return null;
}

export async function checkRedirectResult(): Promise<PolarisUser | null> {
  return null;
}

export async function signInWithEmail(email: string, pass: string) {
  return loginWithPassword(email, pass);
}

export async function signUpWithEmail(email: string, pass: string, username?: string) {
  return registerWithPassword({ email, password: pass, username });
}

export async function signOut(): Promise<void> {
  clearStoredSession();
  if (typeof window !== "undefined") {
    await fetch("/api/auth/session", { method: "DELETE" }).catch(() => {});
  }
}

export async function getIdToken(): Promise<string | null> {
  return getStoredToken();
}
