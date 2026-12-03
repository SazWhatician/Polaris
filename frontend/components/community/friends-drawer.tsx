"use client";

import React, { useEffect, useState } from "react";
import { Check, Clock, UserMinus, UserPlus, Users, X } from "lucide-react";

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
import { useCommunityStore } from "@/lib/community-store";

export interface FriendsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? "";
  const second = parts[1]?.charAt(0) ?? "";
  if (first && second) {
    return `${first}${second}`.toUpperCase();
  }
  return (name.slice(0, 2) || "SC").toUpperCase();
}

export function FriendsDrawer({ open, onOpenChange }: FriendsDrawerProps) {
  const {
    authUser,
    friends,
    scholars,
    fetchFriends,
    fetchScholars,
    inviteFriend,
    respondToFriend,
    unfriend,
  } = useCommunityStore();

  const [inviteHandle, setInviteHandle] = useState("");
  const isDemo = Boolean(authUser?.is_demo ?? authUser?.isDemo);

  useEffect(() => {
    if (!open || !authUser || isDemo) return;
    void fetchFriends();
    void fetchScholars({ limit: 15 });
  }, [authUser, fetchFriends, fetchScholars, isDemo, open]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteHandle.trim().replace(/^@/, "");
    if (!cleaned) return;
    const created = await inviteFriend(cleaned);
    if (created) {
      setInviteHandle("");
    }
  };

  const pendingReceived = friends.filter((f) => f.status === "pending_received");
  const pendingSent = friends.filter((f) => f.status === "pending_sent");
  const accepted = friends.filter((f) => f.status === "friends");

  const suggestions = scholars
    .filter((s) => s.user_id !== (authUser?.uid || authUser?.id) && s.connection_status === "none")
    .slice(0, 6);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto rounded-2xl border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <Users className="h-4 w-4" />
            Study Network & Connections
          </DialogTitle>
          <DialogDescription className="text-xs">
            Connect with campus peers and co-study partners by handle.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Quick Invite */}
          <form onSubmit={handleInvite} className="flex items-center gap-2">
            <Input
              value={inviteHandle}
              onChange={(e) => setInviteHandle(e.target.value)}
              placeholder="Invite scholar by @username..."
              className="h-9 rounded-full text-xs"
            />
            <Button
              type="submit"
              size="sm"
              className="h-9 shrink-0 rounded-full px-4 text-xs font-semibold"
            >
              <UserPlus className="mr-1.5 h-3.5 w-3.5" />
              Invite
            </Button>
          </form>

          {/* Pending Received */}
          {pendingReceived.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                Pending Requests ({pendingReceived.length})
              </p>
              <div className="space-y-2">
                {pendingReceived.map((req) => (
                  <div
                    key={req.pair_id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-bold text-white dark:bg-white dark:text-zinc-950">
                        {getInitials(req.peer_display_name || req.peer_username)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{req.peer_display_name}</p>
                        <p className="truncate text-[11px] text-zinc-500">@{req.peer_username}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void respondToFriend(req.pair_id, "accept")}
                        className="h-7 rounded-full px-2.5 text-[11px]"
                      >
                        <Check className="mr-1 h-3 w-3" />
                        Accept
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => void respondToFriend(req.pair_id, "decline")}
                        className="h-7 w-7 rounded-full text-zinc-400 hover:text-rose-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Accepted Connections */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              Connected Scholars ({accepted.length})
            </p>
            {accepted.length === 0 && pendingSent.length === 0 ? (
              <p className="py-2 text-xs text-zinc-500">
                No connections yet. Invite a classmate above or pick a scholar below.
              </p>
            ) : (
              <div className="space-y-1.5">
                {accepted.map((fr) => (
                  <div
                    key={fr.pair_id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 p-2.5 dark:border-zinc-800"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[10px] font-bold dark:bg-zinc-800">
                        {getInitials(fr.peer_display_name || fr.peer_username)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{fr.peer_display_name}</p>
                        <p className="truncate text-[11px] text-zinc-500">
                          @{fr.peer_username}
                          {fr.peer_college ? ` · ${fr.peer_college}` : ""}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      title="Remove friend"
                      onClick={() => void unfriend(fr.pair_id)}
                      className="h-7 w-7 shrink-0 rounded-full text-zinc-400 hover:text-rose-600"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}

                {pendingSent.map((req) => (
                  <div
                    key={req.pair_id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-zinc-200 p-2.5 dark:border-zinc-800"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <span className="truncate text-xs font-medium">@{req.peer_username}</span>
                      <Badge variant="secondary" className="h-4 text-[10px]">
                        Pending
                      </Badge>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void unfriend(req.pair_id)}
                      className="h-6 rounded-full px-2 text-[11px] text-zinc-500"
                    >
                      Cancel
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Suggested Scholars */}
          {suggestions.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                Scholars You Might Know
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {suggestions.map((s) => (
                  <div
                    key={s.user_id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 p-2.5 dark:border-zinc-800"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold">{s.display_name}</p>
                      <p className="truncate text-[10px] text-zinc-500">@{s.username}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void inviteFriend(s.username)}
                      className="h-7 shrink-0 rounded-full px-2.5 text-[11px]"
                    >
                      Add
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
