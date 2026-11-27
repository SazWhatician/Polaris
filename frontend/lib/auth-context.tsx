"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { clearStoredSession, getStoredSession, saveStoredSession } from "@/lib/auth-session";
import {
  claimCommunityUsername,
  fetchCurrentUser,
  loginWithPassword,
  registerWithPassword,
  startDemoSession,
  updateUserProfile,
  type AuthTokenPayload,
  type PolarisUser,
} from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";

export type AuthUser = PolarisUser & {
  id: string;
  displayName: string | null;
  photoURL: string | null;
  isDemo?: boolean;
};

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  needsUsername: boolean;
  demoSecondsLeft: number | null;
  signIn: () => Promise<boolean>;
  signInWithEmail: (
    email: string,
    pass: string,
    opts?: { displayName?: string; username?: string },
  ) => Promise<void>;
  signUpWithEmail: (
    email: string,
    pass: string,
    opts?: { displayName?: string; username?: string },
  ) => Promise<void>;
  signInAsDemo: () => Promise<void>;
  saveCommunityUsername: (username: string) => Promise<void>;
  updateProfileFields: (params: { display_name?: string; picture?: string }) => Promise<void>;
  signOut: () => Promise<void>;
}

const DEMO_FALLBACK_TTL_SECONDS = 900;

const AuthContext = createContext<AuthState | null>(null);

function mapUser(u: PolarisUser): AuthUser {
  return {
    ...u,
    id: u.uid,
    displayName: u.name || (u.email ? u.email.split("@")[0] || "Scholar" : "Scholar"),
    photoURL: u.picture || null,
    isDemo: u.is_demo,
  };
}

