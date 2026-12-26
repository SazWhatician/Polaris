from __future__ import annotations

import json
import logging
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal, TypedDict
from uuid import uuid4

from app.core.firebase import get_firestore, is_initialized
from app.models.pathfinder import (
    AgentTraceStep,
    CareerGoal,
    CareerPlan,
    EvidenceSource,
    PathfinderAskResponse,
    ProjectDifficulty,
    RecommendedProject,
    RoadmapPhase,
    SkillGap,
    SkillPriority,
    SkillStatus,
)
from app.repositories.graph_repo import GraphRepository
from app.repositories.syllabus_repo import SyllabusRepository
from app.services.twin_service import TwinService
from langgraph.graph import END, START, StateGraph

logger = logging.getLogger(__name__)

_ROADMAPS_PATH = Path(__file__).resolve().parent.parent / "data" / "career_roadmaps.json"

_STOPWORDS = {
    "and",
    "or",
    "the",
    "of",
    "in",
    "to",
    "for",
    "with",
    "on",
    "a",
    "an",
    "basics",
    "basic",
    "concepts",
    "fundamentals",
    "frameworks",
    "strategies",
    "methods",
    "best",
    "practices",
    "tools",
    "design",
    "systems",
    "system",
}


def load_career_roadmaps() -> list[dict[str, Any]]:
    """Load seed career roadmaps from JSON."""
    if _ROADMAPS_PATH.is_file():
        try:
            return json.loads(_ROADMAPS_PATH.read_text(encoding="utf-8"))
        except Exception as e:
            logger.warning("Failed to load career_roadmaps.json: %s", e)
    return []


def _is_usable_llm(llm_client: Any) -> bool:
    if llm_client is None or not hasattr(llm_client, "complete"):
        return False
    key_pool = getattr(llm_client, "_key_pool", None)
    if key_pool is not None:
        keys = getattr(key_pool, "_keys", None)
        if isinstance(keys, list) and all(k == "unconfigured-local-dev" or not k for k in keys):
            return False
    return True


