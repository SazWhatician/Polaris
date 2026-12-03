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

import { Badge } from "@/components/ui/badge";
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
  if (first && second) {
    return `${first}${second}`.toUpperCase();
  }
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

  // 300ms debounced backend directory query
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
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find scholars by @handle, name, or course..."
              className="h-9 rounded-full border-zinc-200 bg-white pl-9 text-sm dark:border-zinc-800 dark:bg-zinc-950"
            />
          </div>

          <select
            value={selectedCollege}
            onChange={(e) => {
              setSelectedCollege(e.target.value);
              setMyCampusOnly(false);
            }}
            aria-label="Filter by campus"
            className="h-9 rounded-full border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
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
              className="h-9 rounded-full px-3 text-xs font-semibold"
            >
              <Building2 className="mr-1.5 h-3.5 w-3.5" />
              My Campus
            </Button>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          onClick={() => setInviteOpen(true)}
          className="h-9 rounded-full bg-zinc-900 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
        >
          <UserPlus className="mr-1.5 h-3.5 w-3.5" />
          Invite u/
        </Button>
      </div>

      {/* Pending Received Requests */}
      {pendingReceived.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
              Pending Requests ({pendingReceived.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {pendingReceived.map((req) => (
              <div
                key={req.pair_id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white dark:bg-white dark:text-zinc-950">
                    {getInitials(req.peer_display_name || req.peer_username)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-zinc-900 dark:text-white">
                      {req.peer_display_name}
                    </p>
                    <p className="truncate text-xs text-zinc-500">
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
                    className="h-8 rounded-full bg-zinc-900 px-3 text-xs font-semibold text-white dark:bg-white dark:text-zinc-950"
                  >
                    <Check className="mr-1 h-3.5 w-3.5" />
                    Accept
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void respondToFriend(req.pair_id, "decline")}
                    className="h-8 rounded-full px-2.5 text-xs text-zinc-500 hover:text-rose-600"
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
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-zinc-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
              Your Study Network ({acceptedFriends.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {acceptedFriends.map((fr) => (
              <div
                key={fr.pair_id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs font-bold text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                    {getInitials(fr.peer_display_name || fr.peer_username)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-zinc-900 dark:text-white">
                      {fr.peer_display_name}
                    </p>
                    <p className="truncate text-xs text-zinc-500">
                      @{fr.peer_username}
                      {fr.peer_course ? ` · ${fr.peer_course}` : ""}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title="Remove friend"
                  onClick={() => void unfriend(fr.pair_id)}
                  className="h-8 w-8 shrink-0 rounded-full text-zinc-400 hover:text-rose-600"
                >
                  <UserMinus className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}

            {pendingSent.map((req) => (
              <div
                key={req.pair_id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/30"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-xs font-bold dark:bg-zinc-800">
                    {getInitials(req.peer_display_name || req.peer_username)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                      {req.peer_display_name}
                    </p>
                    <p className="flex items-center gap-1 text-[11px] text-zinc-500">
                      <Clock className="h-3 w-3" />
                      Invite sent to @{req.peer_username}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void unfriend(req.pair_id)}
                  className="h-7 rounded-full px-2.5 text-[11px] text-zinc-500 hover:text-rose-600"
                >
                  Cancel
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Discover Scholars Directory */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
            Scholar Directory ({visibleScholars.length})
          </h3>
        </div>

        {visibleScholars.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-200 px-4 py-12 text-center text-xs text-zinc-500 dark:border-zinc-800">
            No scholars matched your campus or handle filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {visibleScholars.map((scholar) => (
              <div
                key={scholar.user_id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white dark:bg-white dark:text-zinc-950">
                        {getInitials(scholar.display_name || scholar.username)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-zinc-900 dark:text-white">
                            {scholar.display_name}
                          </p>
                          {scholar.is_edu_verified && (
                            <Badge className="h-4 border-emerald-500/20 bg-emerald-500/15 px-1.5 text-[9px] text-emerald-700 dark:text-emerald-300">
                              .edu
                            </Badge>
                          )}
                        </div>
                        <p className="truncate text-xs text-zinc-500">@{scholar.username}</p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {scholar.college && (
                      <p className="flex items-center gap-1.5 truncate">
                        <Building2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        {scholar.college}
                      </p>
                    )}
                    {scholar.course && (
                      <p className="flex items-center gap-1.5 truncate">
                        <GraduationCap className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        {scholar.course}
                      </p>
                    )}
                  </div>

                  {scholar.bio && (
                    <p className="line-clamp-2 text-xs text-zinc-500">{scholar.bio}</p>
                  )}
                </div>

                <div className="flex items-center justify-end border-t border-zinc-100 pt-2 dark:border-zinc-900">
                  {scholar.connection_status === "friends" && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <UserCheck className="h-3.5 w-3.5" />
                      Connected
                    </span>
                  )}
                  {scholar.connection_status === "pending_sent" && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500">
                      <Clock className="h-3.5 w-3.5" />
                      Request Sent
                    </span>
                  )}
                  {scholar.connection_status === "pending_received" && scholar.pair_id && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void respondToFriend(scholar.pair_id!, "accept")}
                      className="h-8 rounded-full px-3 text-xs font-semibold"
                    >
                      <Check className="mr-1 h-3.5 w-3.5" />
                      Accept Request
                    </Button>
                  )}
                  {scholar.connection_status === "none" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void inviteFriend(scholar.username)}
                      className="h-8 rounded-full px-3 text-xs font-semibold"
                    >
                      <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                      Add Friend
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Invite by Username Modal */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="rounded-2xl border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Invite Scholar by Handle</DialogTitle>
            <DialogDescription className="text-xs">
              Enter a Polaris scholar handle (e.g. aarav_cs) to send a study connection request.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleInviteSubmit} className="space-y-3">
            <Input
              value={inviteUsername}
              onChange={(e) => setInviteUsername(e.target.value)}
              placeholder="@username"
              required
              className="h-9 rounded-lg text-sm"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setInviteOpen(false)}
                className="rounded-full text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" className="rounded-full px-4 text-xs font-semibold">
                Send Request
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
