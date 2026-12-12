"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowBigUp,
  Check,
  Flame,
  Hash,
  MessageSquare,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCommunityStore } from "@/lib/community-store";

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
      {/* Live Trending Tags */}
      <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950 sm:p-5">
        <div className="flex items-center gap-2">
          <Hash className="h-4 w-4 text-zinc-500" />
          <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Trending Topics</h3>
        </div>

        {tags.length === 0 ? (
          <p className="text-xs text-zinc-500">
            Topics surface automatically as scholars tag notes, syllabi, and exam prep threads.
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
                className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-zinc-900 hover:text-white dark:bg-zinc-900 dark:hover:bg-white dark:hover:text-zinc-950"
              >
                <span>#{item.tag}</span>
                <span className="text-[10px] opacity-65">({item.count})</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Academic Circles */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-zinc-500" />
            <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Study Circles</h3>
          </div>
          {!authUser?.is_demo && (
            <Button
              type="button"
              size="sm"
              onClick={() => setCreateCircleOpen(true)}
              className="h-8 rounded-full px-3.5 text-xs font-semibold"
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Create Circle
            </Button>
          )}
        </div>

        {topCircles.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-200 px-4 py-10 text-center text-xs text-zinc-500 dark:border-zinc-800">
            No study circles created yet. Create one to invite peers and start discussions!
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {topCircles.map((circle) => (
              <div
                key={circle.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCircleId(circle.id);
                        onSelectCircle?.(circle.id);
                      }}
                      className="text-left text-sm font-bold text-zinc-900 hover:underline dark:text-white"
                    >
                      {circle.name}
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      {circle.is_admin && (
                        <Badge className="rounded-full border-emerald-500/30 bg-emerald-500/15 text-[10px] text-emerald-700 dark:text-emerald-300">
                          <ShieldCheck className="mr-1 h-3 w-3" />
                          Admin
                        </Badge>
                      )}
                      {circle.campus && (
                        <Badge variant="secondary" className="rounded-full text-[10px]">
                          {circle.campus}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="line-clamp-2 text-xs text-zinc-500">{circle.description}</p>
                </div>

                <div className="flex items-center justify-between border-t border-zinc-100 pt-2 dark:border-zinc-900">
                  <div className="text-[11px] text-zinc-500">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {circle.members_count}
                    </span>{" "}
                    scholars · {circle.posts_count} posts
                  </div>

                  <div className="flex items-center gap-1">
                    {(circle.is_admin || authUser?.role === "admin") && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Delete circle"
                        onClick={() => void removeCircle(circle.id)}
                        className="h-7 w-7 rounded-full text-zinc-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant={circle.is_joined ? "secondary" : "default"}
                      onClick={() => void toggleCircleJoin(circle.id)}
                      className="h-7 rounded-full px-3 text-xs font-semibold"
                    >
                      {circle.is_joined ? (
                        <>
                          <Check className="mr-1 h-3 w-3" />
                          Joined
                        </>
                      ) : (
                        <>
                          <Plus className="mr-1 h-3 w-3" />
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

      {/* Hot Discussions Ranked List */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Flame className="h-4 w-4 text-zinc-500" />
          <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Hot Discussions</h3>
        </div>

        {rankedPosts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-200 px-4 py-10 text-center text-xs text-zinc-500 dark:border-zinc-800">
            No trending discussions yet. Start a thread in the Posts tab!
          </div>
        ) : (
          <div className="space-y-2.5">
            {rankedPosts.map((post, idx) => (
              <div
                key={post.id}
                className="space-y-2.5 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-950"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="w-6 shrink-0 pt-0.5 font-mono text-xs font-bold text-zinc-400">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                          c/{post.circle_name}
                        </span>
                        <span>· @{post.author_username}</span>
                        <Badge variant="secondary" className="h-4 py-0 text-[10px]">
                          {post.flair}
                        </Badge>
                      </div>
                      <h4 className="text-sm font-bold leading-snug text-zinc-900 dark:text-white">
                        {post.title}
                      </h4>
                      <p className="line-clamp-2 text-xs text-zinc-500">{post.body}</p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void castVote(post.id, post.user_vote === 1 ? 0 : 1)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition-colors ${
                        post.user_vote === 1
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : "border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-300"
                      }`}
                    >
                      <ArrowBigUp className="h-3.5 w-3.5" />
                      {post.net_score}
                    </button>
                    <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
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
