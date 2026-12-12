"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { ApiError } from "@/lib/api/client";
import {
  ActivePresenceSummary,
  ArtifactKind,
  BookmarkResponse,
  COLLEGES,
  COURSES,
  Circle,
  CircleCreatePayload,
  Comment,
  CommunityPost,
  CommunityProfile,
  CommunityProfileUpsertPayload,
  CommunityStatsResponse,
  ForkArtifactResponse,
  FriendConnection,
  PostCreatePayload,
  PostFlair,
  PostListResponse,
  PresenceHeartbeatPayload,
  ScholarListItem,
  SharedArtifactRef,
  SortMode,
  TrendingResponse,
  VoteResponse,
  YEARS,
  addComment,
  createCircle,
  createPost,
  deleteCircle,
  deletePost,
  forkPostArtifact,
  getActivePresence,
  getCommunityStats,
  getMyCommunityProfile,
  getTrending,
  listCircles,
  listComments,
  listFriends,
  listPosts,
  listScholars,
  removeFriend,
  reportPost,
  respondFriendRequest,
  sendFriendRequest,
  sendPresenceHeartbeat,
  toggleBookmarkPost,
  toggleJoinCircle,
  upsertMyCommunityProfile,
  votePost,
} from "@/lib/api/community";
import { useAuth } from "@/lib/auth-context";

export { COLLEGES, COURSES, YEARS };
export type {
  ActivePresenceSummary,
  ArtifactKind,
  BookmarkResponse,
  Circle,
  CircleCreatePayload,
  Comment,
  CommunityPost,
  CommunityProfile,
  CommunityProfileUpsertPayload,
  CommunityStatsResponse,
  ForkArtifactResponse,
  FriendConnection,
  PostCreatePayload,
  PostFlair,
  PostListResponse,
  PresenceHeartbeatPayload,
  ScholarListItem,
  SharedArtifactRef,
  SortMode,
  TrendingResponse,
  VoteResponse,
};

interface CommunityStoreState {
  activeUid: string | null;
  profile: CommunityProfile | null;
  profileLoaded: boolean;
  circles: Circle[];
  posts: CommunityPost[];
  nextCursor: string | null;
  hasMorePosts: boolean;
  sortBy: SortMode;
  selectedCircleId: string;
  selectedFlair: string;
  selectedTag: string;
  searchQuery: string;
  bookmarkedOnly: boolean;
  commentsByPost: Record<string, Comment[]>;
  loadingComments: Record<string, boolean>;
  friends: FriendConnection[];
  scholars: ScholarListItem[];
  trending: TrendingResponse | null;
  stats: CommunityStatsResponse | null;
  presence: ActivePresenceSummary | null;
  isLoading: boolean;
  isLoadingMore: boolean;
  isSubmitting: boolean;
}

const INITIAL_STATE: CommunityStoreState = {
  activeUid: null,
  profile: null,
  profileLoaded: false,
  circles: [],
  posts: [],
  nextCursor: null,
  hasMorePosts: false,
  sortBy: "hot",
  selectedCircleId: "",
  selectedFlair: "All",
  selectedTag: "All",
  searchQuery: "",
  bookmarkedOnly: false,
  commentsByPost: {},
  loadingComments: {},
  friends: [],
  scholars: [],
  trending: null,
  stats: null,
  presence: null,
  isLoading: false,
  isLoadingMore: false,
  isSubmitting: false,
};

let storeState: CommunityStoreState = { ...INITIAL_STATE };
const listeners = new Set<() => void>();
let inFlightInitUid: string | null = null;

function setStoreState(
  updater: Partial<CommunityStoreState> | ((prev: CommunityStoreState) => CommunityStoreState),
) {
  storeState = typeof updater === "function" ? updater(storeState) : { ...storeState, ...updater };
  listeners.forEach((listener) => listener());
}

function handleApiError(err: unknown, fallbackMessage: string) {
  if (err instanceof ApiError && err.status === 403) {
    toast.error(
      err.message || "Sign in with a full Polaris account to post, vote, or add friends.",
      {
        action: {
          label: "Sign In",
          onClick: () => {
            if (typeof window !== "undefined") {
              window.location.assign("/login");
            }
          },
        },
      },
    );
    return;
  }
  toast.error(err instanceof Error && err.message ? err.message : fallbackMessage);
}

