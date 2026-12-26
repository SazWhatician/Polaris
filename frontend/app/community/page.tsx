"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Compass,
  Edit3,
  Flame,
  GraduationCap,
  Loader2,
  LogIn,
  MessageSquare,
  MessageSquareText,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";

import { SiteHeader } from "@/components/site-header";
import { ChatTab } from "@/components/community/chat-tab";
import { CommunityProfileSetupModal } from "@/components/community/cloudflare-community-login";
import { CoStudyBar } from "@/components/community/co-study-bar";
import { CommunityOnboardingModal } from "@/components/community/community-onboarding-modal";
import { CreateCircleDialog } from "@/components/community/create-circle-dialog";
import { FriendsTab } from "@/components/community/friends-tab";
import { PostsTab } from "@/components/community/posts-tab";
import { TrendingTab } from "@/components/community/trending-tab";
import { Button } from "@/components/ui/button";
import { HowToUse } from "@/components/ui/how-to-use";
import { useAuth } from "@/lib/auth-context";
import { useCommunityStore } from "@/lib/community-store";
import { cn } from "@/lib/utils";

type ActiveTab = "posts" | "chat" | "scholars" | "trending";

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
    <div className="min-h-screen bg-background pb-24 pt-14 text-foreground selection:bg-primary/25 sm:pt-16">
      <SiteHeader />

      <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-8">
        {/* Editorial Commons Masthead */}
        <header className="flex flex-col justify-between gap-5 border-b border-border/70 pb-5 lg:flex-row lg:items-end">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              <span>Academic Commons</span>
              {stats?.current_term && (
                <>
                  <span>/</span>
                  <span className="text-foreground">{stats.current_term}</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 className="truncate text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {activeCircle ? activeCircle.name : "Polaris Commons"}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 font-mono text-[11px] tabular-nums text-muted-foreground">
                <span>{stats?.total_scholars ?? 0} scholars</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {stats?.active_now ?? 0} active
                </span>
                <span>{stats?.total_posts ?? 0} threads</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Compact Tab Segmented Switcher */}
            {user && (
              <nav
                aria-label="Community sections"
                className="inline-flex items-center rounded-lg border border-border/75 bg-muted/35 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setActiveTab("posts")}
                  data-agent-target="community-tab-posts"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    activeTab === "posts"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Feed</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("chat")}
                  data-agent-target="community-tab-chat"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    activeTab === "chat"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <MessageSquareText className="h-3.5 w-3.5" />
                  <span>Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("scholars")}
                  data-agent-target="community-tab-scholars"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    activeTab === "scholars"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Scholars</span>
                  {pendingCount > 0 && (
                    <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[10px] font-bold text-black">
                      {pendingCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("trending")}
                  data-agent-target="community-tab-trending"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    activeTab === "trending"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Flame className="h-3.5 w-3.5" />
                  <span>Discover</span>
                </button>
              </nav>
            )}

            {user && isDemo && (
              <Link href="/login">
                <Button size="sm" className="h-9 gap-1.5 rounded-lg px-3.5 text-xs font-semibold">
                  <LogIn className="h-3.5 w-3.5" />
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
                className="h-9 gap-1.5 rounded-lg border-border/80 px-3 text-xs font-medium"
              >
                <span className="max-w-[130px] truncate font-mono">@{profile.username}</span>
                {profile.is_edu_verified && (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                )}
                <Edit3 className="h-3 w-3 text-muted-foreground" />
              </Button>
            )}
          </div>
        </header>

        {/* Body */}
        <div className="mt-5">
          {authLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="text-xs font-medium">Loading Polaris Commons...</span>
            </div>
          ) : !user ? (
            <div className="mx-auto my-12 max-w-lg space-y-5 rounded-xl border border-border/75 bg-card/50 p-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
                <GraduationCap className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold tracking-tight text-foreground">
                  Join Polaris Commons
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Share grounded study notes and syllabus trees, run silent Pomodoro focus rooms,
                  and collaborate with peers across campuses.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <Link href="/login">
                  <Button size="sm" className="h-9 gap-1.5 rounded-lg px-4 text-xs font-semibold">
                    <LogIn className="h-3.5 w-3.5" />
                    Sign In
                  </Button>
                </Link>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void signInAsDemo()}
                  className="h-9 gap-1.5 rounded-lg px-4 text-xs font-semibold"
                >
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  Preview Demo
                </Button>
              </div>
            </div>
          ) : !isDemo && !profileLoaded ? (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="text-xs font-medium">Loading your scholar profile...</span>
            </div>
          ) : !isDemo && !profile ? (
            <CommunityProfileSetupModal />
          ) : (
            <div className="space-y-5">
              {isDemo && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                  <span>
                    Read-only demo view — sign in with your Polaris account to publish threads,
                    endorse notes, or join circles.
                  </span>
                  <Link href="/login" className="font-semibold underline underline-offset-2">
                    Sign In
                  </Link>
                </div>
              )}

              <HowToUse
                id="community"
                steps={[
                  {
                    title: "Join or create a Study Circle",
                    description:
                      "Use the left rail to filter discussions by subject or launch a circle you moderate.",
                  },
                  {
                    title: "Share grounded threads",
                    description:
                      "Start discussions, attach study notes or syllabus links, and endorse helpful answers.",
                  },
                  {
                    title: "Study live together",
                    description:
                      "Use the focus bar below for co-study sessions and switch to Chat for quick threads.",
                  },
                ]}
              />

              {/* Silent Study Room Focus Strip */}
              <CoStudyBar
                circleId={selectedCircleId || undefined}
                circleName={activeCircle?.name}
              />

              <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
                {/* Sticky Left Circles Rail */}
                <aside className="space-y-4 lg:sticky lg:top-20 lg:col-span-3">
                  <div className="overflow-hidden rounded-xl border border-border/75 bg-card/35">
                    <div className="flex items-center justify-between border-b border-border/60 px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                        <Compass className="h-3.5 w-3.5" />
                        Study Circles
                      </span>
                      {!isDemo && (
                        <button
                          type="button"
                          onClick={() => setCreateCircleOpen(true)}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary transition-colors hover:bg-primary/10"
                        >
                          <Plus className="h-3 w-3" />
                          New
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-border/40">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCircleId("");
                          if (activeTab !== "chat") setActiveTab("posts");
                        }}
                        className={cn(
                          "flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition-colors",
                          selectedCircleId === ""
                            ? "bg-primary/[0.08] font-semibold text-foreground"
                            : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                        )}
                      >
                        <span>All Circles</span>
                        <span className="font-mono text-[10px] tabular-nums opacity-70">
                          {circles.length}
                        </span>
                      </button>

                      {circles.length === 0 ? (
                        <div className="space-y-2.5 p-4 text-center text-[11px] text-muted-foreground">
                          <p>No circles yet. Start one for your course or lab group.</p>
                          {!isDemo && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setCreateCircleOpen(true)}
                              className="h-7 gap-1 rounded-lg px-2.5 text-[11px]"
                            >
                              <Plus className="h-3 w-3" />
                              Create Circle
                            </Button>
                          )}
                        </div>
                      ) : (
                        circles.map((circle) => {
                          const isSelected = selectedCircleId === circle.id;
                          return (
                            <div
                              key={circle.id}
                              className={cn(
                                "group flex items-center gap-1 px-2 py-1.5 transition-colors",
                                isSelected ? "bg-primary/[0.08]" : "hover:bg-muted/35",
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedCircleId(circle.id);
                                  if (activeTab !== "chat") setActiveTab("posts");
                                }}
                                className="flex min-w-0 flex-1 flex-col items-start rounded-md px-1.5 py-0.5 text-left"
                              >
                                <span
                                  className={cn(
                                    "flex w-full items-center gap-1.5 truncate text-xs",
                                    isSelected
                                      ? "font-semibold text-foreground"
                                      : "font-medium text-foreground/90",
                                  )}
                                >
                                  <span className="truncate">{circle.name}</span>
                                  {circle.is_admin && (
                                    <ShieldCheck
                                      aria-label="Circle admin"
                                      className="h-3 w-3 shrink-0 text-emerald-500"
                                    />
                                  )}
                                </span>
                                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                                  {circle.members_count} members · {circle.posts_count} posts
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => void toggleCircleJoin(circle.id)}
                                className={cn(
                                  "shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold transition-colors",
                                  circle.is_joined
                                    ? "text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                                )}
                              >
                                {circle.is_joined ? "Joined" : "Join"}
                              </button>

                              {(circle.is_admin || user?.role === "admin") && (
                                <button
                                  type="button"
                                  title="Delete circle"
                                  onClick={() => void removeCircle(circle.id)}
                                  className="shrink-0 rounded-md p-1 text-muted-foreground/70 opacity-100 transition-all hover:bg-destructive/10 hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </aside>

                {/* Main Workspace Stage */}
                <main className="lg:col-span-9">
                  {activeTab === "posts" && <PostsTab />}
                  {activeTab === "chat" && (
                    <ChatTab
                      channelId={activeCircle?.id || "commons"}
                      channelName={activeCircle?.name || "Commons Lounge"}
                      isCircleAdmin={Boolean(activeCircle?.is_admin)}
                    />
                  )}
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
      </div>

      <CommunityOnboardingModal open={editProfileOpen} onOpenChange={setEditProfileOpen} />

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
