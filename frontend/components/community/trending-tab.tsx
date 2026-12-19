"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowUp,
  Check,
  Flame,
  Hash,
  MessageSquare,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCommunityStore } from "@/lib/community-store";
import { cn } from "@/lib/utils";

import { ArtifactAttachmentCard } from "./artifact-attachment-card";
import { CreateCircleDialog } from "./create-circle-dialog";

export interface TrendingTabProps {
  onSelectTag?: (tag: string) => void;
  onSelectCircle?: (circleId: string) => void;
}

export function TrendingTab({ onSelectTag, onSelectCircle }: TrendingTabProps) {
  const {
    authUser,
    circles,
    trending,
    fetchTrending,
    toggleCircleJoin,
    removeCircle,
    setSelectedTag,
    setSelectedCircleId,
    castVote,
  } = useCommunityStore();

  const [createCircleOpen, setCreateCircleOpen] = useState(false);

  useEffect(() => {
    if (!authUser) return;
    void fetchTrending();
  }, [authUser, fetchTrending]);

  const tags = trending?.tags ?? [];
  const topCircles = trending?.top_circles ?? circles;
  const rankedPosts = trending?.ranked_posts ?? [];

  return (
    <div className="space-y-6">
      {/* Trending Topics */}
      <section className="space-y-3 rounded-xl border border-border/75 bg-card/45 p-5">
        <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <Hash className="h-3.5 w-3.5 text-primary" />
          <span>Active Topics</span>
        </div>

        {tags.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Topics emerge automatically as scholars tag notes, syllabi, and exam prep threads.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {tags.map((item) => (
              <button
                key={item.tag}
                type="button"
                onClick={() => {
                  setSelectedTag(item.tag);
                  onSelectTag?.(item.tag);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-background/60 px-2.5 py-1 font-mono text-xs text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
              >
                <span>#{item.tag}</span>
                <span className="text-[10px] tabular-nums text-muted-foreground">{item.count}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Study Circles */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <Users className="h-3.5 w-3.5" />
            <span>Study Circles ({topCircles.length})</span>
          </div>
          {!authUser?.is_demo && (
            <Button
              type="button"
              size="sm"
              onClick={() => setCreateCircleOpen(true)}
              className="h-8 gap-1.5 rounded-lg px-3 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Circle
            </Button>
          )}
        </div>

        {topCircles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/80 bg-card/30 px-4 py-12 text-center text-xs text-muted-foreground">
            No study circles created yet. Create one to invite peers and start discussions.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {topCircles.map((circle) => (
              <div
                key={circle.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border/75 bg-card/45 p-4 transition-colors hover:border-border"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCircleId(circle.id);
                        onSelectCircle?.(circle.id);
                      }}
                      className="text-left text-sm font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {circle.name}
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {circle.is_admin && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                          <ShieldCheck className="h-3 w-3" />
                          Admin
                        </span>
                      )}
                      {circle.campus && (
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {circle.campus}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {circle.description}
                  </p>
                </div>

                <div className="flex items-center justify-between border-t border-border/50 pt-2.5">
                  <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {circle.members_count} members · {circle.posts_count} threads
                  </div>

                  <div className="flex items-center gap-1">
                    {(circle.is_admin || authUser?.role === "admin") && (
                      <button
                        type="button"
                        title="Delete circle"
                        onClick={() => void removeCircle(circle.id)}
                        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant={circle.is_joined ? "secondary" : "default"}
                      onClick={() => void toggleCircleJoin(circle.id)}
                      className="h-7 gap-1 rounded-lg px-2.5 text-xs font-semibold"
                    >
                      {circle.is_joined ? (
                        <>
                          <Check className="h-3 w-3" />
                          Joined
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" />
                          Join
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <CreateCircleDialog
        open={createCircleOpen}
        onOpenChange={setCreateCircleOpen}
        onCreated={(circle) => {
          setSelectedCircleId(circle.id);
          onSelectCircle?.(circle.id);
        }}
      />

      {/* Top Ranked Threads Ledger */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <Flame className="h-3.5 w-3.5 text-primary" />
          <span>Most Active Threads</span>
        </div>

        {rankedPosts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/80 bg-card/30 px-4 py-10 text-center text-xs text-muted-foreground">
            No trending discussions yet. Publish a thread in the Feed tab.
          </div>
        ) : (
          <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/75 bg-card/45">
            {rankedPosts.map((post, idx) => (
              <div key={post.id} className="space-y-2.5 p-4 transition-colors hover:bg-muted/20">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="w-6 shrink-0 pt-0.5 font-mono text-xs font-semibold tabular-nums text-primary">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                        <span className="font-medium text-foreground">{post.circle_name}</span>
                        <span>· @{post.author_username}</span>
                        <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[10px]">
                          {post.flair}
                        </span>
                      </div>
                      <h4 className="text-sm font-semibold leading-snug text-foreground">
                        {post.title}
                      </h4>
                      <p className="line-clamp-2 text-xs text-muted-foreground">{post.body}</p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void castVote(post.id, post.user_vote === 1 ? 0 : 1)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-semibold tabular-nums transition-colors",
                        post.user_vote === 1
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : "border-border/75 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                      {post.net_score}
                    </button>
                    <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-muted-foreground">
                      <MessageSquare className="h-3.5 w-3.5" />
                      {post.comments_count}
                    </span>
                  </div>
                </div>

                {post.artifact && post.artifact.kind !== "none" && (
                  <div className="pl-9">
                    <ArtifactAttachmentCard artifact={post.artifact} postId={post.id} compact />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
