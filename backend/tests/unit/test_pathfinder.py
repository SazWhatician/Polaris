from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any

import pytest
from app.agents.pathfinder_agent import PathfinderAgent, load_career_roadmaps
from app.models.graph import ConceptNode, KnowledgeGraph
from app.models.twin import AcademicTwin
from app.repositories.pathfinder_repo import PathfinderRepository


class _FakeTwinService:
    def __init__(self, known: list[str] | None = None, weak: list[str] | None = None) -> None:
        self._twin = AcademicTwin(
            user_id="u1",
            known_concepts=known or [],
            weak_concepts=weak or [],
            missing_concepts=[],
            signals_count=3,
        )

    async def get_twin(self, user_id: str) -> AcademicTwin:
        return self._twin


class _FakeGraphRepo:
    def __init__(self, graph: KnowledgeGraph | None = None) -> None:
        self._graph = graph

    def get_latest_graph(self, user_id: str) -> KnowledgeGraph | None:
        return self._graph


class _FakeSyllabusRepo:
    async def list(self, user_id: str, limit: int = 50) -> list[Any]:
        return []

    async def get_coverage(self, user_id: str, syllabus_id: str) -> Any:
        return None


class _FakeEmbedder:
    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    async def embed(self, texts: list[str]) -> list[list[float]]:
        self.calls.append(list(texts))
        return [[0.1, 0.2] for _ in texts]

    async def embed_one(self, text: str) -> list[float]:
        return [0.1, 0.2]


class _FakeQdrantRepo:
    def __init__(self) -> None:
        self.search_calls = 0

    async def search(
        self, *, user_id: str, query_vector: list[float], top_k: int, document_ids: Any = None
    ) -> list[Any]:
        self.search_calls += 1
        # First pass matches Docker (1st call) and misses Message Queues; retry pass recovers it
        if self.search_calls == 1:
            return [
                SimpleNamespace(
                    document_filename="devops_notes.pdf",
                    page_number=4,
                    score=0.72,
                    text="Docker container images and docker-compose deployment basics.",
                )
            ]
        if self.search_calls == 2:
            return []
        return [
            SimpleNamespace(
                document_filename="distributed_sys.pdf",
                page_number=11,
                score=0.68,
                text="RabbitMQ and Kafka event queues handle asynchronous background workers.",
            )
        ]


class _FakeLLM:
    def __init__(self) -> None:
        self.prompts: list[str] = []

    async def complete(
        self,
        prompt: str,
        *,
        temperature: float = 0.0,
        max_tokens: int = 1024,
        json_mode: bool = False,
    ) -> str:
        self.prompts.append(prompt)
        if "Extract a concise, atomic skill" in prompt:
            return json.dumps(
                {
                    "title": "Backend Platform Engineer",
                    "description": "Owns APIs, containers, and async messaging.",
                    "required_skills": ["Docker", "Message Queues"],
                    "milestones": ["Containers", "Async systems"],
                }
            )
        if "Audit this student's skill readiness" in prompt:
            return json.dumps(
                {
                    "skills": [
                        {
                            "skill": "Docker",
                            "status": "ready",
                            "priority": "core",
                            "action_hint": "Keep using Docker in a capstone service.",
                        },
                        {
                            "skill": "Message Queues",
                            "status": "missing",
                            "priority": "core",
                            "action_hint": "Study RabbitMQ or Kafka fundamentals.",
                        },
                    ]
                }
            )
        if "Expand each technical skill into 4-6 synonymous" in prompt:
            return json.dumps({"queries": {"Message Queues": "RabbitMQ Kafka Celery pub sub"}})
        if "Generate a concise, honest, personalized plan" in prompt:
            return json.dumps(
                {
                    "summary": "Docker is verified from your notes; Message Queues was recovered on retry.",
                    "strengths_summary": "Docker fundamentals are strong.",
                    "next_action": "Build a small worker queue with RabbitMQ and Docker.",
                    "projects": [
                        {
                            "title": "Dockerized Async Worker",
                            "description": "Pair Docker Compose with a Redis or RabbitMQ consumer.",
                            "target_skills": ["Docker", "Message Queues"],
                            "difficulty": "intermediate",
                            "estimated_hours": 10,
                        }
                    ],
                    "phases": [
                        {
                            "phase": 1,
                            "title": "Async Foundations",
                            "goal": "Learn queue semantics and retries.",
                            "skills": ["Message Queues"],
                            "estimated_weeks": 2,
                        }
                    ],
                }
            )
        return "Focus on Docker Compose plus a small RabbitMQ worker this week."


