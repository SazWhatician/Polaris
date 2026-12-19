"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  BookOpen,
  Check,
  Flag,
  Flame,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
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
import { DocumentResponse, listDocuments } from "@/lib/api/documents";
import { SyllabusResponse, listSyllabi } from "@/lib/api/syllabus";
import { ArtifactKind, PostFlair, SortMode, useCommunityStore } from "@/lib/community-store";
import { cn } from "@/lib/utils";

import { ArtifactAttachmentCard } from "./artifact-attachment-card";
import { CreateCircleDialog } from "./create-circle-dialog";

const FLAIRS: Array<"All" | PostFlair> = [
  "All",
  "Notes & Cheatsheets",
  "Study Groups",
  "Exam Prep",
  "Discussions",
  "Q&A",
];

const POST_FLAIRS: PostFlair[] = [
  "Notes & Cheatsheets",
  "Study Groups",
  "Exam Prep",
  "Discussions",
  "Q&A",
];

const SORT_OPTIONS: Array<{ id: SortMode; label: string; icon: React.ReactNode }> = [
  { id: "hot", label: "Active", icon: <Flame className="h-3.5 w-3.5" /> },
  { id: "new", label: "Recent", icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: "top", label: "Endorsed", icon: <TrendingUp className="h-3.5 w-3.5" /> },
];