async function initializeForUser(uid: string, isDemo: boolean) {
  if (inFlightInitUid === uid) return;
  inFlightInitUid = uid;

  setStoreState({
    ...INITIAL_STATE,
    activeUid: uid,
    isLoading: true,
    profileLoaded: isDemo,
  });

  try {
    const [circlesRes, statsRes, presenceRes, postsRes, profileRes, friendsRes, scholarsRes] =
      await Promise.all([
        listCircles().catch(() => [] as Circle[]),
        getCommunityStats().catch(() => null),
        getActivePresence().catch(() => null),
        listPosts({ sort: "hot", limit: 20 }).catch(
          () => ({ items: [], next_cursor: null, has_more: false }) as PostListResponse,
        ),
        isDemo
          ? Promise.resolve(null)
          : getMyCommunityProfile().catch((err) => {
              if (err instanceof ApiError && (err.status === 404 || err.status === 401)) {
                return null;
              }
              return null;
            }),
        isDemo ? Promise.resolve([] as FriendConnection[]) : listFriends().catch(() => []),
        isDemo
          ? Promise.resolve([] as ScholarListItem[])
          : listScholars({ limit: 30 }).catch(() => []),
      ]);

    // Abort applying stale results if the user switched before requests settled
    if (storeState.activeUid !== uid) return;

    setStoreState({
      circles: circlesRes,
      stats: statsRes,
      presence: presenceRes,
      posts: postsRes.items,
      nextCursor: postsRes.next_cursor,
      hasMorePosts: postsRes.has_more,
      profile: profileRes,
      profileLoaded: true,
      friends: friendsRes,
      scholars: scholarsRes,
      isLoading: false,
    });
  } finally {
    if (inFlightInitUid === uid) {
      inFlightInitUid = null;
    }
  }
}

