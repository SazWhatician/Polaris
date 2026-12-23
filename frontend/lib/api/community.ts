import { api } from "./client";

export type PostFlair =
  "Notes & Cheatsheets" | "Study Groups" | "Exam Prep" | "Discussions" | "Q&A";

export type SortMode = "hot" | "new" | "top";
export type ArtifactKind = "syllabus" | "document" | "none";

export interface CommunityProfile {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  college: string;
  course: string;
  year: string;
  bio: string;
  is_edu_verified: boolean;
  joined_circle_ids: string[];
  updated_at: string;
}

export interface CommunityProfileUpsertPayload {
  display_name: string;
  college: string;
  course: string;
  year: string;
  bio: string;
}

export interface ScholarListItem extends CommunityProfile {
  connection_status: "none" | "friends" | "pending_sent" | "pending_received";
  pair_id: string | null;
}

export interface Circle {
  id: string;
  slug: string;
  name: string;
  description: string;
  campus: string | null;
  created_by: string;
  created_by_username: string;
  admin_ids: string[];
  members_count: number;
  posts_count: number;
  is_joined: boolean;
  is_admin: boolean;
}

export interface CircleCreatePayload {
  name: string;
  description: string;
  campus?: string | null;
}

export interface SharedArtifactRef {
  kind: ArtifactKind;
  source_id: string | null;
  title: string;
  subtitle: string;
  snapshot_payload?: Record<string, unknown> | null;
  fork_count: number;
}

export interface PostCreatePayload {
  circle_id: string;
  title: string;
  body: string;
  flair: PostFlair;
  tags: string[];
  artifact_kind: ArtifactKind;
  artifact_source_id?: string | null;
}

export interface CommunityPost {
  id: string;
  circle_id: string;
  circle_name: string;
  author_id: string;
  author_username: string;
  author_display_name: string;
  author_avatar_url: string | null;
  author_college: string;
  title: string;
  body: string;
  flair: PostFlair;
  tags: string[];
  artifact: SharedArtifactRef | null;
  upvotes: number;
  downvotes: number;
  net_score: number;
  comments_count: number;
  user_vote: -1 | 0 | 1;
  is_bookmarked: boolean;
  is_deleted: boolean;
  created_at: string;
}

