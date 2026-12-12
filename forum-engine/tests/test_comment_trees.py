from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from app.core.pagination import decode_cursor, encode_cursor
from app.core.ranking import build_comment_path, uuid_to_ltree_label
from app.services.comment_service import assemble_comment_tree


def test_ltree_label_and_path_construction() -> None:
    root_id = uuid4()
    child_id = uuid4()

    root_label = uuid_to_ltree_label(root_id)
    assert "-" not in root_label
    assert root_label.startswith("c_")

    root_path = build_comment_path(None, root_id)
    child_path = build_comment_path(root_path, child_id)
    assert child_path == f"{root_path}.{uuid_to_ltree_label(child_id)}"


def test_assemble_comment_tree_preserves_children_on_soft_delete() -> None:
    now = datetime.now(UTC)
    post_id = uuid4()
    root_id = uuid4()
    child_id = uuid4()
    author_id = uuid4()

    rows = [
        {
            "id": root_id,
            "post_id": post_id,
            "author_id": author_id,
            "author_username": "alice",
            "parent_id": None,
            "depth": 0,
            "reply_count": 2,  # 2 total direct replies, only 1 loaded -> has_more_replies=True
            "body_markdown": "Secret deleted comment",
            "score": 4,
            "removed_by_mod": True,
            "created_at": now,
            "deleted_at": now,
        },
        {
            "id": child_id,
            "post_id": post_id,
            "author_id": author_id,
            "author_username": "bob",
            "parent_id": root_id,
            "depth": 1,
            "reply_count": 0,
            "body_markdown": "Child reply remains visible",
            "score": 2,
            "removed_by_mod": False,
            "created_at": now,
            "deleted_at": None,
        },
    ]

    tree = assemble_comment_tree(rows, {str(child_id): 1})
    assert len(tree) == 1
    root = tree[0]
    assert root["is_deleted"] is True
    assert root["author"] is None
    assert root["body_markdown"] == "[removed by moderator]"
    assert root["has_more_replies"] is True
    assert len(root["replies"]) == 1
    assert root["replies"][0]["body_markdown"] == "Child reply remains visible"
    assert root["replies"][0]["viewer_vote"] == 1


def test_cursor_round_trip() -> None:
    payload = {"pinned": False, "score": 12.345, "id": str(uuid4())}
    encoded = encode_cursor(payload)
    assert decode_cursor(encoded) == payload