export function useCommunityStore() {
  const { user, loading: authLoading, saveCommunityUsername } = useAuth();
  const [snapshot, setSnapshot] = useState<CommunityStoreState>(storeState);

  useEffect(() => {
    const sync = () => setSnapshot(storeState);
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      if (storeState.activeUid !== null) {
        inFlightInitUid = null;
        setStoreState({ ...INITIAL_STATE });
      }
      return;
    }

    const uid = user.uid || user.id;
    const isDemo = Boolean(user.is_demo ?? user.isDemo);
    if (storeState.activeUid !== uid && inFlightInitUid !== uid) {
      void initializeForUser(uid, isDemo);
    }
  }, [authLoading, user]);

  const refreshFeed = useCallback(
    async (overrides?: {
      circleId?: string;
      flair?: string;
      tag?: string;
      search?: string;
      bookmarkedOnly?: boolean;
      sortBy?: SortMode;
    }) => {
      const nextFilters = {
        selectedCircleId: overrides?.circleId ?? storeState.selectedCircleId,
        selectedFlair: overrides?.flair ?? storeState.selectedFlair,
        selectedTag: overrides?.tag ?? storeState.selectedTag,
        searchQuery: overrides?.search ?? storeState.searchQuery,
        bookmarkedOnly: overrides?.bookmarkedOnly ?? storeState.bookmarkedOnly,
        sortBy: overrides?.sortBy ?? storeState.sortBy,
      };
      setStoreState({ ...nextFilters, isLoading: true });
      try {
        const res = await listPosts({
          circle_id: nextFilters.selectedCircleId || undefined,
          flair: nextFilters.selectedFlair,
          tag: nextFilters.selectedTag,
          search: nextFilters.searchQuery,
          bookmarked: nextFilters.bookmarkedOnly || undefined,
          sort: nextFilters.sortBy,
          limit: 20,
        });
        setStoreState({
          posts: res.items,
          nextCursor: res.next_cursor,
          hasMorePosts: res.has_more,
          isLoading: false,
        });
      } catch (err) {
        setStoreState({ isLoading: false });
        handleApiError(err, "Failed to load community posts.");
      }
    },
    [],
  );

  const loadMorePosts = useCallback(async () => {
    if (!storeState.hasMorePosts || !storeState.nextCursor || storeState.isLoadingMore) {
      return;
    }
    setStoreState({ isLoadingMore: true });
    try {
      const res = await listPosts({
        circle_id: storeState.selectedCircleId || undefined,
        flair: storeState.selectedFlair,
        tag: storeState.selectedTag,
        search: storeState.searchQuery,
        bookmarked: storeState.bookmarkedOnly || undefined,
        sort: storeState.sortBy,
        limit: 20,
        cursor: storeState.nextCursor,
      });
      setStoreState((prev) => {
        const seen = new Set(prev.posts.map((p) => p.id));
        const appended = res.items.filter((p) => !seen.has(p.id));
        return {
          ...prev,
          posts: [...prev.posts, ...appended],
          nextCursor: res.next_cursor,
          hasMorePosts: res.has_more,
          isLoadingMore: false,
        };
      });
    } catch (err) {
      setStoreState({ isLoadingMore: false });
      handleApiError(err, "Failed to load more posts.");
    }
  }, []);

  const setSortBy = useCallback(
    (sortBy: SortMode) => {
      void refreshFeed({ sortBy });
    },
    [refreshFeed],
  );

  const setSelectedCircleId = useCallback(
    (circleId: string) => {
      void refreshFeed({ circleId });
    },
    [refreshFeed],
  );

  const setSelectedFlair = useCallback(
    (flair: string) => {
      void refreshFeed({ flair });
    },
    [refreshFeed],
  );

  const setSelectedTag = useCallback(
    (tag: string) => {
      void refreshFeed({ tag });
    },
    [refreshFeed],
  );

  const setSearchQuery = useCallback(
    (search: string) => {
      void refreshFeed({ search });
    },
    [refreshFeed],
  );

  const setBookmarkedOnly = useCallback(
    (bookmarkedOnly: boolean) => {
      void refreshFeed({ bookmarkedOnly });
    },
    [refreshFeed],
  );

  const saveProfile = useCallback(
    async (
      payload: CommunityProfileUpsertPayload,
      username?: string,
    ): Promise<CommunityProfile | null> => {
      setStoreState({ isSubmitting: true });
      try {
        if (username && !user?.username) {
          await saveCommunityUsername(username.replace(/^@/, "").trim());
        }
        const saved = await upsertMyCommunityProfile(payload);
        const [statsRes, scholarsRes] = await Promise.all([
          getCommunityStats().catch(() => storeState.stats),
          listScholars({ limit: 30 }).catch(() => storeState.scholars),
        ]);
        setStoreState({
          profile: saved,
          profileLoaded: true,
          stats: statsRes,
          scholars: scholarsRes,
          isSubmitting: false,
        });
        toast.success("Scholar profile saved.");
        return saved;
      } catch (err) {
        setStoreState({ isSubmitting: false });
        handleApiError(err, "Failed to save scholar profile.");
        return null;
      }
    },
    [saveCommunityUsername, user?.username],
  );

  const addCircle = useCallback(async (payload: CircleCreatePayload): Promise<Circle | null> => {
    setStoreState({ isSubmitting: true });
    try {
      const created = await createCircle(payload);
      setStoreState((prev) => ({
        ...prev,
        circles: [created, ...prev.circles],
        trending: prev.trending
          ? { ...prev.trending, top_circles: [created, ...prev.trending.top_circles] }
          : null,
        profile: prev.profile
          ? {
              ...prev.profile,
              joined_circle_ids: Array.from(
                new Set([...prev.profile.joined_circle_ids, created.id]),
              ),
            }
          : prev.profile,
        isSubmitting: false,
      }));
      toast.success(`Circle "${created.name}" created — you are Admin.`);
      return created;
    } catch (err) {
      setStoreState({ isSubmitting: false });
      handleApiError(err, "Failed to create circle.");
      return null;
    }
  }, []);

  const removeCircle = useCallback(async (circleId: string): Promise<boolean> => {
    const prevCircles = storeState.circles;
    const prevSelected = storeState.selectedCircleId;
    setStoreState((prev) => ({
      ...prev,
      circles: prev.circles.filter((c) => c.id !== circleId),
      selectedCircleId: prev.selectedCircleId === circleId ? "" : prev.selectedCircleId,
      trending: prev.trending
        ? {
            ...prev.trending,
            top_circles: prev.trending.top_circles.filter((c) => c.id !== circleId),
          }
        : null,
    }));
    try {
      await deleteCircle(circleId);
      toast.success("Circle deleted.");
      return true;
    } catch (err) {
      setStoreState({ circles: prevCircles, selectedCircleId: prevSelected });
      handleApiError(err, "Could not delete circle.");
      return false;
    }
  }, []);

  const toggleCircleJoin = useCallback(async (circleId: string) => {
    const prevCircles = storeState.circles;
    const prevTrending = storeState.trending;

    const patchList = (list: Circle[]) =>
      list.map((c) => {
        if (c.id !== circleId) return c;
        const nextJoined = !c.is_joined;
        return {
          ...c,
          is_joined: nextJoined,
          members_count: Math.max(0, c.members_count + (nextJoined ? 1 : -1)),
        };
      });

    setStoreState({
      circles: patchList(prevCircles),
      trending: prevTrending
        ? { ...prevTrending, top_circles: patchList(prevTrending.top_circles) }
        : null,
    });

    try {
      const res = await toggleJoinCircle(circleId);
      const syncServer = (list: Circle[]) =>
        list.map((c) =>
          c.id === res.circle_id
            ? { ...c, is_joined: res.is_joined, members_count: res.members_count }
            : c,
        );
      setStoreState((prev) => ({
        ...prev,
        circles: syncServer(prev.circles),
        trending: prev.trending
          ? { ...prev.trending, top_circles: syncServer(prev.trending.top_circles) }
          : null,
        profile: prev.profile
          ? {
              ...prev.profile,
              joined_circle_ids: res.is_joined
                ? Array.from(new Set([...prev.profile.joined_circle_ids, res.circle_id]))
                : prev.profile.joined_circle_ids.filter((id) => id !== res.circle_id),
            }
          : null,
      }));
    } catch (err) {
      setStoreState({ circles: prevCircles, trending: prevTrending });
      handleApiError(err, "Could not update circle membership.");
    }
  }, []);

  const publishPost = useCallback(
    async (payload: PostCreatePayload): Promise<CommunityPost | null> => {
      setStoreState({ isSubmitting: true });
      try {
        const created = await createPost(payload);
        setStoreState((prev) => ({
          ...prev,
          posts: [created, ...prev.posts],
          circles: prev.circles.map((c) =>
            c.id === created.circle_id ? { ...c, posts_count: c.posts_count + 1 } : c,
          ),
          stats: prev.stats ? { ...prev.stats, total_posts: prev.stats.total_posts + 1 } : null,
          isSubmitting: false,
        }));
        toast.success("Discussion published to community.");
        return created;
      } catch (err) {
        setStoreState({ isSubmitting: false });
        handleApiError(err, "Failed to publish post.");
        return null;
      }
    },
    [],
  );

  const removePost = useCallback(async (postId: string): Promise<boolean> => {
    const prevPosts = storeState.posts;
    setStoreState({ posts: prevPosts.filter((p) => p.id !== postId) });
    try {
      await deletePost(postId);
      toast.success("Post deleted.");
      return true;
    } catch (err) {
      setStoreState({ posts: prevPosts });
      handleApiError(err, "Failed to delete post.");
      return false;
    }
  }, []);

  const castVote = useCallback(async (postId: string, desiredValue: -1 | 0 | 1) => {
    const prevPosts = storeState.posts;
    const prevTrending = storeState.trending;

    const applyOptimistic = (list: CommunityPost[]) =>
      list.map((p) => {
        if (p.id !== postId) return p;
        const oldVote = p.user_vote;
        if (oldVote === desiredValue) return p;
        const upDelta = (desiredValue === 1 ? 1 : 0) - (oldVote === 1 ? 1 : 0);
        const downDelta = (desiredValue === -1 ? 1 : 0) - (oldVote === -1 ? 1 : 0);
        const upvotes = Math.max(0, p.upvotes + upDelta);
        const downvotes = Math.max(0, p.downvotes + downDelta);
        return {
          ...p,
          upvotes,
          downvotes,
          net_score: upvotes - downvotes,
          user_vote: desiredValue,
        };
      });

    setStoreState({
      posts: applyOptimistic(prevPosts),
      trending: prevTrending
        ? { ...prevTrending, ranked_posts: applyOptimistic(prevTrending.ranked_posts) }
        : null,
    });

    try {
      const res = await votePost(postId, desiredValue);
      const syncVote = (list: CommunityPost[]) =>
        list.map((p) =>
          p.id === res.post_id
            ? {
                ...p,
                upvotes: res.upvotes,
                downvotes: res.downvotes,
                net_score: res.net_score,
                user_vote: res.user_vote,
              }
            : p,
        );
      setStoreState((prev) => ({
        ...prev,
        posts: syncVote(prev.posts),
        trending: prev.trending
          ? { ...prev.trending, ranked_posts: syncVote(prev.trending.ranked_posts) }
          : null,
      }));
    } catch (err) {
      setStoreState({ posts: prevPosts, trending: prevTrending });
      handleApiError(err, "Could not update vote.");
    }
  }, []);

  const toggleSavePost = useCallback(async (postId: string) => {
    const prevPosts = storeState.posts;
    setStoreState({
      posts: prevPosts.map((p) =>
        p.id === postId ? { ...p, is_bookmarked: !p.is_bookmarked } : p,
      ),
    });
    try {
      const res = await toggleBookmarkPost(postId);
      setStoreState((prev) => ({
        ...prev,
        posts: prev.posts.map((p) =>
          p.id === res.post_id ? { ...p, is_bookmarked: res.is_bookmarked } : p,
        ),
      }));
      toast.success(res.is_bookmarked ? "Saved to bookmarks." : "Removed from bookmarks.");
    } catch (err) {
      setStoreState({ posts: prevPosts });
      handleApiError(err, "Failed to update bookmark.");
    }
  }, []);

  const forkArtifact = useCallback(async (postId: string): Promise<ForkArtifactResponse | null> => {
    try {
      const res = await forkPostArtifact(postId);
      setStoreState((prev) => ({
        ...prev,
        posts: prev.posts.map((p) =>
          p.id === postId && p.artifact
            ? { ...p, artifact: { ...p.artifact, fork_count: p.artifact.fork_count + 1 } }
            : p,
        ),
      }));
      return res;
    } catch (err) {
      handleApiError(err, "Could not fork shared artifact.");
      return null;
    }
  }, []);

  const flagPost = useCallback(async (postId: string, reason: string): Promise<boolean> => {
    try {
      await reportPost(postId, reason);
      toast.success("Report submitted for moderation review.");
      return true;
    } catch (err) {
      handleApiError(err, "Failed to submit report.");
      return false;
    }
  }, []);

  const loadComments = useCallback(async (postId: string, force = false) => {
    if (!force && storeState.commentsByPost[postId]) return;
    setStoreState((prev) => ({
      ...prev,
      loadingComments: { ...prev.loadingComments, [postId]: true },
    }));
    try {
      const items = await listComments(postId);
      setStoreState((prev) => ({
        ...prev,
        commentsByPost: { ...prev.commentsByPost, [postId]: items },
        loadingComments: { ...prev.loadingComments, [postId]: false },
      }));
    } catch (err) {
      setStoreState((prev) => ({
        ...prev,
        loadingComments: { ...prev.loadingComments, [postId]: false },
      }));
      handleApiError(err, "Failed to load comments.");
    }
  }, []);

  const submitComment = useCallback(
    async (postId: string, body: string): Promise<Comment | null> => {
      try {
        const created = await addComment(postId, body);
        setStoreState((prev) => {
          const existing = prev.commentsByPost[postId] ?? [];
          return {
            ...prev,
            commentsByPost: { ...prev.commentsByPost, [postId]: [...existing, created] },
            posts: prev.posts.map((p) =>
              p.id === postId ? { ...p, comments_count: p.comments_count + 1 } : p,
            ),
          };
        });
        return created;
      } catch (err) {
        handleApiError(err, "Failed to post comment.");
        return null;
      }
    },
    [],
  );

  const fetchScholars = useCallback(
    async (params?: { search?: string; college?: string; my_campus?: boolean; limit?: number }) => {
      try {
        const res = await listScholars(params);
        setStoreState({ scholars: res });
      } catch (err) {
        handleApiError(err, "Failed to load scholars.");
      }
    },
    [],
  );

  const fetchFriends = useCallback(async () => {
    try {
      const res = await listFriends();
      setStoreState({ friends: res });
    } catch (err) {
      handleApiError(err, "Failed to load friend connections.");
    }
  }, []);

  const inviteFriend = useCallback(
    async (targetUsername: string): Promise<FriendConnection | null> => {
      try {
        const created = await sendFriendRequest(targetUsername);
        setStoreState((prev) => {
          const withoutDup = prev.friends.filter((f) => f.pair_id !== created.pair_id);
          return {
            ...prev,
            friends: [created, ...withoutDup],
            scholars: prev.scholars.map((s) =>
              s.user_id === created.peer_user_id ||
              s.username.toLowerCase() === created.peer_username.toLowerCase()
                ? { ...s, connection_status: created.status, pair_id: created.pair_id }
                : s,
            ),
          };
        });
        toast.success(`Connection request sent to @${created.peer_username}.`);
        return created;
      } catch (err) {
        handleApiError(err, "Could not send friend request.");
        return null;
      }
    },
    [],
  );

  const respondToFriend = useCallback(async (pairId: string, action: "accept" | "decline") => {
    const prevFriends = storeState.friends;
    const prevScholars = storeState.scholars;
    try {
      const res = await respondFriendRequest(pairId, action);
      setStoreState((prev) => ({
        ...prev,
        friends:
          action === "decline"
            ? prev.friends.filter((f) => f.pair_id !== pairId)
            : prev.friends.map((f) =>
                f.pair_id === pairId
                  ? { ...f, status: res.status as FriendConnection["status"] }
                  : f,
              ),
        scholars: prev.scholars.map((s) =>
          s.pair_id === pairId
            ? {
                ...s,
                connection_status: action === "accept" ? "friends" : "none",
                pair_id: action === "accept" ? pairId : null,
              }
            : s,
        ),
      }));
      toast.success(
        action === "accept" ? "Scholar added to your study network." : "Request declined.",
      );
    } catch (err) {
      setStoreState({ friends: prevFriends, scholars: prevScholars });
      handleApiError(err, "Failed to update connection.");
    }
  }, []);

  const unfriend = useCallback(async (pairId: string) => {
    const prevFriends = storeState.friends;
    const prevScholars = storeState.scholars;
    setStoreState((prev) => ({
      ...prev,
      friends: prev.friends.filter((f) => f.pair_id !== pairId),
      scholars: prev.scholars.map((s) =>
        s.pair_id === pairId ? { ...s, connection_status: "none", pair_id: null } : s,
      ),
    }));
    try {
      await removeFriend(pairId);
      toast.success("Connection removed.");
    } catch (err) {
      setStoreState({ friends: prevFriends, scholars: prevScholars });
      handleApiError(err, "Could not remove connection.");
    }
  }, []);

  const fetchTrending = useCallback(async () => {
    try {
      const data = await getTrending();
      setStoreState({ trending: data });
    } catch (err) {
      handleApiError(err, "Failed to load trending radar.");
    }
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      const stats = await getCommunityStats();
      setStoreState({ stats });
    } catch {
      // Non-critical sidebar stat refresh
    }
  }, []);

  const heartbeat = useCallback(
    async (payload: PresenceHeartbeatPayload): Promise<ActivePresenceSummary | null> => {
      try {
        const res = await sendPresenceHeartbeat(payload);
        setStoreState((prev) => ({
          ...prev,
          presence: res,
          stats: prev.stats ? { ...prev.stats, active_now: res.total_active } : prev.stats,
        }));
        return res;
      } catch {
        return null;
      }
    },
    [],
  );

  const refreshPresence = useCallback(async (circleId?: string) => {
    try {
      const res = await getActivePresence(circleId);
      setStoreState((prev) => ({
        ...prev,
        presence: res,
        stats: prev.stats ? { ...prev.stats, active_now: res.total_active } : prev.stats,
      }));
    } catch {
      // Non-critical presence refresh
    }
  }, []);

  return {
    ...snapshot,
    authUser: user,
    authLoading,
    refreshFeed,
    loadMorePosts,
    setSortBy,
    setSelectedCircleId,
    setSelectedFlair,
    setSelectedTag,
    setSearchQuery,
    setBookmarkedOnly,
    saveProfile,
    addCircle,
    removeCircle,
    toggleCircleJoin,
    publishPost,
    removePost,
    castVote,
    toggleSavePost,
    forkArtifact,
    flagPost,
    loadComments,
    submitComment,
    fetchScholars,
    fetchFriends,
    inviteFriend,
    respondToFriend,
    unfriend,
    fetchTrending,
    fetchStats,
    heartbeat,
    refreshPresence,
  };
}