export interface PostListResponse {
  items: CommunityPost[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface Comment {
  id: string;
  post_id: string;
  author_id: string;
  author_username: string;
  author_display_name: string;
  author_avatar_url: string | null;
  body: string;
  created_at: string;
}

export interface VoteResponse {
  post_id: string;
  upvotes: number;
  downvotes: number;
  net_score: number;
  user_vote: -1 | 0 | 1;
}

export interface BookmarkResponse {
  post_id: string;
  is_bookmarked: boolean;
}

export interface ForkArtifactResponse {
  kind: ArtifactKind;
  created_id?: string;
  redirect_url?: string;
  download_url?: string;
  filename?: string;
}

export interface FriendConnection {
  pair_id: string;
  peer_user_id: string;
  peer_username: string;
  peer_display_name: string;
  peer_avatar_url: string | null;
  peer_college: string;
  peer_course: string;
  status: "friends" | "pending_sent" | "pending_received";
  updated_at: string;
}

export interface PresenceHeartbeatPayload {
  circle_id: string;
  activity: "studying" | "pomodoro_focus" | "pomodoro_break" | "browsing";
  topic_label: string;
}

export interface ActivePeerEntry {
  username: string;
  display_name: string;
  circle_id: string;
  activity: string;
  topic_label: string;
}

export interface ActivePresenceSummary {
  total_active: number;
  by_circle: Record<string, number>;
  active_peers: ActivePeerEntry[];
}

export interface CommunityStatsResponse {
  total_scholars: number;
  active_now: number;
  total_posts: number;
  current_term: string;
}

export interface TrendingTag {
  tag: string;
  count: number;
}

export interface TrendingResponse {
  tags: TrendingTag[];
  top_circles: Circle[];
  ranked_posts: CommunityPost[];
}

export const COLLEGES: string[] = [
  "Stanford University",
  "Massachusetts Institute of Technology (MIT)",
  "UC Berkeley",
  "Carnegie Mellon University (CMU)",
  "IIT Bombay",
  "IIT Delhi",
  "Oxford University",
  "Harvard University",
  "Georgia Tech",
  "University of Washington",
  "National University of Singapore (NUS)",
  "Princeton University",
  "ETH Zurich",
  "Other / Global Academy",
];

export const COURSES: string[] = [
  "B.S. Computer Science & AI",
  "M.S. Artificial Intelligence & ML",
  "B.Tech Electrical & Computer Engineering",
  "Data Science & Applied Statistics",
  "Software Engineering & Systems",
  "Mathematics & Quantum Computing",
  "Mechanical & Robotics Engineering",
  "Biomedical Engineering",
  "Cybersecurity & Cloud Systems",
  "Physics & Quantitative Finance",
];

export const YEARS: string[] = [
  "1st Year (Freshman)",
  "2nd Year (Sophomore)",
  "3rd Year (Junior)",
  "4th Year (Senior)",
  "Master's Degree Candidate",
  "PhD & Doctoral Scholar",
];

export async function getCommunityStats(): Promise<CommunityStatsResponse> {
  return api<CommunityStatsResponse>("/api/community/stats");
}

export async function getMyCommunityProfile(): Promise<CommunityProfile> {
  return api<CommunityProfile>("/api/community/profile/me");
}

export async function upsertMyCommunityProfile(
  payload: CommunityProfileUpsertPayload,
): Promise<CommunityProfile> {
  return api<CommunityProfile>("/api/community/profile/me", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function listCircles(): Promise<Circle[]> {
  return api<Circle[]>("/api/community/circles");
}

export async function createCircle(payload: CircleCreatePayload): Promise<Circle> {
  return api<Circle>("/api/community/circles", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteCircle(circleId: string): Promise<void> {
  await api<void>(`/api/community/circles/${encodeURIComponent(circleId)}`, {
    method: "DELETE",
  });
}

export async function toggleJoinCircle(
  circleId: string,
): Promise<{ circle_id: string; is_joined: boolean; members_count: number }> {
  return api<{ circle_id: string; is_joined: boolean; members_count: number }>(
    `/api/community/circles/${encodeURIComponent(circleId)}/join`,
    { method: "POST" },
  );
}

export async function listPosts(
  params: {
    circle_id?: string;
    flair?: string;
    tag?: string;
    search?: string;
    bookmarked?: boolean;
    sort?: SortMode;
    limit?: number;
    cursor?: string | null;
  } = {},
): Promise<PostListResponse> {
  const qs = new URLSearchParams();
  if (params.circle_id) qs.set("circle_id", params.circle_id);
  if (params.flair && params.flair !== "All") qs.set("flair", params.flair);
  if (params.tag && params.tag !== "All") qs.set("tag", params.tag);
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.bookmarked) qs.set("bookmarked", "true");
  if (params.sort) qs.set("sort", params.sort);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.cursor) qs.set("cursor", params.cursor);
  const query = qs.toString();
  return api<PostListResponse>(`/api/community/posts${query ? `?${query}` : ""}`);
}

export async function createPost(payload: PostCreatePayload): Promise<CommunityPost> {
  return api<CommunityPost>("/api/community/posts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deletePost(postId: string): Promise<void> {
  await api<void>(`/api/community/posts/${encodeURIComponent(postId)}`, { method: "DELETE" });
}

export async function votePost(postId: string, value: -1 | 0 | 1): Promise<VoteResponse> {
  return api<VoteResponse>(`/api/community/posts/${encodeURIComponent(postId)}/vote`, {
    method: "POST",
    body: JSON.stringify({ value }),
  });
}

export async function toggleBookmarkPost(postId: string): Promise<BookmarkResponse> {
  return api<BookmarkResponse>(`/api/community/posts/${encodeURIComponent(postId)}/bookmark`, {
    method: "POST",
  });
}

export async function forkPostArtifact(postId: string): Promise<ForkArtifactResponse> {
  return api<ForkArtifactResponse>(`/api/community/posts/${encodeURIComponent(postId)}/fork`, {
    method: "POST",
  });
}

export async function reportPost(
  postId: string,
  reason: string,
): Promise<{ report_id: string; status: string }> {
  return api<{ report_id: string; status: string }>(
    `/api/community/posts/${encodeURIComponent(postId)}/report`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export async function listComments(postId: string): Promise<Comment[]> {
  return api<Comment[]>(`/api/community/posts/${encodeURIComponent(postId)}/comments`);
}

export async function addComment(postId: string, body: string): Promise<Comment> {
  return api<Comment>(`/api/community/posts/${encodeURIComponent(postId)}/comments`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

export async function listScholars(
  params: {
    search?: string;
    college?: string;
    my_campus?: boolean;
    limit?: number;
  } = {},
): Promise<ScholarListItem[]> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.college && params.college !== "All") qs.set("college", params.college);
  if (params.my_campus) qs.set("my_campus", "true");
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return api<ScholarListItem[]>(`/api/community/scholars${query ? `?${query}` : ""}`);
}

export async function listFriends(): Promise<FriendConnection[]> {
  return api<FriendConnection[]>("/api/community/friends");
}

export async function sendFriendRequest(targetUsername: string): Promise<FriendConnection> {
  return api<FriendConnection>("/api/community/friends/request", {
    method: "POST",
    body: JSON.stringify({ target_username: targetUsername.replace(/^@/, "") }),
  });
}

export async function respondFriendRequest(
  pairId: string,
  action: "accept" | "decline",
): Promise<{ pair_id: string; status: string }> {
  return api<{ pair_id: string; status: string }>(
    `/api/community/friends/${encodeURIComponent(pairId)}/respond`,
    {
      method: "POST",
      body: JSON.stringify({ action }),
    },
  );
}

export async function removeFriend(pairId: string): Promise<void> {
  await api<void>(`/api/community/friends/${encodeURIComponent(pairId)}`, { method: "DELETE" });
}

export async function getTrending(): Promise<TrendingResponse> {
  return api<TrendingResponse>("/api/community/trending");
}

export async function sendPresenceHeartbeat(
  payload: PresenceHeartbeatPayload,
): Promise<ActivePresenceSummary> {
  return api<ActivePresenceSummary>("/api/community/presence/heartbeat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getActivePresence(circleId?: string): Promise<ActivePresenceSummary> {
  const qs = circleId ? `?circle_id=${encodeURIComponent(circleId)}` : "";
  return api<ActivePresenceSummary>(`/api/community/presence/active${qs}`);
}

export interface CommunityChatMessage {
  id: string;
  channel_id: string;
  author_id: string;
  author_username: string;
  author_display_name: string;
  author_avatar_url: string | null;
  body: string;
  created_at: string;
}

export async function listChatMessages(
  channelId = "commons",
  limit = 50,
): Promise<CommunityChatMessage[]> {
  const qs = new URLSearchParams({ channel_id: channelId, limit: String(limit) });
  return api<CommunityChatMessage[]>(`/api/community/chat?${qs.toString()}`);
}

export async function sendChatMessage(
  channelId: string,
  body: string,
): Promise<CommunityChatMessage> {
  return api<CommunityChatMessage>("/api/community/chat", {
    method: "POST",
    body: JSON.stringify({ channel_id: channelId, body }),
  });
}

export async function deleteChatMessage(messageId: string, channelId = "commons"): Promise<void> {
  const qs = new URLSearchParams({ channel_id: channelId });
  await api<void>(`/api/community/chat/${encodeURIComponent(messageId)}?${qs.toString()}`, {
    method: "DELETE",
  });
}