function syncCommunityHandle(u: AuthUser): void {
  if (typeof window === "undefined" || !u.username) return;
  try {
    const cleanHandle = u.username.startsWith("@") ? u.username : `@${u.username}`;
    const raw = localStorage.getItem("polaris_cf_community_auth_v2");
    const current = raw ? JSON.parse(raw) : {};
    const next = {
      college: "Stanford University",
      course: "B.S. Computer Science & AI",
      year: "3rd Year (Junior)",
      bio: "Scholar collaborating via Polaris Community.",
      ...current,
      alias: u.displayName || current.alias || cleanHandle.replace("@", ""),
      username: cleanHandle,
      avatarUrl: u.photoURL || current.avatarUrl,
      isSetupComplete: true,
    };
    localStorage.setItem("polaris_cf_community_auth_v2", JSON.stringify(next));
    localStorage.setItem("polaris_comm_profile_v2", JSON.stringify(next));
    window.dispatchEvent(new Event("polaris:community-updated"));
  } catch {}
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [demoSecondsLeft, setDemoSecondsLeft] = useState<number | null>(null);

  const applySession = useCallback((payload: AuthTokenPayload) => {
    const mapped = mapUser({
      ...payload.user,
      demo_expires_at: payload.user.is_demo ? payload.expires_at : null,
    });
    saveStoredSession({
      token: payload.access_token,
      user: mapped,
      expiresAt: payload.expires_at,
    });
    setUser(mapped);
    syncCommunityHandle(mapped);
  }, []);

  const performSignOut = useCallback(async (message?: string) => {
    clearStoredSession();
    setUser(null);
    setDemoSecondsLeft(null);
    if (typeof window !== "undefined") {
      await fetch("/api/auth/session", { method: "DELETE" }).catch(() => {});
    }
    if (message) toast.info(message);
  }, []);

  // Hydrate stored session or OAuth callback session on mount
  useEffect(() => {
    let active = true;

    async function hydrate() {
      const existing = getStoredSession();
      if (existing) {
        if (!active) return;
        const mapped = mapUser(existing.user);
        setUser(mapped);
        syncCommunityHandle(mapped);
        setLoading(false);

        try {
          const fresh = await fetchCurrentUser();
          if (!active) return;
          const updated = mapUser(fresh);
          saveStoredSession({
            token: existing.token,
            user: updated,
            expiresAt: existing.expiresAt,
          });
          setUser(updated);
          syncCommunityHandle(updated);
        } catch (err) {
          if (err instanceof ApiError && err.status === 403) {
            await performSignOut("Your account has been suspended by an administrator.");
            if (typeof window !== "undefined")
              window.location.replace("/login?oauth_error=account_suspended");
          } else if (err instanceof ApiError && err.status === 401) {
            await performSignOut(
              existing.user.is_demo ? "Your 15-minute demo session has expired." : undefined,
            );
            if (existing.user.is_demo && typeof window !== "undefined") {
              window.location.replace("/login?expired=demo");
            }
          }
        }
        return;
      }

      // Check same-origin HttpOnly cookie set by /api/auth/google/callback
      try {
        const res = await fetch("/api/auth/session");
        if (res.ok) {
          const data = (await res.json()) as { session?: AuthTokenPayload | null };
          if (data.session && active) {
            applySession(data.session);
          }
        }
      } catch {}

      if (active) setLoading(false);
    }

    hydrate();
    return () => {
      active = false;
    };
  }, [applySession, performSignOut]);

  // Enforce 15-minute demo timer & countdown
  useEffect(() => {
    if (!user?.is_demo || !user.demo_expires_at) {
      setDemoSecondsLeft(null);
      return;
    }

    const expMs = Date.parse(user.demo_expires_at);
    if (Number.isNaN(expMs)) return;

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((expMs - Date.now()) / 1000));
      setDemoSecondsLeft(remaining);
      if (remaining <= 0) {
        performSignOut("Demo session expired after 15 minutes. Sign in to continue.").then(() => {
          if (typeof window !== "undefined") {
            window.location.replace("/login?expired=demo");
          }
        });
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [user?.is_demo, user?.demo_expires_at, performSignOut]);

  const signInAsDemo = async () => {
    try {
      setLoading(true);
      const payload = await startDemoSession();
      applySession(payload);
      toast.success("15-minute Demo Mode started", {
        description: `Includes up to ${payload.max_uploads} uploads and ${payload.max_chats} chats.`,
      });
    } catch {
      const expiresAt = new Date(Date.now() + DEMO_FALLBACK_TTL_SECONDS * 1000).toISOString();
      const offlineDemo: PolarisUser = {
        uid: "demo-student-123",
        email: "demo@polaris.edu",
        email_verified: true,
        name: "Demo Scholar",
        picture: null,
        username: null,
        role: "demo",
        is_banned: false,
        is_demo: true,
        demo_expires_at: expiresAt,
      };
      saveStoredSession({ token: "demo-offline-preview", user: offlineDemo, expiresAt });
      setUser(mapUser(offlineDemo));
      toast.success("15-minute Demo preview active");
    } finally {
      setLoading(false);
    }
  };

  const value: AuthState = {
    user,
    loading,
    needsUsername: Boolean(user && !user.is_demo && !user.username),
    demoSecondsLeft,
    signIn: async (): Promise<boolean> => {
      if (typeof window !== "undefined") {
        window.location.assign("/api/auth/google/start");
      }
      return false;
    },
    signInWithEmail: async (email, pass) => {
      try {
        setLoading(true);
        const payload = await loginWithPassword(email, pass);
        applySession(payload);
        toast.success(`Welcome back, ${payload.user.name || email}`);
      } catch (err) {
        const msg =
          err instanceof ApiError && typeof (err.body as { detail?: string })?.detail === "string"
            ? (err.body as { detail: string }).detail
            : err instanceof Error
              ? err.message
              : "Sign-in failed";
        toast.error(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    signUpWithEmail: async (email, pass, opts) => {
      try {
        setLoading(true);
        const payload = await registerWithPassword({
          email,
          password: pass,
          display_name: opts?.displayName,
          username: opts?.username,
        });
        applySession(payload);
        toast.success("Account created");
      } catch (err) {
        const msg =
          err instanceof ApiError && typeof (err.body as { detail?: string })?.detail === "string"
            ? (err.body as { detail: string }).detail
            : err instanceof Error
              ? err.message
              : "Sign-up failed";
        toast.error(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    signInAsDemo,
    saveCommunityUsername: async (username: string) => {
      const updated = await claimCommunityUsername(username);
      const existing = getStoredSession();
      const mapped = mapUser(updated);
      if (existing) {
        saveStoredSession({ token: existing.token, user: mapped, expiresAt: existing.expiresAt });
      }
      setUser(mapped);
      syncCommunityHandle(mapped);
    },
    updateProfileFields: async (params) => {
      const updated = await updateUserProfile(params);
      const existing = getStoredSession();
      const mapped = mapUser(updated);
      if (existing) {
        saveStoredSession({ token: existing.token, user: mapped, expiresAt: existing.expiresAt });
      }
      setUser(mapped);
      syncCommunityHandle(mapped);
    },
    signOut: async () => {
      await performSignOut("Signed out");
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