const FLAIR_DOT: Record<PostFlair, string> = {
  "Notes & Cheatsheets": "bg-emerald-500",
  "Study Groups": "bg-sky-500",
  "Exam Prep": "bg-amber-500",
  Discussions: "bg-primary",
  "Q&A": "bg-rose-500",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? "";
  const second = parts[1]?.charAt(0) ?? "";
  if (first && second) return `${first}${second}`.toUpperCase();
  return (name.slice(0, 2) || "SC").toUpperCase();
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function PostsTab() {
  const {
    authUser,
    circles,
    posts,
    hasMorePosts,
    sortBy,
    selectedCircleId,
    selectedFlair,
    selectedTag,
    searchQuery,
    bookmarkedOnly,
    commentsByPost,
    loadingComments,
    isLoading,
    isLoadingMore,
    isSubmitting,
    setSortBy,
    setSelectedCircleId,
    setSelectedFlair,
    setSelectedTag,
    setSearchQuery,
    setBookmarkedOnly,
    toggleCircleJoin,
    refreshFeed,
    loadMorePosts,
    publishPost,
    removePost,
    castVote,
    toggleSavePost,
    flagPost,
    loadComments,
    submitComment,
  } = useCommunityStore();

  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});

  // Composer modal state
  const [composerOpen, setComposerOpen] = useState(false);
  const [createCircleOpen, setCreateCircleOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [flair, setFlair] = useState<PostFlair>("Discussions");
  const [circleId, setCircleId] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [selectedArtifact, setSelectedArtifact] = useState<string>("none");
  const [syllabi, setSyllabi] = useState<SyllabusResponse[]>([]);
  const [documents, setDocuments] = useState<DocumentResponse[]>([]);
  const [loadingArtifacts, setLoadingArtifacts] = useState(false);

  // Report modal state
  const [reportTargetId, setReportTargetId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("Spam or irrelevant content");

  const isDemo = Boolean(authUser?.is_demo ?? authUser?.isDemo);
  const activeCircle = circles.find((c) => c.id === selectedCircleId);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    if (localSearch === searchQuery) return;
    const id = window.setTimeout(() => {
      setSearchQuery(localSearch);
    }, 300);
    return () => window.clearTimeout(id);
  }, [localSearch, searchQuery, setSearchQuery]);

  useEffect(() => {
    if (!composerOpen) return;
    setCircleId(selectedCircleId || circles[0]?.id || "");
    if (!authUser || isDemo) return;

    let cancelled = false;
    setLoadingArtifacts(true);
    Promise.all([
      listSyllabi()
        .then((res) => res.items ?? [])
        .catch(() => [] as SyllabusResponse[]),
      listDocuments()
        .then((docs) =>
          docs.filter(
            (d) => d.status === "indexed" || d.status === "ocr_complete" || d.status === "uploaded",
          ),
        )
        .catch(() => [] as DocumentResponse[]),
    ])
      .then(([syl, docs]) => {
        if (cancelled) return;
        setSyllabi(syl);
        setDocuments(docs);
      })
      .finally(() => {
        if (!cancelled) setLoadingArtifacts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authUser, circles, composerOpen, isDemo, selectedCircleId]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!circleId || title.trim().length < 4 || body.trim().length < 4) return;

    let artifact_kind: ArtifactKind = "none";
    let artifact_source_id: string | null = null;
    if (selectedArtifact.startsWith("syllabus:")) {
      artifact_kind = "syllabus";
      artifact_source_id = selectedArtifact.slice("syllabus:".length);
    } else if (selectedArtifact.startsWith("document:")) {
      artifact_kind = "document";
      artifact_source_id = selectedArtifact.slice("document:".length);
    }

    const tags = tagsText
      .split(",")
      .map((t) => t.trim().replace(/^#/, "").toLowerCase())
      .filter(Boolean)
      .slice(0, 6);

    const created = await publishPost({
      circle_id: circleId,
      title: title.trim(),
      body: body.trim(),
      flair,
      tags,
      artifact_kind,
      artifact_source_id,
    });

    if (created) {
      setTitle("");
      setBody("");
      setTagsText("");
      setSelectedArtifact("none");
      setComposerOpen(false);
    }
  };

  const toggleComments = (postId: string) => {
    const nextOpen = !expandedComments[postId];
    setExpandedComments((prev) => ({ ...prev, [postId]: nextOpen }));
    if (nextOpen) {
      void loadComments(postId);
    }
  };

  const handleAddComment = async (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    const draft = (commentDrafts[postId] || "").trim();
    if (!draft) return;
    const created = await submitComment(postId, draft);
    if (created) {
      setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTargetId || !reportReason.trim()) return;
    const ok = await flagPost(reportTargetId, reportReason.trim());
    if (ok) {
      setReportTargetId(null);
    }
  };

  const hasActiveFilters =
    Boolean(selectedCircleId) ||
    selectedFlair !== "All" ||
    selectedTag !== "All" ||
    Boolean(searchQuery.trim()) ||
    bookmarkedOnly;

  return (
    <div className="space-y-4">
      {/* Contextual Circle Header Banner when scoped */}
      {activeCircle && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border/75 bg-card/50 px-5 py-4 sm:flex-row sm:items-center">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              <BookOpen className="h-3.5 w-3.5 text-primary" />
              <span>Study Circle</span>
              {activeCircle.campus && (
                <>
                  <span>·</span>
                  <span>{activeCircle.campus}</span>
                </>
              )}
              {activeCircle.is_admin && (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="h-3 w-3" />
                  Admin
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {activeCircle.description}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {activeCircle.members_count} members · {activeCircle.posts_count} threads
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={activeCircle.is_joined ? "secondary" : "default"}
              onClick={() => void toggleCircleJoin(activeCircle.id)}
              className="h-8 gap-1.5 rounded-lg px-3 text-xs font-semibold"
            >
              {activeCircle.is_joined ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Joined
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  Join Circle
                </>
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelectedCircleId("")}
              className="h-8 rounded-lg px-2.5 text-xs text-muted-foreground"
            >
              All Circles
            </Button>
          </div>
        </div>
      )}

      {/* Command Toolbar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Search threads, tags, or scholars..."
            data-agent-target="community-search-input"
            className="h-9 rounded-lg border-border/80 bg-background pl-9 pr-8 text-xs"
          />
          {localSearch && (
            <button
              type="button"
              onClick={() => {
                setLocalSearch("");
                setSearchQuery("");
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-border/75 bg-muted/35 p-0.5">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  sortBy === opt.id
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.icon}
                {opt.label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant={bookmarkedOnly ? "default" : "outline"}
            size="sm"
            onClick={() => setBookmarkedOnly(!bookmarkedOnly)}
            className="h-9 gap-1.5 rounded-lg border-border/80 px-3 text-xs font-medium"
          >
            <Bookmark className={cn("h-3.5 w-3.5", bookmarkedOnly && "fill-current")} />
            Saved
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => setComposerOpen(true)}
            data-agent-target="community-create-post-btn"
            className="h-9 gap-1.5 rounded-lg px-3.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            New Thread
          </Button>
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 pb-3">
        {FLAIRS.map((fl) => {
          const active = selectedFlair === fl;
          return (
            <button
              key={fl}
              type="button"
              onClick={() => setSelectedFlair(fl)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
                active
                  ? "border-primary/45 bg-primary/10 font-semibold text-foreground"
                  : "border-transparent bg-muted/35 text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              {fl !== "All" && <span className={cn("h-1.5 w-1.5 rounded-full", FLAIR_DOT[fl])} />}
              {fl}
            </button>
          );
        })}

        {selectedTag !== "All" && (
          <button
            type="button"
            onClick={() => setSelectedTag("All")}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
          >
            #{selectedTag}
            <X className="h-3 w-3 text-muted-foreground" />
          </button>
        )}

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setLocalSearch("");
              void refreshFeed({
                circleId: "",
                flair: "All",
                tag: "All",
                search: "",
                bookmarkedOnly: false,
              });
            }}
            className="ml-auto font-mono text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* Editorial Thread Ledger */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-xs">Loading threads...</span>
        </div>
      ) : posts.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-dashed border-border/80 bg-card/30 px-6 py-16 text-center">
          <p className="text-sm font-semibold text-foreground">No matching threads yet</p>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-muted-foreground">
            {bookmarkedOnly
              ? "Bookmark any thread to keep key study notes and syllabus trees right here."
              : "Start a discussion or attach a syllabus snapshot from your workspace."}
          </p>
          <Button
            type="button"
            size="sm"
            onClick={() => setComposerOpen(true)}
            className="mt-1 h-9 gap-1.5 rounded-lg px-4 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            Publish First Thread
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/75 bg-card/40">
          {posts.map((post) => {
            const canDelete = authUser?.uid === post.author_id || authUser?.role === "admin";
            const commentsOpen = Boolean(expandedComments[post.id]);
            const comments = commentsByPost[post.id] ?? [];

            return (
              <article key={post.id} className="group p-5 transition-colors hover:bg-muted/20">
                {/* Author & Context Meta Row */}
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted text-[11px] font-semibold text-foreground">
                      {getInitials(post.author_display_name || post.author_username)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-semibold text-foreground">
                          {post.author_display_name}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          @{post.author_username}
                        </span>
                        {post.author_college && (
                          <span className="hidden text-[11px] text-muted-foreground sm:inline">
                            · {post.author_college}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                        <button
                          type="button"
                          onClick={() => setSelectedCircleId(post.circle_id)}
                          className="font-medium text-primary hover:underline"
                        >
                          {post.circle_name}
                        </button>
                        <span>·</span>
                        <span>{formatRelativeTime(post.created_at)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/50 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          FLAIR_DOT[post.flair] || "bg-primary",
                        )}
                      />
                      {post.flair}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void removePost(post.id)}
                        title="Delete thread"
                        className="rounded-md p-1.5 text-muted-foreground/70 transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setReportTargetId(post.id)}
                      title="Report thread"
                      className="rounded-md p-1.5 text-muted-foreground/70 transition-colors hover:bg-amber-500/10 hover:text-amber-600"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Content */}
                <div className="space-y-3 sm:pl-[42px]">
                  <div className="space-y-1.5">
                    <h3 className="text-[16px] font-semibold leading-snug tracking-tight text-foreground">
                      {post.title}
                    </h3>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                      {post.body}
                    </p>
                  </div>

                  {post.artifact && post.artifact.kind !== "none" && (
                    <ArtifactAttachmentCard artifact={post.artifact} postId={post.id} />
                  )}

                  {post.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {post.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setSelectedTag(selectedTag === tag ? "All" : tag)}
                          className={cn(
                            "rounded-md px-2 py-0.5 font-mono text-[11px] transition-colors",
                            selectedTag === tag
                              ? "bg-primary/15 font-semibold text-primary"
                              : "bg-muted/45 text-muted-foreground hover:text-foreground",
                          )}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Subtle Interaction Footer */}
                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center rounded-lg border border-border/70 bg-background/60">
                        <button
                          type="button"
                          aria-label="Upvote"
                          onClick={() => void castVote(post.id, post.user_vote === 1 ? 0 : 1)}
                          className={cn(
                            "rounded-l-lg px-2 py-1 transition-colors hover:bg-muted",
                            post.user_vote === 1
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[24px] text-center font-mono text-xs font-semibold tabular-nums text-foreground">
                          {post.net_score}
                        </span>
                        <button
                          type="button"
                          aria-label="Downvote"
                          onClick={() => void castVote(post.id, post.user_vote === -1 ? 0 : -1)}
                          className={cn(
                            "rounded-r-lg px-2 py-1 transition-colors hover:bg-muted",
                            post.user_vote === -1
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleComments(post.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span className="tabular-nums">{post.comments_count}</span>
                        <span className="hidden sm:inline">
                          {post.comments_count === 1 ? "reply" : "replies"}
                        </span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => void toggleSavePost(post.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                        post.is_bookmarked
                          ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      <Bookmark
                        className={cn("h-3.5 w-3.5", post.is_bookmarked && "fill-current")}
                      />
                      <span>{post.is_bookmarked ? "Saved" : "Save"}</span>
                    </button>
                  </div>

                  {/* Replies Thread */}
                  {commentsOpen && (
                    <div className="mt-3 space-y-3 border-l-2 border-border/60 pl-4 pt-1">
                      {loadingComments[post.id] ? (
                        <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Loading replies...
                        </div>
                      ) : comments.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          No replies yet. Add a note or answer below.
                        </p>
                      ) : (
                        <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                          {comments.map((cmt) => (
                            <div key={cmt.id} className="space-y-0.5 text-xs">
                              <div className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
                                <span className="font-semibold text-foreground">
                                  {cmt.author_display_name}
                                </span>
                                <span className="font-mono text-[11px]">
                                  @{cmt.author_username}
                                </span>
                                <span>· {formatRelativeTime(cmt.created_at)}</span>
                              </div>
                              <p className="whitespace-pre-wrap leading-relaxed text-foreground/85">
                                {cmt.body}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => void handleAddComment(post.id, e)}
                        className="flex items-center gap-2"
                      >
                        <Input
                          value={commentDrafts[post.id] ?? ""}
                          onChange={(e) =>
                            setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                          }
                          placeholder="Write a reply..."
                          maxLength={2000}
                          className="h-8 rounded-lg border-border/80 bg-background text-xs"
                        />
                        <Button type="submit" size="sm" className="h-8 rounded-lg px-3 text-xs">
                          <Send className="h-3 w-3" />
                        </Button>
                      </form>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {hasMorePosts && (
        <div className="flex justify-center pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoadingMore}
            onClick={() => void loadMorePosts()}
            className="h-9 rounded-lg px-5 text-xs font-semibold"
          >
            {isLoadingMore ? (
              <>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                Loading...
              </>
            ) : (
              "Load More Threads"
            )}
          </Button>
        </div>
      )}

      {/* Create Thread Dialog */}
      <Dialog open={composerOpen} onOpenChange={setComposerOpen}>
        <DialogContent className="rounded-xl border-border bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold tracking-tight">
              New Scholar Thread
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Share study notes, ask course questions, or attach a Polaris syllabus tree.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSubmit} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">Circle</label>
                {circles.length === 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCreateCircleOpen(true)}
                    className="h-9 w-full rounded-lg text-xs font-semibold"
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    Create First Circle
                  </Button>
                ) : (
                  <select
                    value={circleId}
                    onChange={(e) => setCircleId(e.target.value)}
                    required
                    className="h-9 w-full rounded-lg border border-border/80 bg-background px-2.5 text-xs text-foreground"
                  >
                    {circles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground">Category</label>
                <select
                  value={flair}
                  onChange={(e) => setFlair(e.target.value as PostFlair)}
                  className="h-9 w-full rounded-lg border border-border/80 bg-background px-2.5 text-xs text-foreground"
                >
                  {POST_FLAIRS.map((fl) => (
                    <option key={fl} value={fl}>
                      {fl}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">Title</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Concise, searchable headline..."
                minLength={4}
                maxLength={180}
                required
                className="h-9 rounded-lg border-border/80 bg-background text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">Body</label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write your explanation, question, or exam prep breakdown..."
                rows={4}
                minLength={4}
                maxLength={5000}
                required
                className="w-full resize-none rounded-lg border border-border/80 bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                Attach from My Polaris{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <select
                value={selectedArtifact}
                onChange={(e) => setSelectedArtifact(e.target.value)}
                disabled={loadingArtifacts}
                className="h-9 w-full rounded-lg border border-border/80 bg-background px-2.5 text-xs text-foreground"
              >
                <option value="none">
                  {loadingArtifacts ? "Loading your workspace..." : "No attachment"}
                </option>
                {syllabi.map((syl) => (
                  <option key={syl.id} value={`syllabus:${syl.id}`}>
                    Syllabus: {syl.name}
                  </option>
                ))}
                {documents.map((doc) => (
                  <option key={doc.id} value={`document:${doc.id}`}>
                    Document: {doc.filename}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">Tags (comma-separated)</label>
              <Input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="e.g. algorithms, dynamic-programming, midterm"
                className="h-9 rounded-lg border-border/80 bg-background text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setComposerOpen(false)}
                className="h-9 rounded-lg text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting || !circleId}
                className="h-9 rounded-lg px-5 text-xs font-semibold"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Publishing...
                  </>
                ) : (
                  "Publish Thread"
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Report Dialog */}
      <Dialog
        open={Boolean(reportTargetId)}
        onOpenChange={(open) => {
          if (!open) setReportTargetId(null);
        }}
      >
        <DialogContent className="rounded-xl border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">Report Thread</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Flag misleading, off-topic, or policy-violating content for moderation.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReportSubmit} className="space-y-3">
            <Input
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Reason for report..."
              minLength={3}
              maxLength={300}
              required
              className="h-9 rounded-lg border-border/80 bg-background text-sm"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setReportTargetId(null)}
                className="h-9 rounded-lg text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                size="sm"
                className="h-9 rounded-lg text-xs"
              >
                Submit Report
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <CreateCircleDialog
        open={createCircleOpen}
        onOpenChange={setCreateCircleOpen}
        onCreated={(circle) => setCircleId(circle.id)}
      />
    </div>
  );
}
