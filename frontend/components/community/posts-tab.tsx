"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowBigDown,
  ArrowBigUp,
  Bookmark,
  Flag,
  Flame,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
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
import { DocumentResponse, listDocuments } from "@/lib/api/documents";
import { SyllabusResponse, listSyllabi } from "@/lib/api/syllabus";
import { ArtifactKind, PostFlair, SortMode, useCommunityStore } from "@/lib/community-store";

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
  { id: "hot", label: "Hot", icon: <Flame className="h-3.5 w-3.5" /> },
  { id: "new", label: "New", icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: "top", label: "Top", icon: <TrendingUp className="h-3.5 w-3.5" /> },
];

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

  // Keep search input synced on external clear
  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  // 300ms debounced backend search
  useEffect(() => {
    if (localSearch === searchQuery) return;
    const id = window.setTimeout(() => {
      setSearchQuery(localSearch);
    }, 300);
    return () => window.clearTimeout(id);
  }, [localSearch, searchQuery, setSearchQuery]);

  // Load user's Syllabi and Ready Documents when opening composer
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
    if (!circleId || !title.trim() || !body.trim()) return;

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
      {/* Top Toolbar: Search + Sort + Create */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <Input
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Search posts, tags, courses, or scholars..."
            data-agent-target="community-search-input"
            className="h-9 rounded-full border-zinc-200 bg-white pl-9 pr-8 text-sm dark:border-zinc-800 dark:bg-zinc-950"
          />
          {localSearch && (
            <button
              type="button"
              onClick={() => {
                setLocalSearch("");
                setSearchQuery("");
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                  sortBy === opt.id
                    ? "shadow-xs bg-white text-zinc-900 dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                }`}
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
            className="h-9 rounded-full px-3 text-xs font-semibold"
          >
            <Bookmark className={`mr-1.5 h-3.5 w-3.5 ${bookmarkedOnly ? "fill-current" : ""}`} />
            Saved
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => setComposerOpen(true)}
            data-agent-target="community-create-post-btn"
            className="h-9 rounded-full bg-zinc-900 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            New Discussion
          </Button>
        </div>
      </div>

      {/* Flair Pills & Active Filters */}
      <div className="flex flex-wrap items-center gap-1.5">
        {FLAIRS.map((fl) => (
          <button
            key={fl}
            type="button"
            onClick={() => setSelectedFlair(fl)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              selectedFlair === fl
                ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-950"
                : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
            }`}
          >
            {fl}
          </button>
        ))}

        {selectedTag !== "All" && (
          <Badge
            variant="secondary"
            className="cursor-pointer gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
            onClick={() => setSelectedTag("All")}
          >
            #{selectedTag}
            <X className="h-3 w-3" />
          </Badge>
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
            className="ml-1 text-xs text-zinc-500 underline hover:text-zinc-900 dark:hover:text-white"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* Feed List */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-zinc-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-xs">Loading academic feed...</span>
        </div>
      ) : posts.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-dashed border-zinc-300 px-6 py-14 text-center dark:border-zinc-800">
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">
            No matching discussions found
          </p>
          <p className="mx-auto max-w-md text-xs text-zinc-500">
            {bookmarkedOnly
              ? "Bookmark any post in the feed to save notes and syllabi here."
              : "Be the first scholar to start a thread or attach a syllabus tree."}
          </p>
          <Button
            type="button"
            size="sm"
            onClick={() => setComposerOpen(true)}
            className="rounded-full text-xs"
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Create First Post
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => {
            const canDelete = authUser?.uid === post.author_id || authUser?.role === "admin";
            const commentsOpen = Boolean(expandedComments[post.id]);
            const comments = commentsByPost[post.id] ?? [];

            return (
              <article
                key={post.id}
                className="rounded-2xl border border-zinc-200 bg-white p-4 transition-colors hover:border-zinc-300 dark:border-zinc-800/80 dark:bg-zinc-950 dark:hover:border-zinc-700 sm:p-5"
              >
                {/* Header */}
                <div className="mb-2.5 flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <button
                      type="button"
                      onClick={() => setSelectedCircleId(post.circle_id)}
                      className="font-bold text-zinc-900 hover:underline dark:text-zinc-100"
                    >
                      c/{post.circle_name}
                    </button>
                    <span>•</span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {post.author_display_name}
                    </span>
                    <span className="text-zinc-400">@{post.author_username}</span>
                    {post.author_college && (
                      <span className="hidden text-zinc-400 sm:inline">
                        · {post.author_college}
                      </span>
                    )}
                    <span>· {formatRelativeTime(post.created_at)}</span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Badge
                      variant="secondary"
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    >
                      {post.flair}
                    </Badge>
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => void removePost(post.id)}
                        title="Delete post"
                        className="h-7 w-7 rounded-full text-zinc-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setReportTargetId(post.id)}
                      title="Report post"
                      className="h-7 w-7 rounded-full text-zinc-400 hover:text-amber-600"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Title & Body */}
                <h3 className="mb-1.5 text-base font-bold leading-snug text-zinc-900 dark:text-white">
                  {post.title}
                </h3>
                <p className="mb-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {post.body}
                </p>

                {/* Attached Syllabus or Document Snapshot */}
                {post.artifact && post.artifact.kind !== "none" && (
                  <div className="mb-3">
                    <ArtifactAttachmentCard artifact={post.artifact} postId={post.id} />
                  </div>
                )}

                {/* Tags */}
                {post.tags.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {post.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSelectedTag(selectedTag === tag ? "All" : tag)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          selectedTag === tag
                            ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                            : "bg-zinc-100 text-zinc-600 hover:text-zinc-900 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}

                {/* Actions Row */}
                <div className="flex items-center justify-between border-t border-zinc-100 pt-2 dark:border-zinc-900">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-1 py-0.5 dark:border-zinc-800 dark:bg-zinc-900/60">
                      <button
                        type="button"
                        aria-label="Upvote"
                        onClick={() => void castVote(post.id, post.user_vote === 1 ? 0 : 1)}
                        className={`rounded-full p-1 transition-colors ${
                          post.user_vote === 1
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                        }`}
                      >
                        <ArrowBigUp
                          className={`h-4 w-4 ${post.user_vote === 1 ? "fill-current" : ""}`}
                        />
                      </button>
                      <span className="px-1.5 text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {post.net_score}
                      </span>
                      <button
                        type="button"
                        aria-label="Downvote"
                        onClick={() => void castVote(post.id, post.user_vote === -1 ? 0 : -1)}
                        className={`rounded-full p-1 transition-colors ${
                          post.user_vote === -1
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                        }`}
                      >
                        <ArrowBigDown
                          className={`h-4 w-4 ${post.user_vote === -1 ? "fill-current" : ""}`}
                        />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleComments(post.id)}
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      {post.comments_count}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleSavePost(post.id)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                      post.is_bookmarked
                        ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <Bookmark
                      className={`h-3.5 w-3.5 ${post.is_bookmarked ? "fill-current" : ""}`}
                    />
                    {post.is_bookmarked ? "Saved" : "Save"}
                  </button>
                </div>

                {/* Lazy Comments Drawer */}
                {commentsOpen && (
                  <div className="mt-3 space-y-3 border-t border-zinc-100 pt-3 dark:border-zinc-900">
                    {loadingComments[post.id] ? (
                      <div className="flex items-center gap-2 py-2 text-xs text-zinc-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Loading discussion replies...
                      </div>
                    ) : comments.length === 0 ? (
                      <p className="py-1 text-xs text-zinc-500">
                        No replies yet. Add a note or answer below.
                      </p>
                    ) : (
                      <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                        {comments.map((cmt) => (
                          <div
                            key={cmt.id}
                            className="rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-900/60"
                          >
                            <div className="mb-0.5 flex items-center gap-1.5 text-zinc-500">
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                {cmt.author_display_name}
                              </span>
                              <span>@{cmt.author_username}</span>
                              <span>· {formatRelativeTime(cmt.created_at)}</span>
                            </div>
                            <p className="whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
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
                        placeholder="Write a helpful reply..."
                        maxLength={2000}
                        className="h-8 rounded-full border-zinc-200 bg-zinc-50 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                      />
                      <Button type="submit" size="sm" className="h-8 rounded-full px-3 text-xs">
                        <Send className="h-3 w-3" />
                      </Button>
                    </form>
                  </div>
                )}
              </article>
            );
          })}

          {hasMorePosts && (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLoadingMore}
                onClick={() => void loadMorePosts()}
                className="rounded-full px-6 text-xs font-semibold"
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Loading...
                  </>
                ) : (
                  "Load More Discussions"
                )}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Create Discussion Dialog */}
      <Dialog open={composerOpen} onOpenChange={setComposerOpen}>
        <DialogContent className="rounded-2xl border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">New Scholar Discussion</DialogTitle>
            <DialogDescription className="text-xs">
              Share study notes, ask course questions, or attach an interactive Polaris syllabus.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSubmit} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Circle
                </label>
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
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950"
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
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Flair
                </label>
                <select
                  value={flair}
                  onChange={(e) => setFlair(e.target.value as PostFlair)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950"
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
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Title
              </label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Concise, searchable headline..."
                minLength={4}
                maxLength={180}
                required
                className="h-9 rounded-lg text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Body</label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write your explanation, question, or exam prep breakdown..."
                rows={4}
                minLength={4}
                maxLength={5000}
                required
                className="w-full resize-none rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950"
              />
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <Paperclip className="h-3.5 w-3.5 text-zinc-400" />
                Attach from My Polaris (optional)
              </label>
              <select
                value={selectedArtifact}
                onChange={(e) => setSelectedArtifact(e.target.value)}
                disabled={loadingArtifacts}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950"
              >
                <option value="none">
                  {loadingArtifacts ? "Loading your workspace..." : "No Polaris artifact attached"}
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
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Tags (comma-separated)
              </label>
              <Input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="e.g. algorithms, dynamic-programming, midterm"
                className="h-9 rounded-lg text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setComposerOpen(false)}
                className="rounded-full text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || !circleId}
                className="rounded-full bg-zinc-900 px-5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Publishing...
                  </>
                ) : (
                  "Publish Post"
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
        <DialogContent className="rounded-2xl border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Report Discussion</DialogTitle>
            <DialogDescription className="text-xs">
              Flag misleading, off-topic, or policy-violating posts for moderation.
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
              className="h-9 rounded-lg text-sm"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setReportTargetId(null)}
                className="rounded-full text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" variant="destructive" className="rounded-full text-xs">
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
