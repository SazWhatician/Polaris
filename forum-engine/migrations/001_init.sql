CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";
CREATE EXTENSION IF NOT EXISTS "ltree";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- Enums
CREATE TYPE global_role_enum AS ENUM ('user', 'admin');
CREATE TYPE visibility_enum AS ENUM ('public', 'restricted', 'private');
CREATE TYPE member_role_enum AS ENUM ('member', 'moderator', 'owner');
CREATE TYPE post_type_enum AS ENUM ('text', 'link', 'media');
CREATE TYPE target_type_enum AS ENUM ('post', 'comment');
CREATE TYPE report_status_enum AS ENUM ('open', 'resolved', 'dismissed');
CREATE TYPE mod_action_enum AS ENUM (
    'remove_post', 'restore_post', 'lock_post', 'unlock_post',
    'pin_post', 'unpin_post', 'remove_comment', 'ban_user', 'unban_user'
);

-- 1. Users & Refresh Tokens
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username CITEXT NOT NULL UNIQUE CHECK (username ~ '^[a-zA-Z0-9_]{3,24}$'),
    email CITEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    avatar_url TEXT,
    bio VARCHAR(300) DEFAULT '',
    post_karma INT NOT NULL DEFAULT 0,
    comment_karma INT NOT NULL DEFAULT 0,
    global_role global_role_enum NOT NULL DEFAULT 'user',
    is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE refresh_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id) WHERE revoked_at IS NULL;

-- 2. Communities & Memberships
CREATE TABLE communities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug CITEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-zA-Z0-9_]{3,32}$'),
    title VARCHAR(100) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    rules JSONB NOT NULL DEFAULT '[]'::jsonb,
    visibility visibility_enum NOT NULL DEFAULT 'public',
    member_count INT NOT NULL DEFAULT 0 CHECK (member_count >= 0),
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_communities_slug_trgm ON communities USING GIN (slug gin_trgm_ops);

CREATE TABLE community_memberships (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    community_id UUID NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    role member_role_enum NOT NULL DEFAULT 'member',
    is_banned BOOLEAN NOT NULL DEFAULT FALSE,
    ban_reason TEXT,
    ban_expires_at TIMESTAMPTZ,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, community_id)
);
CREATE INDEX idx_memberships_community_role ON community_memberships(community_id, role);

-- 3. Posts
CREATE TABLE posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id UUID NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id),
    title VARCHAR(300) NOT NULL,
    post_type post_type_enum NOT NULL,
    body_markdown TEXT,
    link_url TEXT,
    media_metadata JSONB,
    upvotes INT NOT NULL DEFAULT 1,
    downvotes INT NOT NULL DEFAULT 0,
    score INT NOT NULL DEFAULT 1,
    comment_count INT NOT NULL DEFAULT 0 CHECK (comment_count >= 0),
    hot_score DOUBLE PRECISION NOT NULL,
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    is_nsfw BOOLEAN NOT NULL DEFAULT FALSE,
    removed_by_mod BOOLEAN NOT NULL DEFAULT FALSE,
    search_vector TSVECTOR GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(body_markdown, '')), 'B')
    ) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_post_payload CHECK (
        (post_type = 'text') OR
        (post_type = 'link' AND link_url IS NOT NULL) OR
        (post_type = 'media' AND media_metadata IS NOT NULL)
    )
);

-- Keyset feed indexes (all end with id DESC as deterministic tie-breaker)
CREATE INDEX idx_posts_comm_hot ON posts(community_id, is_pinned DESC, hot_score DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_posts_comm_new ON posts(community_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_posts_comm_top ON posts(community_id, score DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_posts_global_hot ON posts(hot_score DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_posts_author ON posts(author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_posts_search ON posts USING GIN (search_vector);

-- 4. Nested Comments (ltree materialized path + parent_id)
CREATE TABLE comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id),
    parent_id UUID REFERENCES comments(id) ON DELETE CASCADE,
    path LTREE NOT NULL,
    depth SMALLINT NOT NULL DEFAULT 0 CHECK (depth >= 0 AND depth <= 50),
    reply_count INT NOT NULL DEFAULT 0 CHECK (reply_count >= 0),
    body_markdown TEXT NOT NULL,
    upvotes INT NOT NULL DEFAULT 1,
    downvotes INT NOT NULL DEFAULT 0,
    score INT NOT NULL DEFAULT 1,
    wilson_score DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    removed_by_mod BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_comments_path_gist ON comments USING GIST (path);
CREATE INDEX idx_comments_top_best ON comments(post_id, wilson_score DESC, id DESC) WHERE parent_id IS NULL;
CREATE INDEX idx_comments_top_new ON comments(post_id, created_at DESC, id DESC) WHERE parent_id IS NULL;
CREATE INDEX idx_comments_author ON comments(author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;

-- 5. Votes (Split tables for strict FK enforcement)
CREATE TABLE post_votes (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    value SMALLINT NOT NULL CHECK (value IN (-1, 1)),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, post_id)
);

CREATE TABLE comment_votes (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    comment_id UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    value SMALLINT NOT NULL CHECK (value IN (-1, 1)),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, comment_id)
);

-- 6. Reports & Moderation Audit Log
CREATE TABLE reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id UUID NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL REFERENCES users(id),
    target_type target_type_enum NOT NULL,
    target_id UUID NOT NULL,
    reason VARCHAR(500) NOT NULL,
    status report_status_enum NOT NULL DEFAULT 'open',
    resolved_by UUID REFERENCES users(id),
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_reports_queue ON reports(community_id, status, created_at ASC);

CREATE TABLE moderation_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id UUID NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    moderator_id UUID NOT NULL REFERENCES users(id),
    action mod_action_enum NOT NULL,
    target_id UUID NOT NULL,
    reason VARCHAR(500),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_mod_logs_comm ON moderation_logs(community_id, created_at DESC);
