/**
 * PolarAssist Copilot Capabilities for Polaris
 */

export interface Capability {
  id: string;
  title: string;
  description: string;
  targetRoute: string;
  actionHint: string;
  domSelector?: string;
}

export const POLARIS_CAPABILITIES: Capability[] = [
  {
    id: "rag_chat",
    title: "Ask Grounded RAG Chat",
    description: "Asks questions cited against uploaded course PDFs and notes",
    targetRoute: "/chat",
    domSelector: '[data-agent-target="chat-input"]',
    actionHint: "Navigates to /chat, enters question, and clicks Send",
  },
  {
    id: "ingest_documents",
    title: "Ingest & Filter Course Documents",
    description: "Uploads lecture PDFs or filters indexed documents in studio",
    targetRoute: "/ingest",
    domSelector: '[data-agent-target="upload-trigger"]',
    actionHint: "Navigates to /ingest and opens upload or filters library",
  },
  {
    id: "manage_syllabus",
    title: "Inspect Syllabus & Upload Course Outline",
    description: "Views extracted course modules, searches topics, or opens syllabus upload",
    targetRoute: "/syllabus",
    domSelector: '[data-agent-target="upload-syllabus-btn"]',
    actionHint: "Navigates to /syllabus to search modules or upload a syllabus",
  },
  {
    id: "run_gap_analysis",
    title: "Run Syllabus Gap Analysis",
    description: "Assesses missing/weak topics in syllabus and orders study priorities",
    targetRoute: "/gaps",
    domSelector: '[data-agent-target="run-gap-agent-btn"]',
    actionHint: "Navigates to /gaps and triggers Gap Agent",
  },
  {
    id: "check_twin_readiness",
    title: "Check Readiness to Learn Concept",
    description: "Verifies prerequisite graph coverage for a target concept",
    targetRoute: "/twin",
    domSelector: '[data-agent-target="readiness-check-btn"]',
    actionHint: "Navigates to /twin, inputs concept, and triggers check",
  },
  {
    id: "career_pathfinder",
    title: "Analyze Career Skill-Gap",
    description: "Evaluates readiness for ML Engineer, Backend, Data Scientist, or SWE",
    targetRoute: "/pathfinder",
    domSelector: '[data-agent-target="analyze-career-btn"]',
    actionHint: "Navigates to /pathfinder, selects career goal, and generates plan",
  },
  {
    id: "explore_knowledge_graph",
    title: "Explore Knowledge Graph",
    description: "Views concept nodes, clusters, and prerequisite relationships",
    targetRoute: "/graph",
    domSelector: '[data-agent-target="graph-reextract-btn"]',
    actionHint: "Navigates to /graph and re-extracts if needed",
  },
  {
    id: "generate_revision_plan",
    title: "Generate Day-by-Day Revision Plan",
    description: "Schedules study blocks up to target exam date",
    targetRoute: "/plan",
    domSelector: '[data-agent-target="generate-plan-btn"]',
    actionHint: "Navigates to /plan and triggers schedule allocation",
  },
  {
    id: "discover_video_resources",
    title: "Search Curated Video Lectures",
    description: "Finds playlists and video explainers for any syllabus topic",
    targetRoute: "/resources",
    domSelector: '[data-agent-target="resources-search-btn"]',
    actionHint: "Navigates to /resources, enters topic, and searches lectures",
  },
  {
    id: "open_community",
    title: "Open Scholar Community",
    description: "Browses study posts, classmates, and trending academic hubs",
    targetRoute: "/community",
    actionHint: "Navigates to /community",
  },
  {
    id: "open_profile",
    title: "Open Profile & History",
    description: "Views chat transcripts, synced files, and account settings",
    targetRoute: "/user",
    actionHint: "Navigates to /user",
  },
];
