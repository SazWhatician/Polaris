import math
from uuid import UUID

EPOCH_ANCHOR = 1704067200.0  # 2024-01-01T00:00:00Z


def uuid_to_ltree_label(uid: UUID) -> str:
    """Converts a UUID into a valid PostgreSQL ltree label (alphanumeric + underscore)."""
    return f"c_{uid.hex}"


def build_comment_path(parent_path: str | None, comment_id: UUID) -> str:
    label = uuid_to_ltree_label(comment_id)
    return f"{parent_path}.{label}" if parent_path else label


def calculate_hot_score(score: int, created_at_epoch: float) -> float:
    order = math.log10(max(abs(score), 1))
    sign = 1 if score > 0 else (-1 if score < 0 else 0)
    seconds = created_at_epoch - EPOCH_ANCHOR
    return round(sign * order + seconds / 45000.0, 7)


def calculate_wilson_score(upvotes: int, downvotes: int, z: float = 1.96) -> float:
    """Lower bound of Wilson score confidence interval for 'Best' comment sort."""
    n = upvotes + downvotes
    if n <= 0:
        return 0.0
    p = upvotes / n
    z2 = z * z
    numerator = p + (z2 / (2 * n)) - z * math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)
    denominator = 1 + (z2 / n)
    return round(max(0.0, numerator / denominator), 7)