def _extract_json_object(raw: str) -> dict[str, Any] | None:
    text = (raw or "").strip()
    if not text:
        return None
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        parsed = json.loads(text[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _skill_phrases(skill: str) -> list[str]:
    """Expand compound labels like 'API Design (REST, GraphQL)' into matchable phrases."""
    raw = skill.strip().lower()
    if not raw:
        return []
    phrases: list[str] = [raw]
    for group in re.findall(r"\(([^)]+)\)", raw):
        for part in re.split(r"[/,;&|]+", group):
            cleaned = part.strip()
            if len(cleaned) >= 2:
                phrases.append(cleaned)
    base = re.sub(r"\([^)]*\)", "", raw).strip()
    if base and base != raw:
        phrases.append(base)
        for part in re.split(r"[/,;&|]+|\bor\b", base):
            cleaned = part.strip()
            if len(cleaned) >= 2:
                phrases.append(cleaned)
    seen: set[str] = set()
    unique: list[str] = []
    for p in phrases:
        if p not in seen:
            seen.add(p)
            unique.append(p)
    return unique


def _skill_tokens(text: str) -> set[str]:
    tokens = re.findall(r"[a-z0-9+#.]{2,}", text.lower())
    return {t.strip(".") for t in tokens if t.strip(".") and t not in _STOPWORDS}


def _match_score_against_text(skill: str, candidate: str) -> float:
    """Compute a fuzzy phrase + token overlap score in [0.0, 1.0]."""
    cand_lower = candidate.strip().lower()
    if not cand_lower:
        return 0.0
    for phrase in _skill_phrases(skill):
        if phrase == cand_lower:
            return 1.0
        if len(phrase) >= 3 and (phrase in cand_lower or cand_lower in phrase):
            ratio = min(len(phrase), len(cand_lower)) / max(len(phrase), len(cand_lower))
            return max(0.72, round(ratio, 2))
    skill_toks = _skill_tokens(skill)
    cand_toks = _skill_tokens(candidate)
    if not skill_toks or not cand_toks:
        return 0.0
    overlap = skill_toks & cand_toks
    if not overlap:
        return 0.0
    return round(len(overlap) / max(1, min(len(skill_toks), 3)), 2)


def _status_from_score(score: float) -> SkillStatus:
    if score >= 0.7:
        return "ready"
    if score >= 0.35:
        return "weak"
    return "missing"


def _flatten_syllabus_topics(topics: list[Any], parent_label: str = "") -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for t in topics:
        title = getattr(t, "title", "") or ""
        label = f"{parent_label} > {title}" if parent_label else title
        items.append(
            {
                "id": getattr(t, "id", ""),
                "title": title,
                "label": label,
                "manual_status": getattr(t, "manual_status", "none"),
            }
        )
        children = getattr(t, "children", None) or []
        if children:
            items.extend(_flatten_syllabus_topics(children, label))
    return items


def _fallback_extract_jd_skills(role_title: str, jd_text: str) -> list[str]:
    """Deterministic skill extractor when LLM is unavailable."""
    known_catalog = [
        "Python",
        "TypeScript",
        "JavaScript",
        "Go",
        "Java",
        "C++",
        "SQL",
        "PostgreSQL",
        "MongoDB",
        "Redis",
        "Docker",
        "Kubernetes",
        "AWS",
        "GCP",
        "Azure",
        "CI/CD",
        "Git",
        "REST APIs",
        "GraphQL",
        "React",
        "Next.js",
        "Node.js",
        "FastAPI",
        "PyTorch",
        "TensorFlow",
        "Scikit-Learn",
        "NLP",
        "Computer Vision",
        "LLMs",
        "RAG",
        "System Design",
        "Data Structures & Algorithms",
        "Operating Systems",
        "Networking",
        "Linux",
        "Testing",
        "Security",
        "Observability",
        "Data Pipelines",
        "Statistics",
        "Linear Algebra",
    ]
    haystack = f"{role_title}\n{jd_text}".lower()
    matched = [s for s in known_catalog if s.lower() in haystack]
    if len(matched) >= 4:
        return matched[:14]
    # Pull capitalized bullet tokens / fallback baseline
    candidates = re.findall(r"(?:^|\n)\s*[-*•]\s*([A-Za-z0-9+#/.,() ]{3,42})", jd_text)
    for item in candidates:
        cleaned = item.strip(" .,:;")
        if cleaned and cleaned not in matched:
            matched.append(cleaned)
        if len(matched) >= 10:
            break
    if not matched:
        matched = ["Data Structures & Algorithms", "System Design", "Python", "SQL", "Git", "APIs"]
    return matched[:14]


def _order_by_prerequisites(
    skills: list[str],
    edges: list[tuple[str, str]],
) -> list[str]:
    """Order skills so prerequisite concepts appearing in graph edges come first."""
    if not skills or not edges:
        return skills
    priorities: dict[str, int] = {s: i for i, s in enumerate(skills)}
    prereq_counts: dict[str, int] = dict.fromkeys(skills, 0)
    for src, dst in edges:
        for s in skills:
            if _match_score_against_text(s, src) >= 0.7:
                for t in skills:
                    if t != s and _match_score_against_text(t, dst) >= 0.7:
                        prereq_counts[s] -= 1
                        prereq_counts[t] += 1
    return sorted(skills, key=lambda s: (prereq_counts[s], priorities[s]))


def _safe_difficulty(value: Any) -> ProjectDifficulty:
    if value in ("starter", "intermediate", "capstone"):
        return value
    return "intermediate"


def _safe_priority(value: Any) -> SkillPriority:
    return "recommended" if value == "recommended" else "core"


def _safe_status(value: Any, fallback: SkillStatus) -> SkillStatus:
    if value in ("ready", "weak", "missing"):
        return value
    return fallback


class PathfinderAgentState(TypedDict):
    user_id: str
    career_goal_id: str | None
    custom_role: str | None
    job_description: str | None
    use_rag: bool

    career_goal: dict[str, Any] | None
    twin_data: dict[str, Any] | None
    evidence_bundle: dict[str, Any] | None
    skill_analysis: dict[str, Any] | None
    career_plan: dict[str, Any] | None
    agent_trace: list[dict[str, str]]
    retry_count: int
    used_llm: bool
    error: str | None


class PathfinderAgent:
    """Autonomous multi-tool LangGraph Pathfinder agent with self-verification."""

    def __init__(
        self,
        twin_service: TwinService | None = None,
        graph_repo: GraphRepository | None = None,
        syllabus_repo: SyllabusRepository | None = None,
        embedder: Any = None,
        qdrant_repo: Any = None,
        llm_client: Any = None,
    ) -> None:
        db = get_firestore() if is_initialized() else None
        self.twin_service = twin_service or TwinService(db=db)
        self.graph_repo = graph_repo or GraphRepository(db=db)
        self.syllabus_repo = syllabus_repo or SyllabusRepository(client=db)
        self.embedder = embedder
        self.qdrant_repo = qdrant_repo
        self.llm_client = llm_client

    def _has_llm(self) -> bool:
        return _is_usable_llm(self.llm_client)

    def _trace(
        self,
        state: PathfinderAgentState,
        *,
        step: str,
        tool: str,
        thought: str,
        observation: str,
    ) -> list[dict[str, str]]:
        existing = list(state.get("agent_trace") or [])
        existing.append(
            AgentTraceStep(
                step=step,
                tool=tool,
                thought=thought,
                observation=observation,
            ).model_dump()
        )
        return existing

    async def resolve_goal(self, state: PathfinderAgentState) -> dict[str, Any]:
        """Load preset career goal or autonomously extract structured skills from a custom role/JD."""
        custom_role = (state.get("custom_role") or "").strip()
        job_desc = (state.get("job_description") or "").strip()
        goal_id = (state.get("career_goal_id") or "").strip()
        used_llm = bool(state.get("used_llm"))

        if custom_role or job_desc:
            source: Literal["custom", "jd"] = "jd" if len(job_desc) >= 40 else "custom"
            title = custom_role or "Target Role"
            description = (
                f"Extracted from pasted job description ({len(job_desc)} chars)."
                if source == "jd"
                else f"Custom career roadmap for {title}."
            )
            skills: list[str] = []
            milestones: list[str] = [
                "Core foundations",
                "Applied technical skills",
                "Production & systems",
                "Portfolio capstone",
            ]
            trace_tool = "jd_parser"
            trace_thought = (
                "No preset selected; decomposing the custom target role/job description into "
                "atomic, verifiable skills."
            )

            if self._has_llm():
                prompt = (
                    "You are an expert engineering career architect. Extract a concise, atomic skill "
                    "taxonomy from the target role / job description below. Avoid compound strings "
                    "packed with slashes or parentheses unless necessary — keep skills crisp and searchable.\n\n"
                    f"Target Role: {title}\n"
                    f"Job Description:\n{job_desc[:4000]}\n\n"
                    "Return strict JSON matching this schema:\n"
                    "{\n"
                    '  "title": "Clean Role Title",\n'
                    '  "description": "1-2 sentence role summary",\n'
                    '  "required_skills": ["10 to 14 crisp atomic skills"],\n'
                    '  "milestones": ["4 sequential milestone titles"]\n'
                    "}"
                )
                try:
                    raw = await self.llm_client.complete(
                        prompt, temperature=0.1, max_tokens=700, json_mode=True
                    )
                    parsed = _extract_json_object(raw)
                    if parsed and isinstance(parsed.get("required_skills"), list):
                        skills = [
                            str(s).strip() for s in parsed["required_skills"] if str(s).strip()
                        ][:14]
                        title = str(parsed.get("title") or title).strip()
                        description = str(parsed.get("description") or description).strip()
                        if isinstance(parsed.get("milestones"), list) and parsed["milestones"]:
                            milestones = [
                                str(m).strip() for m in parsed["milestones"] if str(m).strip()
                            ][:5]
                        used_llm = True
                        trace_tool = "llm.extract_role_skills"
                except Exception as exc:
                    logger.warning("pathfinder.resolve_goal_llm_failed: %s", exc)

            if not skills:
                skills = _fallback_extract_jd_skills(title, job_desc)

            slug = re.sub(r"[^a-z0-9]+", "_", title.lower()).strip("_")[:40] or "custom_role"
            roadmap = {
                "id": f"{source}_{slug}",
                "title": title,
                "description": description,
                "source": source,
                "required_skills": skills,
                "recommended_projects": [],
                "milestones": milestones,
            }
            trace = self._trace(
                state,
                step="resolve_goal",
                tool=trace_tool,
                thought=trace_thought,
                observation=f"Resolved '{title}' ({source}) with {len(skills)} atomic skills.",
            )
            return {
                "career_goal": roadmap,
                "agent_trace": trace,
                "used_llm": used_llm,
                "error": None,
            }

        roadmaps = load_career_roadmaps()
        for roadmap in roadmaps:
            if roadmap["id"] == goal_id:
                enriched = {**roadmap, "source": "preset"}
                trace = self._trace(
                    state,
                    step="resolve_goal",
                    tool="career_catalog",
                    thought=f"Loading preset career track '{goal_id}' to inspect required competencies.",
                    observation=(
                        f"Loaded '{enriched['title']}' with {len(enriched.get('required_skills', []))} skills."
                    ),
                )
                return {"career_goal": enriched, "agent_trace": trace, "error": None}

        available = [r["id"] for r in roadmaps]
        return {"error": f"Career goal '{goal_id}' not found. Available: {available}"}

    async def gather_evidence(self, state: PathfinderAgentState) -> dict[str, Any]:
        """Query Academic Twin, Knowledge Graph, Syllabus Coverage, and Qdrant note chunks."""
        if state.get("error"):
            return {}

        user_id = state["user_id"]
        career_goal = state.get("career_goal") or {}
        required_skills: list[str] = list(career_goal.get("required_skills") or [])
        trace = list(state.get("agent_trace") or [])

        # Tool 1: Academic Twin
        twin = await self.twin_service.get_twin(user_id)
        trace.append(
            AgentTraceStep(
                step="gather_evidence",
                tool="twin_service.get_twin",
                thought="Checking Academic Twin for mastered and weak concepts already tracked.",
                observation=(
                    f"Found {len(twin.known_concepts)} known and {len(twin.weak_concepts)} weak concepts "
                    f"across {twin.signals_count} study signals."
                ),
            ).model_dump()
        )

        # Tool 2: Knowledge Graph
        graph = self.graph_repo.get_latest_graph(user_id)
        graph_nodes: list[dict[str, Any]] = []
        graph_edges: list[list[str]] = []
        if graph:
            nodes_by_id = {n.id: n.name for n in graph.nodes}
            graph_nodes = [
                {"id": n.id, "name": n.name, "importance": n.importance_score} for n in graph.nodes
            ]
            for e in graph.edges:
                if e.relation_type == "prerequisite_of":
                    src = nodes_by_id.get(e.source_concept_id, e.source_concept_id)
                    dst = nodes_by_id.get(e.target_concept_id, e.target_concept_id)
                    graph_edges.append([src, dst])
        trace.append(
            AgentTraceStep(
                step="gather_evidence",
                tool="graph_repo.get_latest_graph",
                thought="Reading extracted concept graph nodes and prerequisite edges.",
                observation=f"Loaded {len(graph_nodes)} concept nodes and {len(graph_edges)} prerequisite edges.",
            ).model_dump()
        )

        # Tool 3: Syllabus Coverage
        syllabus_items: list[dict[str, Any]] = []
        try:
            syllabi = await self.syllabus_repo.list(user_id, limit=10)
            for syl in syllabi:
                cov = await self.syllabus_repo.get_coverage(user_id, syl.id)
                topic_scores = cov.topics if cov else {}
                for flat in _flatten_syllabus_topics(syl.tree):
                    tc = topic_scores.get(flat["id"])
                    syllabus_items.append(
                        {
                            "syllabus_name": syl.name,
                            "title": flat["title"],
                            "label": flat["label"],
                            "manual_status": flat["manual_status"],
                            "coverage_score": float(tc.score) if tc else 0.0,
                        }
                    )
        except Exception as exc:
            logger.warning("pathfinder.syllabus_lookup_failed: %s", exc)
        trace.append(
            AgentTraceStep(
                step="gather_evidence",
                tool="syllabus_repo.list_coverage",
                thought="Inspecting syllabus topics and scanned note coverage scores.",
                observation=f"Indexed {len(syllabus_items)} syllabus topics for matching.",
            ).model_dump()
        )

        # Tool 4: Semantic Qdrant Note Retrieval (batched embed)
        qdrant_hits: dict[str, list[dict[str, Any]]] = {}
        qdrant_has_data = False
        if state.get("use_rag", True) and self.embedder and self.qdrant_repo and required_skills:
            try:
                vectors = await self.embedder.embed(required_skills)
                total_hits = 0
                for skill, vec in zip(required_skills, vectors, strict=True):
                    chunks = await self.qdrant_repo.search(
                        user_id=user_id,
                        query_vector=vec,
                        top_k=2,
                    )
                    if chunks:
                        qdrant_has_data = True
                        kept = [
                            {
                                "filename": c.document_filename,
                                "page": c.page_number,
                                "score": round(float(c.score), 3),
                                "snippet": c.text[:180].strip(),
                            }
                            for c in chunks
                            if float(c.score) >= 0.30
                        ]
                        if kept:
                            qdrant_hits[skill] = kept
                            total_hits += len(kept)
                trace.append(
                    AgentTraceStep(
                        step="gather_evidence",
                        tool="qdrant_repo.search",
                        thought="Running batched vector similarity search over user notes for every target skill.",
                        observation=(
                            f"Retrieved {total_hits} relevant note excerpts matching {len(qdrant_hits)}/"
                            f"{len(required_skills)} skills."
                        ),
                    ).model_dump()
                )
            except Exception as exc:
                logger.warning("pathfinder.qdrant_lookup_failed: %s", exc)
                trace.append(
                    AgentTraceStep(
                        step="gather_evidence",
                        tool="qdrant_repo.search",
                        thought="Attempted semantic retrieval over uploaded course notes.",
                        observation=f"Skipped note search due to retrieval error: {exc.__class__.__name__}.",
                    ).model_dump()
                )

        return {
            "twin_data": twin.model_dump(),
            "evidence_bundle": {
                "known_concepts": list(twin.known_concepts),
                "weak_concepts": list(twin.weak_concepts),
                "graph_nodes": graph_nodes,
                "graph_edges": graph_edges,
                "syllabus_items": syllabus_items,
                "qdrant_hits": qdrant_hits,
                "qdrant_has_data": qdrant_has_data,
            },
            "agent_trace": trace,
        }

    async def evaluate_skills(self, state: PathfinderAgentState) -> dict[str, Any]:
        """Score every required skill from multi-source evidence + optional LLM audit pass."""
        if state.get("error"):
            return {}

        career_goal = state.get("career_goal") or {}
        required_skills: list[str] = list(career_goal.get("required_skills") or [])
        bundle = state.get("evidence_bundle") or {}
        known_concepts: list[str] = bundle.get("known_concepts") or []
        weak_concepts: list[str] = bundle.get("weak_concepts") or []
        graph_nodes: list[dict[str, Any]] = bundle.get("graph_nodes") or []
        syllabus_items: list[dict[str, Any]] = bundle.get("syllabus_items") or []
        qdrant_hits: dict[str, list[dict[str, Any]]] = bundle.get("qdrant_hits") or {}
        used_llm = bool(state.get("used_llm"))

        # Map graph node ids -> names for twin lookup
        node_name_by_id = {n["id"]: n["name"] for n in graph_nodes if n.get("id")}
        known_names = [node_name_by_id.get(c, c) for c in known_concepts]
        weak_names = [node_name_by_id.get(c, c) for c in weak_concepts]

        skill_gaps: list[dict[str, Any]] = []
        for skill in required_skills:
            best_score = 0.0
            evidence: list[EvidenceSource] = []

            # 1. Twin known / weak
            for concept in known_names:
                sim = _match_score_against_text(skill, concept)
                if sim >= 0.7:
                    sc = round(min(0.95, 0.8 + 0.15 * sim), 2)
                    best_score = max(best_score, sc)
                    evidence.append(
                        EvidenceSource(
                            source_type="twin",
                            label=f"Twin: {concept}",
                            detail="Tracked as known concept",
                            score=sc,
                        )
                    )
                    break
            for concept in weak_names:
                sim = _match_score_against_text(skill, concept)
                if sim >= 0.7:
                    best_score = max(best_score, 0.45)
                    evidence.append(
                        EvidenceSource(
                            source_type="twin",
                            label=f"Twin (weak): {concept}",
                            detail="Needs reinforcement",
                            score=0.45,
                        )
                    )
                    break

            # 2. Knowledge graph nodes (presence alone indicates partial coverage unless backed elsewhere)
            for node in graph_nodes:
                sim = _match_score_against_text(skill, node.get("name", ""))
                if sim >= 0.7:
                    sc = round(min(0.62, 0.48 + 0.14 * float(node.get("importance", 0.5))), 2)
                    best_score = max(best_score, sc)
                    evidence.append(
                        EvidenceSource(
                            source_type="graph",
                            label=f"Graph: {node.get('name', '')}",
                            detail="Extracted concept in your study graph",
                            score=sc,
                        )
                    )
                    break

            # 3. Syllabus topics & real coverage scores
            best_syl: tuple[float, dict[str, Any]] | None = None
            for item in syllabus_items:
                sim = _match_score_against_text(skill, item.get("title", ""))
                if sim >= 0.65:
                    cov_norm = float(item.get("coverage_score", 0.0)) / 100.0
                    if item.get("manual_status") == "mastered":
                        effective = 0.95
                    elif cov_norm > 0:
                        effective = round(min(0.95, cov_norm), 2)
                    else:
                        effective = 0.4
                    if best_syl is None or effective > best_syl[0]:
                        best_syl = (effective, item)
            if best_syl is not None:
                eff_score, item = best_syl
                best_score = max(best_score, eff_score)
                detail = (
                    "Marked mastered in syllabus"
                    if item.get("manual_status") == "mastered"
                    else f"{round(float(item.get('coverage_score', 0.0)))}% note coverage"
                )
                evidence.append(
                    EvidenceSource(
                        source_type="syllabus",
                        label=f"{item.get('syllabus_name', 'Syllabus')}: {item.get('title', '')}",
                        detail=detail,
                        score=eff_score,
                    )
                )

            # 4. Qdrant vector note matches
            for hit in qdrant_hits.get(skill, [])[:2]:
                raw_sim = float(hit.get("score", 0.0))
                # Normalize typical sentence-transformer cosine similarities (0.30..0.75+)
                norm_score = round(max(0.0, min(0.95, (raw_sim - 0.15) / 0.58)), 2)
                best_score = max(best_score, norm_score)
                evidence.append(
                    EvidenceSource(
                        source_type="notes",
                        label=f"{hit.get('filename', 'Note')} · p.{hit.get('page', 1)}",
                        detail=hit.get("snippet", "")[:140],
                        score=norm_score,
                    )
                )

            # Keep top 3 strongest evidence chips
            evidence.sort(key=lambda e: e.score, reverse=True)
            top_evidence = evidence[:3]
            status = _status_from_score(best_score)

            skill_gaps.append(
                SkillGap(
                    skill=skill,
                    status=status,
                    match_score=round(best_score, 2),
                    priority="core",
                    evidence=top_evidence,
                    action_hint=(
                        "Revise weak spots and test with a short quiz."
                        if status == "weak"
                        else (
                            "Start from fundamentals using resources & RAG notes."
                            if status == "missing"
                            else "Maintain readiness by applying in a portfolio build."
                        )
                    ),
                ).model_dump()
            )

        # Optional LLM audit pass for semantic understanding of partial/indirect matches
        if self._has_llm() and skill_gaps:
            compact_evidence = [
                {
                    "skill": sg["skill"],
                    "baseline_status": sg["status"],
                    "baseline_score": sg["match_score"],
                    "evidence": [f"{e['label']} ({e['detail'][:80]})" for e in sg["evidence"]],
                }
                for sg in skill_gaps
            ]
            prompt = (
                "Audit this student's skill readiness for the role below using ONLY the provided evidence.\n"
                f"Role: {career_goal.get('title', '')}\n"
                f"Skills & Evidence:\n{json.dumps(compact_evidence, ensure_ascii=False)}\n\n"
                "For each skill, classify priority ('core' or 'recommended'), verify status "
                "('ready', 'weak', or 'missing' — do NOT hallucinate mastery without evidence), "
                "and write one short action_hint (max 14 words).\n"
                'Return strict JSON: {"skills": [{"skill": "...", "status": "...", "priority": "...", "action_hint": "..."}]}'
            )
            try:
                raw = await self.llm_client.complete(
                    prompt, temperature=0.1, max_tokens=1100, json_mode=True
                )
                parsed = _extract_json_object(raw)
                if parsed and isinstance(parsed.get("skills"), list):
                    overrides = {
                        str(item.get("skill", "")).strip().lower(): item
                        for item in parsed["skills"]
                        if isinstance(item, dict) and item.get("skill")
                    }
                    for sg in skill_gaps:
                        ov = overrides.get(sg["skill"].strip().lower())
                        if not ov:
                            continue
                        sg["priority"] = _safe_priority(ov.get("priority"))
                        if ov.get("action_hint"):
                            sg["action_hint"] = str(ov["action_hint"]).strip()[:140]
                        # Allow LLM to refine status only when evidence actually exists (prevent hallucinated ready)
                        if sg["evidence"]:
                            sg["status"] = _safe_status(ov.get("status"), sg["status"])
                    used_llm = True
            except Exception as exc:
                logger.warning("pathfinder.evaluate_llm_audit_failed: %s", exc)

        ready_skills = [sg["skill"] for sg in skill_gaps if sg["status"] == "ready"]
        weak_skills = [sg["skill"] for sg in skill_gaps if sg["status"] == "weak"]
        missing_skills = [sg["skill"] for sg in skill_gaps if sg["status"] == "missing"]
        readiness_score = round(len(ready_skills) / max(1, len(skill_gaps)), 2)

        trace = self._trace(
            state,
            step="evaluate_skills",
            tool="llm.audit_skills" if used_llm else "semantic_fuzzy_matcher",
            thought=(
                f"Evaluating {len(required_skills)} skills across Twin, Graph, Syllabus, and Qdrant "
                "using phrase/token matching and evidence verification."
            ),
            observation=(
                f"Readiness {round(readiness_score * 100)}%: {len(ready_skills)} ready, "
                f"{len(weak_skills)} weak, {len(missing_skills)} missing."
            ),
        )

        return {
            "skill_analysis": {
                "skill_gaps": skill_gaps,
                "ready_skills": ready_skills,
                "weak_skills": weak_skills,
                "missing_skills": missing_skills,
                "readiness_score": readiness_score,
            },
            "agent_trace": trace,
            "used_llm": used_llm,
        }

    def _should_retry_search(self, state: PathfinderAgentState) -> str:
        """Self-verification edge: expand queries once when core skills missed despite indexed notes."""
        if state.get("error"):
            return "synthesize_roadmap"
        if int(state.get("retry_count") or 0) >= 1:
            return "synthesize_roadmap"
        bundle = state.get("evidence_bundle") or {}
        if not (
            state.get("use_rag", True)
            and bundle.get("qdrant_has_data")
            and self.embedder
            and self.qdrant_repo
            and self._has_llm()
        ):
            return "synthesize_roadmap"
        analysis = state.get("skill_analysis") or {}
        unmatched_core = [
            sg["skill"]
            for sg in analysis.get("skill_gaps", [])
            if sg.get("priority") == "core"
            and sg.get("status") == "missing"
            and not sg.get("evidence")
        ]
        if unmatched_core:
            return "retry_expanded_search"
        return "synthesize_roadmap"

    async def retry_expanded_search(self, state: PathfinderAgentState) -> dict[str, Any]:
        """Rewrite synonyms for missing core skills and run one focused second Qdrant retrieval pass."""
        user_id = state["user_id"]
        bundle = dict(state.get("evidence_bundle") or {})
        qdrant_hits = dict(bundle.get("qdrant_hits") or {})
        analysis = state.get("skill_analysis") or {}
        targets = [
            sg["skill"]
            for sg in analysis.get("skill_gaps", [])
            if sg.get("status") == "missing" and not sg.get("evidence")
        ][:6]

        expanded_queries: dict[str, str] = {}
        try:
            prompt = (
                "Expand each technical skill into 4-6 synonymous textbook/lecture keywords to improve "
                "semantic note search.\n"
                f"Skills: {json.dumps(targets)}\n"
                'Return strict JSON: {"queries": {"Skill Name": "expanded keywords"}}'
            )
            raw = await self.llm_client.complete(
                prompt, temperature=0.0, max_tokens=400, json_mode=True
            )
            parsed = _extract_json_object(raw)
            if parsed and isinstance(parsed.get("queries"), dict):
                for k, v in parsed["queries"].items():
                    if k in targets and isinstance(v, str) and v.strip():
                        expanded_queries[k] = f"{k} {v.strip()}"
        except Exception as exc:
            logger.warning("pathfinder.retry_expand_failed: %s", exc)

        recovered = 0
        if expanded_queries:
            try:
                skills_list = list(expanded_queries.keys())
                vectors = await self.embedder.embed([expanded_queries[s] for s in skills_list])
                for skill, vec in zip(skills_list, vectors, strict=True):
                    chunks = await self.qdrant_repo.search(
                        user_id=user_id,
                        query_vector=vec,
                        top_k=2,
                    )
                    kept = [
                        {
                            "filename": c.document_filename,
                            "page": c.page_number,
                            "score": round(float(c.score), 3),
                            "snippet": c.text[:180].strip(),
                        }
                        for c in chunks
                        if float(c.score) >= 0.34
                    ]
                    if kept:
                        qdrant_hits[skill] = kept
                        recovered += 1
            except Exception as exc:
                logger.warning("pathfinder.retry_qdrant_failed: %s", exc)

        bundle["qdrant_hits"] = qdrant_hits
        trace = self._trace(
            state,
            step="retry_expanded_search",
            tool="llm.query_rewrite + qdrant_repo.search",
            thought=(
                f"Self-check spotted {len(targets)} unmatched core skills even though notes exist; "
                "rewriting synonym queries for one recovery pass."
            ),
            observation=f"Expanded {len(expanded_queries)} queries and recovered note evidence for {recovered} skills.",
        )
        return {
            "evidence_bundle": bundle,
            "agent_trace": trace,
            "retry_count": int(state.get("retry_count") or 0) + 1,
            "used_llm": True,
        }

    async def synthesize_roadmap(self, state: PathfinderAgentState) -> dict[str, Any]:
        """Compose prerequisite-ordered roadmap phases, adaptive portfolio projects, and action summary."""
        if state.get("error"):
            return {}

        goal_data = state.get("career_goal") or {}
        analysis = state.get("skill_analysis") or {}
        bundle = state.get("evidence_bundle") or {}

        skill_gaps = [SkillGap(**sg) for sg in analysis.get("skill_gaps", [])]
        ready = list(analysis.get("ready_skills") or [])
        weak = list(analysis.get("weak_skills") or [])
        missing = list(analysis.get("missing_skills") or [])
        readiness_score = float(analysis.get("readiness_score") or 0.0)
        used_llm = bool(state.get("used_llm"))

        edges = [(e[0], e[1]) for e in bundle.get("graph_edges", []) if len(e) == 2]
        learning_path = _order_by_prerequisites(weak + missing, edges)

        total = len(skill_gaps)
        title = goal_data.get("title", "this role")
        if readiness_score >= 0.8:
            summary = (
                f"Strong alignment for {title}: {len(ready)}/{total} skills ready. "
                f"Focus on closing the remaining {len(weak) + len(missing)} gaps via capstone builds."
            )
        elif readiness_score >= 0.4:
            summary = (
                f"Solid momentum toward {title}: {len(ready)}/{total} ready, {len(weak)} to tighten, "
                f"{len(missing)} new competencies left."
            )
        else:
            summary = (
                f"Early-stage roadmap for {title}: {len(ready)}/{total} skills verified so far. "
                "Start with Phase 1 core foundations before moving to portfolio builds."
            )

        strengths_summary = (
            f"Verified strengths: {', '.join(ready[:4])}."
            if ready
            else "No fully verified strengths yet — upload course notes or scan a syllabus to detect them."
        )
        next_action = (
            f"Start by reinforcing '{learning_path[0]}' — open Resources or ask RAG Chat for a primer."
            if learning_path
            else "You cover every required skill — focus on shipping a polished capstone project."
        )

        # Default heuristic phases built from milestones
        milestones = list(goal_data.get("milestones") or [])
        phases: list[RoadmapPhase] = []
        if learning_path:
            chunk_size = max(2, (len(learning_path) + 2) // 3)
            phase_labels = [
                (
                    "Reinforce Weak & Core Basics",
                    "Tighten partial matches and prerequisite skills.",
                ),
                ("Build Core Competencies", "Master the highest-priority missing role skills."),
                ("Production & Capstone Polish", "Apply skills together in deployable projects."),
            ]
            for idx in range(0, len(learning_path), chunk_size):
                p_num = len(phases) + 1
                default_title, default_goal = phase_labels[min(p_num - 1, len(phase_labels) - 1)]
                m_title = milestones[p_num - 1] if p_num - 1 < len(milestones) else default_title
                skills_slice = learning_path[idx : idx + chunk_size]
                phases.append(
                    RoadmapPhase(
                        phase=p_num,
                        title=m_title,
                        goal=default_goal,
                        skills=skills_slice,
                        estimated_weeks=max(1, len(skills_slice)),
                    )
                )

        # Default projects from seed data (tagged with overlapping target skills)
        projects: list[RecommendedProject] = []
        for p in goal_data.get("recommended_projects") or []:
            p_text = f"{p.get('title', '')} {p.get('description', '')}"
            matched_targets = [
                sg.skill for sg in skill_gaps if _match_score_against_text(sg.skill, p_text) >= 0.35
            ][:3]
            projects.append(
                RecommendedProject(
                    title=str(p.get("title", "Portfolio Project")),
                    description=str(p.get("description", "")),
                    target_skills=matched_targets or learning_path[:2],
                    difficulty="intermediate",
                    estimated_hours=14,
                )
            )

        # Adaptive LLM synthesis for summary, tailored projects, and roadmap phases
        if self._has_llm():
            prompt = (
                f"You are Polaris Pathfinder, a pragmatic engineering mentor.\n"
                f"Target Role: {title}\n"
                f"Ready Skills: {ready}\n"
                f"Weak Skills: {weak}\n"
                f"Missing Skills: {missing}\n"
                f"Ordered Learning Path: {learning_path}\n\n"
                "Generate a concise, honest, personalized plan in strict JSON:\n"
                "{\n"
                '  "summary": "2 crisp sentences referencing their exact ready/missing balance",\n'
                '  "strengths_summary": "1 sentence",\n'
                '  "next_action": "1 concrete action they should take today",\n'
                '  "projects": [\n'
                '    {"title": "...", "description": "2 sentences bridging ready + missing skills", '
                '"target_skills": ["2-3 skills"], "difficulty": "starter|intermediate|capstone", "estimated_hours": 10}\n'
                "  ],\n"
                '  "phases": [\n'
                '    {"phase": 1, "title": "...", "goal": "1 sentence", "skills": ["subset of learning path"], "estimated_weeks": 2}\n'
                "  ]\n"
                "}\n"
                "Create exactly 3 projects and 2-4 phases."
            )
            try:
                raw = await self.llm_client.complete(
                    prompt, temperature=0.25, max_tokens=1300, json_mode=True
                )
                parsed = _extract_json_object(raw)
                if parsed:
                    if parsed.get("summary"):
                        summary = str(parsed["summary"]).strip()
                    if parsed.get("strengths_summary"):
                        strengths_summary = str(parsed["strengths_summary"]).strip()
                    if parsed.get("next_action"):
                        next_action = str(parsed["next_action"]).strip()
                    if isinstance(parsed.get("projects"), list) and parsed["projects"]:
                        llm_projects: list[RecommendedProject] = []
                        for item in parsed["projects"][:4]:
                            if not isinstance(item, dict) or not item.get("title"):
                                continue
                            hrs = item.get("estimated_hours", 12)
                            try:
                                hrs_int = max(2, min(120, int(hrs)))
                            except (TypeError, ValueError):
                                hrs_int = 12
                            llm_projects.append(
                                RecommendedProject(
                                    title=str(item["title"]).strip()[:100],
                                    description=str(item.get("description") or "").strip()[:360],
                                    target_skills=[
                                        str(s).strip()
                                        for s in (item.get("target_skills") or [])
                                        if str(s).strip()
                                    ][:4],
                                    difficulty=_safe_difficulty(item.get("difficulty")),
                                    estimated_hours=hrs_int,
                                )
                            )
                        if llm_projects:
                            projects = llm_projects
                    if isinstance(parsed.get("phases"), list) and parsed["phases"]:
                        llm_phases: list[RoadmapPhase] = []
                        for i, item in enumerate(parsed["phases"][:5], start=1):
                            if not isinstance(item, dict) or not item.get("title"):
                                continue
                            wks = item.get("estimated_weeks", 1)
                            try:
                                wks_int = max(1, min(24, int(wks)))
                            except (TypeError, ValueError):
                                wks_int = 1
                            llm_phases.append(
                                RoadmapPhase(
                                    phase=i,
                                    title=str(item["title"]).strip()[:80],
                                    goal=str(item.get("goal") or "").strip()[:220],
                                    skills=[
                                        str(s).strip()
                                        for s in (item.get("skills") or [])
                                        if str(s).strip()
                                    ][:8],
                                    estimated_weeks=wks_int,
                                )
                            )
                        if llm_phases:
                            phases = llm_phases
                    used_llm = True
            except Exception as exc:
                logger.warning("pathfinder.synthesize_llm_failed: %s", exc)

        if not projects:
            projects = [
                RecommendedProject(
                    title=f"{title} Starter Build",
                    description=(
                        f"Build a focused working prototype exercising {', '.join(learning_path[:3]) or title}."
                    ),
                    target_skills=learning_path[:3],
                    difficulty="starter",
                    estimated_hours=10,
                )
            ]

        trace = self._trace(
            state,
            step="synthesize_roadmap",
            tool="llm.roadmap_planner" if used_llm else "prerequisite_phase_builder",
            thought=(
                "Ordering learning path with prerequisite graph edges and generating adaptive "
                "projects and milestone phases."
            ),
            observation=(
                f"Produced {len(phases)} phases and {len(projects)} portfolio projects "
                f"({'LLM-tailored' if used_llm else 'heuristic fallback'})."
            ),
        )

        career_goal = CareerGoal(
            id=goal_data.get("id", ""),
            title=title,
            description=goal_data.get("description", ""),
            source=goal_data.get("source", "preset"),
            required_skills=goal_data.get("required_skills", []),
            recommended_projects=projects,
            milestones=milestones,
        )

        plan = CareerPlan(
            plan_id=f"pf-{uuid4().hex[:10]}",
            career_goal=career_goal,
            skill_gaps=skill_gaps,
            ready_skills=ready,
            weak_skills=weak,
            missing_skills=missing,
            readiness_score=readiness_score,
            recommended_projects=projects,
            learning_path=learning_path,
            roadmap_phases=phases,
            agent_trace=[AgentTraceStep(**t) for t in trace],
            strengths_summary=strengths_summary,
            next_action=next_action,
            summary=summary,
            used_llm=used_llm,
            updated_at=datetime.now(UTC).isoformat(),
        )

        return {"career_plan": plan.model_dump(), "agent_trace": trace, "used_llm": used_llm}

    async def answer_followup(
        self,
        *,
        user_id: str,
        plan: CareerPlan,
        question: str,
    ) -> PathfinderAskResponse:
        """Answer a follow-up question grounded in the active CareerPlan + optional note excerpts."""
        note_snippets: list[str] = []
        used_notes = False
        if self.embedder and self.qdrant_repo:
            try:
                vec = await self.embedder.embed_one(question)
                chunks = await self.qdrant_repo.search(user_id=user_id, query_vector=vec, top_k=3)
                for c in chunks:
                    if float(c.score) >= 0.30:
                        used_notes = True
                        note_snippets.append(
                            f"- {c.document_filename} p.{c.page_number}: {c.text[:220].strip()}"
                        )
            except Exception as exc:
                logger.warning("pathfinder.ask_qdrant_failed: %s", exc)

        referenced = [
            sg.skill
            for sg in plan.skill_gaps
            if _match_score_against_text(sg.skill, question) >= 0.45
        ][:4]

        if self._has_llm():
            prompt = (
                "You are Polaris Pathfinder AI, a direct and practical career mentor.\n"
                f"Active Goal: {plan.career_goal.title} ({round(plan.readiness_score * 100)}% ready)\n"
                f"Ready Skills: {plan.ready_skills}\n"
                f"Weak Skills: {plan.weak_skills}\n"
                f"Missing Skills: {plan.missing_skills}\n"
                f"Next Recommended Action: {plan.next_action}\n"
                f"Relevant User Note Excerpts:\n"
                + ("\n".join(note_snippets) if note_snippets else "None retrieved.")
                + f"\n\nStudent Question: {question}\n\n"
                "Answer concisely in 3-6 sentences or tight bullet points grounded strictly in the plan and notes."
            )
            try:
                answer = (
                    await self.llm_client.complete(prompt, temperature=0.2, max_tokens=500)
                ).strip()
                if answer:
                    return PathfinderAskResponse(
                        answer=answer,
                        referenced_skills=referenced,
                        used_notes=used_notes,
                        used_llm=True,
                    )
            except Exception as exc:
                logger.warning("pathfinder.ask_llm_failed: %s", exc)

        # Honest deterministic fallback
        focus = referenced or plan.learning_path[:3]
        focus_text = ", ".join(focus) if focus else "your capstone project"
        notes_line = (
            f" I also found {len(note_snippets)} relevant excerpt(s) in your uploaded notes."
            if note_snippets
            else ""
        )
        return PathfinderAskResponse(
            answer=(
                f"For {plan.career_goal.title} ({round(plan.readiness_score * 100)}% ready), "
                f"prioritize {focus_text} next.{notes_line} Open Resources on any skill row for "
                "curated lectures or click Ask RAG to study directly from your uploaded PDFs."
            ),
            referenced_skills=referenced,
            used_notes=used_notes,
            used_llm=False,
        )

    def compile(self, checkpointer: Any = None) -> Any:
        workflow = StateGraph(PathfinderAgentState)
        workflow.add_node("resolve_goal", self.resolve_goal)
        workflow.add_node("gather_evidence", self.gather_evidence)
        workflow.add_node("evaluate_skills", self.evaluate_skills)
        workflow.add_node("retry_expanded_search", self.retry_expanded_search)
        workflow.add_node("synthesize_roadmap", self.synthesize_roadmap)

        workflow.add_edge(START, "resolve_goal")
        workflow.add_edge("resolve_goal", "gather_evidence")
        workflow.add_edge("gather_evidence", "evaluate_skills")
        workflow.add_conditional_edges(
            "evaluate_skills",
            self._should_retry_search,
            {
                "retry_expanded_search": "retry_expanded_search",
                "synthesize_roadmap": "synthesize_roadmap",
            },
        )
        workflow.add_edge("retry_expanded_search", "evaluate_skills")
        workflow.add_edge("synthesize_roadmap", END)

        return workflow.compile(checkpointer=checkpointer)