def test_load_career_roadmaps() -> None:
    roadmaps = load_career_roadmaps()
    assert len(roadmaps) >= 4
    goal_ids = [r["id"] for r in roadmaps]
    assert "ml_engineer" in goal_ids
    assert "backend_engineer" in goal_ids


@pytest.mark.asyncio
async def test_pathfinder_agent_execution() -> None:
    agent = PathfinderAgent(
        twin_service=_FakeTwinService(),
        graph_repo=_FakeGraphRepo(),
        syllabus_repo=_FakeSyllabusRepo(),
    )
    graph = agent.compile()

    result = await graph.ainvoke(
        {
            "user_id": "test_user_pathfinder",
            "career_goal_id": "ml_engineer",
            "career_goal": None,
            "twin_data": None,
            "skill_analysis": None,
            "career_plan": None,
            "error": None,
        }
    )

    assert result.get("error") is None
    plan = result.get("career_plan")
    assert plan is not None
    assert plan["career_goal"]["id"] == "ml_engineer"
    assert plan["used_llm"] is False
    assert len(plan["agent_trace"]) >= 4
    assert len(plan["roadmap_phases"]) >= 1


@pytest.mark.asyncio
async def test_fuzzy_compound_skill_matching() -> None:
    graph_data = KnowledgeGraph(
        id="g1",
        user_id="u1",
        nodes=[
            ConceptNode(id="n1", name="PyTorch", importance_score=0.8),
            ConceptNode(id="n2", name="Linear Algebra", importance_score=0.9),
        ],
        edges=[],
    )
    agent = PathfinderAgent(
        twin_service=_FakeTwinService(known=["PyTorch", "Linear Algebra"]),
        graph_repo=_FakeGraphRepo(graph_data),
        syllabus_repo=_FakeSyllabusRepo(),
    )
    result = await agent.compile().ainvoke(
        {
            "user_id": "u1",
            "career_goal_id": "ml_engineer",
            "use_rag": False,
        }
    )
    plan = result["career_plan"]
    by_skill = {sg["skill"]: sg for sg in plan["skill_gaps"]}
    assert by_skill["Deep Learning Frameworks (PyTorch/TensorFlow)"]["status"] == "ready"
    assert by_skill["Linear Algebra"]["status"] == "ready"
    assert len(by_skill["Deep Learning Frameworks (PyTorch/TensorFlow)"]["evidence"]) >= 1


@pytest.mark.asyncio
async def test_agentic_jd_extraction_retry_and_persistence() -> None:
    embedder = _FakeEmbedder()
    qdrant = _FakeQdrantRepo()
    llm = _FakeLLM()
    agent = PathfinderAgent(
        twin_service=_FakeTwinService(known=["Docker"]),
        graph_repo=_FakeGraphRepo(),
        syllabus_repo=_FakeSyllabusRepo(),
        embedder=embedder,
        qdrant_repo=qdrant,
        llm_client=llm,
    )
    result = await agent.compile().ainvoke(
        {
            "user_id": "u_agentic",
            "custom_role": "Backend Platform Engineer",
            "job_description": "We need someone experienced with Docker containers and distributed message queues.",
            "use_rag": True,
        }
    )
    plan_data = result["career_plan"]
    assert plan_data["used_llm"] is True
    assert plan_data["career_goal"]["source"] == "jd"
    steps = [t["step"] for t in plan_data["agent_trace"]]
    assert "retry_expanded_search" in steps
    assert plan_data["recommended_projects"][0]["title"] == "Dockerized Async Worker"

    # Persistence + completion toggle recomputes readiness
    repo = PathfinderRepository()
    from app.models.pathfinder import CareerPlan

    saved = await repo.save_plan("u_agentic", CareerPlan(**plan_data))
    updated = await repo.toggle_completion(
        "u_agentic", plan_id=saved.plan_id, skill="Message Queues", completed=True
    )
    assert updated is not None
    assert "Message Queues" in updated.ready_skills

    # Follow-up Q&A grounded in plan
    ans = await agent.answer_followup(
        user_id="u_agentic", plan=updated, question="What should I build next?"
    )
    assert ans.used_llm is True
    assert "Docker" in ans.answer or "RabbitMQ" in ans.answer
