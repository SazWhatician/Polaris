"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ShieldAlert,
  ShieldCheck,
  Search,
  Ban,
  CheckCircle2,
  RefreshCw,
  LogOut,
  ArrowLeft,
  Users,
  Lock,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { HowToUse } from "@/components/ui/how-to-use";
import { Input } from "@/components/ui/input";
import { TelemetryRibbon } from "@/components/ui/telemetry-ribbon";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAuth } from "@/lib/auth-context";
import { listAdminUsers, banAdminUser, unbanAdminUser, type AdminUserRecord } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

export default function AdminPortalPage() {
  const { user, loading, signOut } = useAuth();
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [counts, setCounts] = useState({ total: 0, active: 0, banned: 0 });
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "banned">("all");
  const [fetching, setFetching] = useState(true);
  const [authError, setAuthError] = useState<"unauthorized" | "forbidden" | null>(null);
  const [banTarget, setBanTarget] = useState<AdminUserRecord | null>(null);
  const [banReason, setBanReason] = useState("");
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    if (!user) return;
    setFetching(true);
    try {
      const res = await listAdminUsers(query, statusFilter);
      setUsers(res.items);
      setCounts({ total: res.total, active: res.active_count, banned: res.banned_count });
      setAuthError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError("unauthorized");
      } else if (err instanceof ApiError && err.status === 403) {
        setAuthError("forbidden");
      } else {
        toast.error("Failed to load user directory", {
          description: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      setFetching(false);
    }
  }, [user, query, statusFilter]);

  useEffect(() => {
    if (!loading && user) {
      loadUsers();
    } else if (!loading && !user) {
      setFetching(false);
    }
  }, [loading, user, loadUsers]);

  const handleBanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!banTarget) return;
    setBusyUid(banTarget.uid);
    try {
      await banAdminUser(banTarget.uid, banReason.trim() || undefined);
      toast.success(`Suspended ${banTarget.email || banTarget.uid}`);
      setBanTarget(null);
      setBanReason("");
      await loadUsers();
    } catch (err) {
      toast.error("Ban request failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyUid(null);
    }
  };

  const handleUnban = async (target: AdminUserRecord) => {
    setBusyUid(target.uid);
    try {
      await unbanAdminUser(target.uid);
      toast.success(`Restored access for ${target.email || target.uid}`);
      await loadUsers();
    } catch (err) {
      toast.error("Unban request failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Standalone Admin Portal Header */}
      <header className="border-b border-border/80 bg-card/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-foreground">
                Polaris Admin Console
              </h1>
              <p className="text-[11px] text-muted-foreground">User governance & moderation</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Workspace</span>
            </Link>
            {user && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => signOut()}
                className="h-8 gap-1.5 rounded-xl text-xs text-muted-foreground hover:text-destructive"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        {!loading && !user ? (
          <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-border bg-card p-8 text-center">
            <Lock className="mx-auto h-8 w-8 text-muted-foreground" />
            <h2 className="text-base font-bold">Administrator sign-in required</h2>
            <p className="text-xs text-muted-foreground">
              Sign in with an authorized administrator account to inspect users and manage bans.
            </p>
            <Link href="/login">
              <Button className="mt-2 w-full rounded-xl text-xs font-bold">Go to Sign In</Button>
            </Link>
          </div>
        ) : authError === "unauthorized" ? (
          <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-8 text-center">
            <Lock className="mx-auto h-8 w-8 text-amber-500" />
            <h2 className="text-base font-bold text-foreground">Session expired</h2>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Your session for <span className="font-mono text-foreground">{user?.email}</span>{" "}
              could not be verified by the backend. Please sign in again.
            </p>
            <Button
              size="sm"
              onClick={async () => {
                await signOut();
                window.location.assign("/login");
              }}
              className="mt-2 w-full rounded-xl text-xs font-bold"
            >
              Sign In Again
            </Button>
          </div>
        ) : authError === "forbidden" ? (
          <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-destructive/30 bg-destructive/5 p-8 text-center">
            <ShieldAlert className="mx-auto h-8 w-8 text-destructive" />
            <h2 className="text-base font-bold text-foreground">Access restricted</h2>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Signed in as <span className="font-mono text-foreground">{user?.email}</span>, which
              does not have administrator privileges in{" "}
              <code className="font-mono">ADMIN_EMAILS</code>.
            </p>
          </div>
        ) : (
          <>
            <HowToUse
              id="admin"
              steps={[
                {
                  title: "Review account health",
                  description:
                    "Check live totals for registered, active, and suspended users below.",
                },
                {
                  title: "Filter or search users",
                  description:
                    "Search by email, handle, or UID and switch between Active and Banned tabs.",
                },
                {
                  title: "Moderate safely",
                  description: "Suspend or restore accounts directly; admin self-bans are blocked.",
                },
              ]}
            />

            {/* Hairline Telemetry Strip */}
            <TelemetryRibbon
              items={[
                {
                  label: "Total Accounts",
                  value: counts.total,
                  hint: "registered",
                  tone: "primary",
                },
                {
                  label: "Active Users",
                  value: counts.active,
                  hint: "in good standing",
                  tone: "emerald",
                },
                { label: "Suspended", value: counts.banned, hint: "blocked", tone: "rose" },
              ]}
            />

            {/* Filter Toolbar */}
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search email, handle, or UID..."
                  className="h-9 rounded-xl pl-9 text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-border bg-muted/40 p-1 text-xs">
                  {(["all", "active", "banned"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setStatusFilter(mode)}
                      className={cn(
                        "rounded-lg px-3 py-1 font-semibold capitalize transition-colors",
                        statusFilter === mode
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {mode}
                    </button>
                  ))}
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={loadUsers}
                  disabled={fetching}
                  className="h-9 gap-1.5 rounded-xl text-xs font-semibold"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", fetching && "animate-spin")} />
                  <span>Refresh</span>
                </Button>
              </div>
            </div>

            {/* Inline Ban Reason Drawer */}
            {banTarget && (
              <form
                onSubmit={handleBanSubmit}
                className="flex flex-col gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-bold text-foreground">
                    Suspend account: {banTarget.email || banTarget.uid}
                  </p>
                  <Input
                    value={banReason}
                    onChange={(e) => setBanReason(e.target.value)}
                    placeholder="Optional reason shown to user (e.g. Spam or policy violation)"
                    className="h-9 rounded-xl text-xs"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setBanTarget(null);
                      setBanReason("");
                    }}
                    className="h-9 rounded-xl text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="destructive"
                    size="sm"
                    disabled={busyUid === banTarget.uid}
                    className="h-9 gap-1.5 rounded-xl text-xs font-bold"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>Confirm Ban</span>
                  </Button>
                </div>
              </form>
            )}

            {/* User Table */}
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              {users.length === 0 && !fetching ? (
                <div className="space-y-2 p-12 text-center text-xs text-muted-foreground">
                  <Users className="mx-auto h-7 w-7 opacity-40" />
                  <p>No users match the current filter.</p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {users.map((item) => {
                    const isSelf = item.uid === user?.uid;
                    return (
                      <div
                        key={item.uid}
                        className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-foreground">
                              {item.display_name || item.email?.split("@")[0] || "Scholar"}
                            </span>
                            {item.username && (
                              <span className="font-mono text-xs text-primary">
                                @{item.username}
                              </span>
                            )}
                            <span
                              className={cn(
                                "rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase",
                                item.role === "admin"
                                  ? "bg-primary/15 text-primary"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              {item.role}
                            </span>
                            {item.is_banned ? (
                              <span className="rounded-md bg-destructive/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-destructive">
                                Banned
                              </span>
                            ) : (
                              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-emerald-500">
                                Active
                              </span>
                            )}
                          </div>

                          <p className="truncate font-mono text-xs text-muted-foreground">
                            {item.email || "No email"} · {item.uid}
                          </p>
                          {item.is_banned && item.banned_reason && (
                            <p className="text-xs text-destructive">Reason: {item.banned_reason}</p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {item.is_banned ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busyUid === item.uid}
                              onClick={() => handleUnban(item)}
                              className="h-8 gap-1.5 rounded-xl border-emerald-500/30 text-xs font-semibold text-emerald-500 hover:bg-emerald-500/10"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Unban</span>
                            </Button>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isSelf || busyUid === item.uid}
                              onClick={() => setBanTarget(item)}
                              className="h-8 gap-1.5 rounded-xl border-destructive/30 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-40"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>{isSelf ? "Current Admin" : "Ban User"}</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
