"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Compass,
  Edit3,
  Flame,
  GraduationCap,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCommunityStore } from "@/lib/community-store";

import { CoStudyBar } from "./co-study-bar";
import { CreateCircleDialog } from "./create-circle-dialog";
import { PostsTab } from "./posts-tab";

export interface CommunityFeedProps {
  onOpenIdentityModal?: () => void;
  onOpenFriendsDrawer?: () => void;
}

export function CommunityFeed({ onOpenIdentityModal, onOpenFriendsDrawer }: CommunityFeedProps) {
  const {
    authUser,
    profile,
    circles,
    friends,
    stats,
    trending,
    selectedCircleId,
    setSelectedCircleId,
    setSelectedTag,
    toggleCircleJoin,
    fetchTrending,
  } = useCommunityStore();

  const [createCircleOpen, setCreateCircleOpen] = useState(false);

  useEffect(() => {
    if (!authUser) return;
    if (!trending) {
      void fetchTrending();
    }
  }, [authUser, fetchTrending, trending]);

  const acceptedFriendsCount = friends.filter((f) => f.status === "friends").length;
  const activeCircle = circles.find((c) => c.id === selectedCircleId);
  const topTags = trending?.tags?.slice(0, 8) ?? [];

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      {/* Left Rail: Scholar Profile + Academic Circles */}
      <aside className="space-y-4 lg:col-span-3">
        <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white dark:bg-white dark:text-zinc-950">
                <GraduationCap className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-zinc-900 dark:text-white">
                  {profile?.display_name ||
                    authUser?.displayName ||
                    authUser?.name ||
                    "Polaris Scholar"}
                </p>
                <p className="truncate text-xs text-zinc-500">
                  {profile?.username
                    ? `@${profile.username}`
                    : authUser?.is_demo
                      ? "Demo Preview"
                      : "Setup scholar profile"}
                </p>
              </div>
            </div>
            {profile?.is_edu_verified && (
              <Badge className="border-emerald-500/20 bg-emerald-500/15 text-[10px] text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="mr-1 h-3 w-3" />
                .edu
              </Badge>
            )}
          </div>

          {profile ? (
            <div className="space-y-0.5 border-t border-zinc-100 pt-1 text-xs text-zinc-500 dark:border-zinc-900">
              <p className="truncate font-medium text-zinc-700 dark:text-zinc-300">
                {profile.college}
              </p>
              <p className="truncate">{profile.course}</p>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">
              Add your campus & major to unlock scholar matching and circles.
            </p>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {onOpenIdentityModal && !authUser?.is_demo && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenIdentityModal}
                className="h-8 flex-1 rounded-full px-3 text-xs font-semibold"
              >
                <Edit3 className="mr-1.5 h-3 w-3" />
                {profile ? "Edit Profile" : "Setup Profile"}
              </Button>
            )}
            {onOpenFriendsDrawer && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onOpenFriendsDrawer}
                className="h-8 flex-1 rounded-full px-3 text-xs font-semibold"
              >
                <Users className="mr-1.5 h-3 w-3" />
                Network ({acceptedFriendsCount})
              </Button>
            )}
          </div>
        </div>

        {/* Circles List */}
        <div className="space-y-2.5 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-500">
              <Compass className="h-3.5 w-3.5" />
              Circles
            </h3>
            <div className="flex items-center gap-2">
              {!authUser?.is_demo && (
                <button
                  type="button"
                  onClick={() => setCreateCircleOpen(true)}
                  className="inline-flex items-center gap-0.5 rounded-full border border-zinc-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                >
                  <Plus className="h-2.5 w-2.5" />
                  New
                </button>
              )}
              <Link
                href="/community"
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
              >
                Full view
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSelectedCircleId("")}
              className={`w-full rounded-xl px-3 py-1.5 text-left text-xs font-semibold transition-colors ${
                selectedCircleId === ""
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                  : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
              }`}
            >
              All Circles
            </button>

            {circles.length === 0 ? (
              <p className="px-2 py-2 text-[11px] text-zinc-500">
                No circles yet. Create one to begin!
              </p>
            ) : (
              circles.map((circle) => (
                <div key={circle.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCircleId(circle.id)}
                    className={`flex flex-1 items-center gap-1.5 truncate rounded-xl px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                      selectedCircleId === circle.id
                        ? "bg-zinc-900 font-semibold text-white dark:bg-white dark:text-zinc-950"
                        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <span className="truncate">{circle.name}</span>
                    {circle.is_admin && (
                      <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-500" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleCircleJoin(circle.id)}
                    className="shrink-0 rounded-lg px-2 py-1 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    {circle.is_joined ? "Joined" : "Join"}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
        <CreateCircleDialog
          open={createCircleOpen}
          onOpenChange={setCreateCircleOpen}
          onCreated={(circle) => setSelectedCircleId(circle.id)}
        />
      </aside>

      {/* Center Column: Co-Study Room + Live Feed */}
      <main className="space-y-4 lg:col-span-6">
        <CoStudyBar
          circleId={selectedCircleId || undefined}
          circleName={activeCircle?.name}
          compact
        />
        <PostsTab />
      </main>

      {/* Right Rail: Live Telemetry & Trending Topics */}
      <aside className="space-y-4 lg:col-span-3">
        <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-500">
            <Activity className="h-3.5 w-3.5 text-emerald-500" />
            Network Pulse
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
              <p className="text-[10px] text-zinc-500">Scholars</p>
              <p className="text-base font-bold text-zinc-900 dark:text-white">
                {stats?.total_scholars ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
              <p className="text-[10px] text-zinc-500">Studying Now</p>
              <p className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                {stats?.active_now ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
              <p className="text-[10px] text-zinc-500">Discussions</p>
              <p className="text-base font-bold text-zinc-900 dark:text-white">
                {stats?.total_posts ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
              <p className="text-[10px] text-zinc-500">Term</p>
              <p className="truncate pt-0.5 text-xs font-bold text-zinc-900 dark:text-white">
                {stats?.current_term ?? "—"}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-500">
            <Flame className="h-3.5 w-3.5" />
            Trending Tags
          </div>
          {topTags.length === 0 ? (
            <p className="text-xs text-zinc-500">Tags appear as discussions grow.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {topTags.map((t) => (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => setSelectedTag(t.tag)}
                  className="rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-zinc-900 hover:text-white dark:bg-zinc-900 dark:hover:bg-white dark:hover:text-zinc-950"
                >
                  #{t.tag}
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
