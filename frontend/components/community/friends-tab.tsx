"use client";

import React, { useEffect, useState } from "react";
import {
  Building2,
  Check,
  Clock,
  GraduationCap,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { COLLEGES, useCommunityStore } from "@/lib/community-store";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? "";
  const second = parts[1]?.charAt(0) ?? "";
  if (first && second) return `${first}${second}`.toUpperCase();
  return (name.slice(0, 2) || "SC").toUpperCase();
}

export function FriendsTab() {
  const {
    authUser,
    profile,
    friends,
    scholars,
    fetchScholars,
    inviteFriend,
    respondToFriend,
    unfriend,
  } = useCommunityStore();

  const [search, setSearch] = useState("");
  const [selectedCollege, setSelectedCollege] = useState("All");
  const [myCampusOnly, setMyCampusOnly] = useState(false);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteUsername, setInviteUsername] = useState("");

  useEffect(() => {
    if (!authUser) return;
    const timer = window.setTimeout(() => {
      void fetchScholars({
        search: search.trim() || undefined,
        college: selectedCollege !== "All" ? selectedCollege : undefined,
        my_campus: myCampusOnly || undefined,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [authUser, fetchScholars, myCampusOnly, search, selectedCollege]);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteUsername.trim().replace(/^@/, "");
    if (!cleaned) return;
    const created = await inviteFriend(cleaned);
    if (created) {
      setInviteUsername("");
      setInviteOpen(false);
    }
  };

  const pendingReceived = friends.filter((f) => f.status === "pending_received");
  const pendingSent = friends.filter((f) => f.status === "pending_sent");
  const acceptedFriends = friends.filter((f) => f.status === "friends");

  const visibleScholars = scholars.filter((s) => s.user_id !== (authUser?.uid || authUser?.id));

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find scholars by @handle, name, or course..."
              className="h-9 rounded-lg border-border/80 bg-background pl-9 text-xs"
            />
          </div>

          <select
            value={selectedCollege}
            onChange={(e) => {
              setSelectedCollege(e.target.value);
              setMyCampusOnly(false);
            }}
            aria-label="Filter by campus"
            className="h-9 rounded-lg border border-border/80 bg-background px-3 text-xs font-medium text-foreground"
          >
            <option value="All">All Campuses</option>
            {COLLEGES.map((col) => (
              <option key={col} value={col}>
                {col}
              </option>
            ))}
          </select>

          {profile?.college && (
            <Button
              type="button"
              size="sm"
              variant={myCampusOnly ? "default" : "outline"}
              onClick={() => {
                setMyCampusOnly((prev) => !prev);
                setSelectedCollege("All");
              }}
              className="h-9 gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <Building2 className="h-3.5 w-3.5" />
              My Campus
            </Button>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          onClick={() => setInviteOpen(true)}
          className="h-9 gap-1.5 rounded-lg px-3.5 text-xs font-semibold"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Invite by @handle
        </Button>
      </div>

      {/* Pending Received Requests */}
      {pendingReceived.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-amber-600 dark:text-amber-400">
            Pending Requests ({pendingReceived.length})
          </h3>
          <div className="divide-y divide-amber-500/20 overflow-hidden rounded-xl border border-amber-500/30 bg-amber-500/5">
            {pendingReceived.map((req) => (
              <div key={req.pair_id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-xs font-semibold text-foreground">
                    {getInitials(req.peer_display_name || req.peer_username)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {req.peer_display_name}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      @{req.peer_username}
                      {req.peer_college ? ` · ${req.peer_college}` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void respondToFriend(req.pair_id, "accept")}
                    className="h-8 gap-1 rounded-lg px-3 text-xs font-semibold"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Accept
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void respondToFriend(req.pair_id, "decline")}
                    className="h-8 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Accepted Study Network */}
      {(acceptedFriends.length > 0 || pendingSent.length > 0) && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <Users className="h-3.5 w-3.5" />
            <span>Your Network ({acceptedFriends.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {acceptedFriends.map((fr) => (
              <div
                key={fr.pair_id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border/75 bg-card/45 p-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted text-xs font-semibold text-foreground">
                    {getInitials(fr.peer_display_name || fr.peer_username)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {fr.peer_display_name}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      @{fr.peer_username}
                      {fr.peer_course ? ` · ${fr.peer_course}` : ""}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  title="Remove connection"
                  onClick={() => void unfriend(fr.pair_id)}
                  className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                >
                  <UserMinus className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            {pendingSent.map((req) => (
              <div
                key={req.pair_id}
                className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-border/75 bg-muted/20 p-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                    {getInitials(req.peer_display_name || req.peer_username)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {req.peer_display_name}
                    </p>
                    <p className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                      <Clock className="h-3 w-3" />@{req.peer_username}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void unfriend(req.pair_id)}
                  className="h-7 rounded-lg px-2 text-[11px] text-muted-foreground hover:text-destructive"
                >
                  Cancel
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Scholar Directory */}
      <section className="space-y-3">
        <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Scholar Directory ({visibleScholars.length})
        </h3>

        {visibleScholars.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/80 bg-card/30 px-4 py-12 text-center text-xs text-muted-foreground">
            No scholars matched your campus or handle filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {visibleScholars.map((scholar) => (
              <div
                key={scholar.user_id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border/75 bg-card/45 p-4 transition-colors hover:border-border"
              >
                <div className="space-y-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted text-xs font-semibold text-foreground">
                      {getInitials(scholar.display_name || scholar.username)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {scholar.display_name}
                        </p>
                        {scholar.is_edu_verified && (
                          <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-600 dark:text-emerald-400">
                            .edu
                          </span>
                        )}
                      </div>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        @{scholar.username}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1 text-xs text-muted-foreground">
                    {scholar.college && (
                      <p className="flex items-center gap-1.5 truncate">
                        <Building2 className="h-3.5 w-3.5 shrink-0" />
                        {scholar.college}
                      </p>
                    )}
                    {scholar.course && (
                      <p className="flex items-center gap-1.5 truncate">
                        <GraduationCap className="h-3.5 w-3.5 shrink-0" />
                        {scholar.course}
                      </p>
                    )}
                  </div>

                  {scholar.bio && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {scholar.bio}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end border-t border-border/50 pt-2.5">
                  {scholar.connection_status === "friends" && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <UserCheck className="h-3.5 w-3.5" />
                      Connected
                    </span>
                  )}
                  {scholar.connection_status === "pending_sent" && (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" />
                      Request Sent
                    </span>
                  )}
                  {scholar.connection_status === "pending_received" && scholar.pair_id && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void respondToFriend(scholar.pair_id!, "accept")}
                      className="h-8 gap-1 rounded-lg px-3 text-xs font-semibold"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Accept Request
                    </Button>
                  )}
                  {scholar.connection_status === "none" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void inviteFriend(scholar.username)}
                      className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Connect
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Invite Modal */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="rounded-xl border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">Invite Scholar by Handle</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Enter a Polaris scholar handle (e.g. aarav_cs) to send a study connection request.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleInviteSubmit} className="space-y-3">
            <Input
              value={inviteUsername}
              onChange={(e) => setInviteUsername(e.target.value)}
              placeholder="@username"
              required
              className="h-9 rounded-lg border-border/80 bg-background text-sm"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setInviteOpen(false)}
                className="h-9 rounded-lg text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="h-9 rounded-lg px-4 text-xs font-semibold">
                Send Request
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
