"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Compass,
  Edit3,
  Flame,
  GraduationCap,
  Loader2,
  LogIn,
  MessageSquare,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";

import { CommunityProfileSetupModal } from "@/components/community/cloudflare-community-login";
import { CoStudyBar } from "@/components/community/co-study-bar";
import { CommunityOnboardingModal } from "@/components/community/community-onboarding-modal";
import { CreateCircleDialog } from "@/components/community/create-circle-dialog";
import { FriendsTab } from "@/components/community/friends-tab";
import { PostsTab } from "@/components/community/posts-tab";
import { TrendingTab } from "@/components/community/trending-tab";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { useCommunityStore } from "@/lib/community-store";

type ActiveTab = "posts" | "scholars" | "trending";

export default function CommunityPage() {
  const { user, loading: authLoading, signInAsDemo } = useAuth();
  const {
    profile,
    profileLoaded,
    circles,
    friends,
    stats,
    selectedCircleId,
    setSelectedCircleId,
    toggleCircleJoin,
    removeCircle,
  } = useCommunityStore();

  const [activeTab, setActiveTab] = useState<ActiveTab>("posts");
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [createCircleOpen, setCreateCircleOpen] = useState(false);

  const isDemo = Boolean(user?.is_demo ?? user?.isDemo);
  const activeCircle = circles.find((c) => c.id === selectedCircleId);
  const pendingCount = friends.filter((f) => f.status === "pending_received").length;

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/85 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/85">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/user"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Workspace</span>
            </Link>

            <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-800" />

            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-white dark:text-zinc-950">
                <GraduationCap className="h-4 w-4" />
              </div>
              <span className="truncate text-sm font-bold tracking-tight">Polaris Scholars</span>
              {stats?.current_term && (
                <Badge
                  variant="secondary"
                  className="hidden rounded-full text-[10px] font-semibold sm:inline-flex"
                >
                  {stats.current_term}
                </Badge>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {user && isDemo && (
              <Link href="/login">
                <Button size="sm" className="h-8 rounded-full px-3.5 text-xs font-semibold">
                  <LogIn className="mr-1.5 h-3.5 w-3.5" />
                  Sign In
                </Button>
              </Link>
            )}

            {user && !isDemo && profile && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditProfileOpen(true)}
                className="h-8 rounded-full px-3 text-xs font-semibold"
              >
                <span className="max-w-[140px] truncate">@{profile.username}</span>
                {profile.is_edu_verified && (
                  <CheckCircle2 className="ml-1.5 h-3.5 w-3.5 text-emerald-500" />
                )}
                <Edit3 className="ml-1.5 h-3 w-3 text-zinc-400" />
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {authLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-24 text-zinc-500">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span className="text-xs font-medium">Connecting to Polaris Scholars...</span>
          </div>
        ) : !user ? (
          <div className="mx-auto my-12 max-w-lg space-y-4 rounded-2xl border border-zinc-200 bg-white p-7 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-950">
              <GraduationCap className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-bold">Welcome to Polaris Scholars</h1>
              <p className="text-xs leading-relaxed text-zinc-500">
                Share course notes and interactive syllabi, join Silent Co-Study Pomodoro rooms, and
                connect with peers across campuses.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <Link href="/login">
                <Button className="rounded-full px-5 text-xs font-semibold">
                  <LogIn className="mr-1.5 h-3.5 w-3.5" />
                  Sign In with Polaris
                </Button>
              </Link>
              <Button
                type="button"
                variant="outline"
                onClick={() => void signInAsDemo()}
                className="rounded-full px-5 text-xs font-semibold"
              >
                <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                Preview Read-Only Demo
              </Button>
            </div>
          </div>
        ) : !isDemo && !profileLoaded ? (
          <div className="flex flex-col items-center justify-center gap-3 py-24 text-zinc-500">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span className="text-xs font-medium">Loading your scholar profile...</span>
          </div>
        ) : !isDemo && !profile ? (
          <CommunityProfileSetupModal />
        ) : (
          <div className="space-y-5">
            {isDemo && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                <span>
                  Demo Mode — Sign in with your Polaris account to post, vote, or join circles.
                </span>
                <Link
                  href="/login"
                  className="font-bold underline underline-offset-2 hover:opacity-80"
                >
                  Sign In Now
                </Link>
              </div>
            )}

            {/* Silent Co-Study Bar */}
            <CoStudyBar circleId={selectedCircleId || undefined} circleName={activeCircle?.name} />

            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              {/* Left Sidebar */}
              <aside className="space-y-4 lg:col-span-3">
                {/* Primary Navigation Tabs */}
                <nav className="space-y-1 rounded-2xl border border-zinc-200 bg-white p-2 dark:border-zinc-800/80 dark:bg-zinc-950">
                  <button
                    type="button"
                    onClick={() => setActiveTab("posts")}
                    data-agent-target="community-tab-posts"
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                      activeTab === "posts"
                        ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <MessageSquare className="h-4 w-4" />
                    Academic Feed
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("scholars")}
                    data-agent-target="community-tab-scholars"
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                      activeTab === "scholars"
                        ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Users className="h-4 w-4" />
                      Scholars & Network
                    </span>
                    {pendingCount > 0 && (
                      <Badge className="h-4 rounded-full bg-amber-500 px-1.5 text-[10px] text-white">
                        {pendingCount}
                      </Badge>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("trending")}
                    data-agent-target="community-tab-trending"
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                      activeTab === "trending"
                        ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <Flame className="h-4 w-4" />
                    Trending & Circles
                  </button>
                </nav>

                {/* Academic Circles Filter */}
                <div className="space-y-2.5 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-500">
                      <Compass className="h-3.5 w-3.5" />
                      Circles
                    </div>
                    {!isDemo && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setCreateCircleOpen(true)}
                        className="h-6 rounded-full px-2 text-[10px] font-semibold"
                      >
                        <Plus className="mr-1 h-3 w-3" />
                        New
                      </Button>
                    )}
                  </div>

                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCircleId("");
                        setActiveTab("posts");
                      }}
                      className={`w-full rounded-xl px-3 py-1.5 text-left text-xs font-semibold transition-colors ${
                        selectedCircleId === ""
                          ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                          : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                      }`}
                    >
                      All Circles
                    </button>

                    {circles.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-zinc-200 p-3 text-center text-[11px] text-zinc-500 dark:border-zinc-800">
                        <p className="mb-2">No circles yet. Create one to start a study group!</p>
                        {!isDemo && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setCreateCircleOpen(true)}
                            className="h-7 rounded-full px-3 text-[11px] font-semibold"
                          >
                            <Plus className="mr-1 h-3 w-3" />
                            Create Circle
                          </Button>
                        )}
                      </div>
                    ) : (
                      circles.map((circle) => (
                        <div key={circle.id} className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCircleId(circle.id);
                              setActiveTab("posts");
                            }}
                            className={`flex flex-1 items-center gap-1.5 truncate rounded-xl px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                              selectedCircleId === circle.id
                                ? "bg-zinc-900 font-semibold text-white dark:bg-white dark:text-zinc-950"
                                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                            }`}
                          >
                            <span className="truncate">{circle.name}</span>
                            {circle.is_admin && (
                              <span title="Circle Admin">
                                <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-500" />
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleCircleJoin(circle.id)}
                            className="shrink-0 rounded-lg px-2 py-1 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                          >
                            {circle.is_joined ? "Joined" : "Join"}
                          </button>
                          {(circle.is_admin || user?.role === "admin") && (
                            <button
                              type="button"
                              title="Delete circle"
                              onClick={() => void removeCircle(circle.id)}
                              className="shrink-0 rounded-lg p-1 text-zinc-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Live Community Stats */}
                <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-500">
                    <Activity className="h-3.5 w-3.5 text-emerald-500" />
                    Live Network Stats
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
                      <p className="text-[10px] text-zinc-500">Scholars</p>
                      <p className="text-base font-bold">{stats?.total_scholars ?? 0}</p>
                    </div>
                    <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
                      <p className="text-[10px] text-zinc-500">Active Now</p>
                      <p className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                        {stats?.active_now ?? 0}
                      </p>
                    </div>
                    <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
                      <p className="text-[10px] text-zinc-500">Total Posts</p>
                      <p className="text-base font-bold">{stats?.total_posts ?? 0}</p>
                    </div>
                    <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-900/60">
                      <p className="text-[10px] text-zinc-500">Academic Term</p>
                      <p className="truncate pt-0.5 text-xs font-bold">
                        {stats?.current_term ?? "—"}
                      </p>
                    </div>
                  </div>
                </div>
              </aside>

              {/* Main Tab Workspace */}
              <main className="lg:col-span-9">
                {activeTab === "posts" && <PostsTab />}
                {activeTab === "scholars" && <FriendsTab />}
                {activeTab === "trending" && (
                  <TrendingTab
                    onSelectTag={() => setActiveTab("posts")}
                    onSelectCircle={() => setActiveTab("posts")}
                  />
                )}
              </main>
            </div>
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      <CommunityOnboardingModal open={editProfileOpen} onOpenChange={setEditProfileOpen} />

      {/* Create Circle Modal */}
      <CreateCircleDialog
        open={createCircleOpen}
        onOpenChange={setCreateCircleOpen}
        onCreated={(circle) => {
          setSelectedCircleId(circle.id);
          setActiveTab("posts");
        }}
      />
    </div>
  );
}
