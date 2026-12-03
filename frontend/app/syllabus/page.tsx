/* eslint-disable @next/next/no-img-element */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookMarked,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Layers,
  ListVideo,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  Upload,
  X,
  Youtube,
} from "lucide-react";
import { toast } from "sonner";

import { SiteHeader } from "@/components/site-header";
import { CourseDocsSelector } from "@/components/syllabus/course-docs-selector";
import { CoverageInspectorDrawer } from "@/components/syllabus/coverage-inspector-drawer";
import { InlineTopicEditor } from "@/components/syllabus/inline-topic-editor";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { ApiError } from "@/lib/api/client";
import { listDocuments, type DocumentResponse } from "@/lib/api/documents";
import {
  getBlockResources,
  quickDiscoverResources,
  type BlockResourcesResponse,
  type ResourceItem,
} from "@/lib/api/resources";
import {
  createSyllabus,
  deleteSyllabus,
  getSyllabus,
  getSyllabusCoverage,
  listSyllabi,
  logVideoWatchedSignal,
  mapCoverageStatusToUi,
  patchTopicManualStatus,
  streamSyllabusCoverage,
  uploadSyllabusFile,
  type ManualStatus,
  type SyllabusCoverage,
  type SyllabusResponse,
  type Topic,
  type TopicCoverage,
} from "@/lib/api/syllabus";
import { useAuth } from "@/lib/auth-context";
import { notifyError, notifySuccess } from "@/lib/notifications";
import { useGsapEntrance } from "@/lib/use-animation-system";
import { cn } from "@/lib/utils";

interface VideoDrawerContext {
  type: "module" | "subtopic";
  topicId: string;
  title: string;
  badge: string;
  subtopics: Topic[];
}

// Baseline preview curriculum rendered ONLY when the user has 0 saved syllabi
const DEFAULT_SYLLABUS_MODULES: Topic[] = [
  {
    id: "mod-1",
    title: "UNIT I: Tree Data Structures & Self-Balancing",
    description:
      "Core BST invariants, lookup complexity, rotational balancing algorithms, and multiway search indexing.",
    estimated_hours: 8,
    manual_status: "none",
    children: [
      {
        id: "sub-1-1",
        title: "Binary Search Trees (BST) & Invariants",
        description: "Ordering property and traversal complexities",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-1-2",
        title: "AVL Trees & Self-Balancing Rotations",
        description: "LL, RR, LR, RL rotations and deletion rebalancing",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-1-3",
        title: "Red-Black Trees & Color Properties",
        description: "Black-height bounds and insertion/deletion fixups",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-1-4",
        title: "B-Trees & Multiway Search Indexing",
        description: "Page splits, merges, and database B+ tree indexing",
        manual_status: "none",
        children: [],
      },
    ],
  },
  {
    id: "mod-2",
    title: "UNIT II: Advanced Graph Algorithms & Network Flows",
    description:
      "Breadth-first traversals, single-source shortest paths, minimum spanning trees, and negative weight cycle relaxation.",
    estimated_hours: 10,
    manual_status: "none",
    children: [
      {
        id: "sub-2-1",
        title: "Breadth-First Search (BFS) & Topological Sort",
        description: "DAG ordering and connected components",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-2-2",
        title: "Dijkstra's Single-Source Shortest Path",
        description: "Priority-queue relaxation for non-negative weights",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-2-3",
        title: "Minimum Spanning Trees (Prim / Kruskal)",
        description: "Cut property and union-find path compression",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-2-4",
        title: "Bellman-Ford & Negative Weight Cycles",
        description: "Edge relaxation rounds and cycle detection",
        manual_status: "none",
        children: [],
      },
    ],
  },
  {
    id: "mod-3",
    title: "UNIT III: Dynamic Programming & Combinatorial Optimization",
    description:
      "Subproblem formulation, memoization tables, classical knapsack reductions, and sequence alignment algorithms.",
    estimated_hours: 10,
    manual_status: "none",
    children: [
      {
        id: "sub-3-1",
        title: "Memoization vs Bottom-up Tabulation",
        description: "Optimal substructure and overlapping subproblems",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-3-2",
        title: "0/1 Knapsack & Subset Sum Reductions",
        description: "Pseudo-polynomial DP table construction",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-3-3",
        title: "Longest Common Subsequence (LCS) & Alignment",
        description: "Edit distance and parent reconstruction",
        manual_status: "none",
        children: [],
      },
      {
        id: "sub-3-4",
        title: "Matrix Chain Multiplication & DP On Trees",
        description: "Interval DP and subtree aggregation",
        manual_status: "none",
        children: [],
      },
    ],
  },
];

function collectLeafTopics(topics: Topic[]): Topic[] {
  const leaves: Topic[] = [];
  const walk = (nodes: Topic[]) => {
    for (const node of nodes) {
      const kids = node.children || [];
      if (kids.length === 0) {
        leaves.push(node);
      } else {
        walk(kids);
      }
    }
  };
  walk(topics);
  return leaves;
}

function collectDescendantLeaves(topic: Topic): Topic[] {
  const kids = topic.children || [];
  if (kids.length === 0) return [topic];
  return collectLeafTopics(kids);
}

function filterTreeByQuery(topics: Topic[], query: string): Topic[] {
  const q = query.trim().toLowerCase();
  if (!q) return topics;

  const filterNode = (node: Topic): Topic | null => {
    const matchesSelf =
      node.title.toLowerCase().includes(q) ||
      (node.description ? node.description.toLowerCase().includes(q) : false);
    const kids = node.children || [];
    if (matchesSelf) return node;
    const matchedChildren = kids.map(filterNode).filter((c): c is Topic => c !== null);
    if (matchedChildren.length > 0) {
      return { ...node, children: matchedChildren };
    }
    return null;
  };

  return topics.map(filterNode).filter((n): n is Topic => n !== null);
}

function findTopicById(topics: Topic[], targetId: string): Topic | null {
  for (const node of topics) {
    if (node.id === targetId) return node;
    const found = findTopicById(node.children || [], targetId);
    if (found) return found;
  }
  return null;
}

function getStatusBadgeClasses(uiStatus: ReturnType<typeof mapCoverageStatusToUi>) {
  switch (uiStatus) {
    case "mastered":
      return {
        pill: "border-emerald-500/20 bg-emerald-500/10 text-emerald-400",
        bar: "bg-emerald-500",
        label: "Mastered",
      };
    case "learning":
      return {
        pill: "border-amber-500/20 bg-amber-500/10 text-amber-400",
        bar: "bg-amber-500",
        label: "In Review",
      };
    case "gap":
      return {
        pill: "border-rose-500/20 bg-rose-500/10 text-rose-400",
        bar: "bg-rose-500",
        label: "Gap",
      };
    default:
      return {
        pill: "border-border bg-muted/60 text-muted-foreground",
        bar: "bg-primary/40",
        label: "Unscanned",
      };
  }
}

interface TopicNodeProps {
  topic: Topic;
  depth: number;
  index: number;
  rootModuleTitle: string;
  expandedModules: Record<string, boolean>;
  onToggleExpand: (id: string) => void;
  coverageMap: Record<string, TopicCoverage>;
  activeSyllabusId: string | null;
  fullTree: Topic[];
  onTreeUpdate: (nextTree: Topic[]) => void;
  onInspectTopic: (topic: Topic) => void;
  onFindModuleVideos: (topic: Topic, index: number) => void;
  onFindSubtopicVideo: (topic: Topic, rootTitle: string) => void;
}

function TopicNode({
  topic,
  depth,
  index,
  rootModuleTitle,
  expandedModules,
  onToggleExpand,
  coverageMap,
  activeSyllabusId,
  fullTree,
  onTreeUpdate,
  onInspectTopic,
  onFindModuleVideos,
  onFindSubtopicVideo,
}: TopicNodeProps) {
  const kids = topic.children || [];
  const cov = coverageMap[topic.id];
  const uiStatus = mapCoverageStatusToUi(cov?.status, topic.manual_status);
  const badgeStyle = getStatusBadgeClasses(uiStatus);
  const hasCoverage = cov !== undefined;
  const displayPct = hasCoverage ? Math.round(cov.score) : null;

  if (depth === 0) {
    const isExpanded = expandedModules[topic.id] ?? true;
    const leafCount = collectDescendantLeaves(topic).length;

    return (
      <Card className="bento-card overflow-hidden rounded-2xl border border-border/80 bg-card/85 transition-colors duration-200">
        <div
          onClick={() => onToggleExpand(topic.id)}
          className="flex cursor-pointer select-none flex-col justify-between gap-4 p-4 transition-colors hover:bg-muted/30 sm:p-5 md:flex-row md:items-center"
        >
          <div className="flex min-w-0 items-start gap-3 sm:items-center">
            <button
              type="button"
              aria-label="Toggle module"
              className="mt-0.5 rounded-lg bg-muted/60 p-1 text-muted-foreground sm:mt-0"
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                  UNIT {index + 1}
                </span>
                <h3 className="truncate text-base font-bold text-foreground sm:text-lg">
                  {topic.title}
                </h3>
                {topic.estimated_hours != null && topic.estimated_hours > 0 && (
                  <span className="rounded-md border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {topic.estimated_hours} hrs
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {leafCount} sub-topics
                {topic.description ? ` • ${topic.description}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-end pl-7 sm:pl-0 md:self-center">
            {activeSyllabusId && (
              <InlineTopicEditor
                syllabusId={activeSyllabusId}
                tree={fullTree}
                topic={topic}
                onTreeUpdate={onTreeUpdate}
              />
            )}

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                onInspectTopic(topic);
              }}
              className="h-8 gap-1.5 rounded-xl border-border/80 px-2.5 text-xs font-semibold"
            >
              <Eye className="h-3.5 w-3.5 text-primary" />
              <span className="hidden sm:inline">Inspect</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onFindModuleVideos(topic, index);
              }}
              className="shadow-xs h-8 shrink-0 gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-bold text-rose-500 transition-all hover:bg-rose-500/20 hover:text-rose-400"
            >
              <Youtube className="h-3.5 w-3.5 text-rose-500" />
              <span>Find Videos</span>
            </Button>

            <div className="flex items-center gap-2">
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted/60 sm:w-28">
                <div
                  className={cn("h-full rounded-full transition-all duration-500", badgeStyle.bar)}
                  style={{ width: `${displayPct ?? 0}%` }}
                />
              </div>
              <span className="w-9 text-right font-mono text-xs font-bold text-primary">
                {displayPct !== null ? `${displayPct}%` : "—"}
              </span>
            </div>
          </div>
        </div>

        {isExpanded && (
          <div className="space-y-3 border-t border-border/40 bg-muted/10 px-4 pb-5 pt-2 sm:px-6">
            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Topics ({kids.length})
              </span>
              <span className="hidden text-[11px] text-muted-foreground sm:inline">
                Click any topic row to inspect note citations & missing concepts
              </span>
            </div>

            {kids.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/60 bg-card/50 p-4 text-center text-xs text-muted-foreground">
                No child subtopics defined. Use &quot;Add Subtopic&quot; above or inspect this module directly.
              </div>
            ) : (
              <div className="shadow-xs divide-y divide-border/40 overflow-hidden rounded-2xl border border-border/60 bg-card/60">
                {kids.map((child, cIdx) => (
                  <TopicNode
                    key={child.id}
                    topic={child}
                    depth={depth + 1}
                    index={cIdx}
                    rootModuleTitle={topic.title}
                    expandedModules={expandedModules}
                    onToggleExpand={onToggleExpand}
                    coverageMap={coverageMap}
                    activeSyllabusId={activeSyllabusId}
                    fullTree={fullTree}
                    onTreeUpdate={onTreeUpdate}
                    onInspectTopic={onInspectTopic}
                    onFindModuleVideos={onFindModuleVideos}
                    onFindSubtopicVideo={onFindSubtopicVideo}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </Card>
    );
  }

  return (
    <div>
      <div
        onClick={() => onInspectTopic(topic)}
        className="group flex cursor-pointer flex-col justify-between gap-3 p-3 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:p-3.5"
        style={{ paddingLeft: `${depth > 1 ? 14 + (depth - 1) * 18 : 14}px` }}
      >
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <span className="w-6 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground sm:pt-0">
            {index + 1}
          </span>

          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs font-semibold leading-snug text-foreground sm:text-sm">
                {topic.title}
              </h4>
              <span
                className={cn(
                  "shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold",
                  badgeStyle.pill,
                )}
              >
                {badgeStyle.label}
                {displayPct !== null ? ` • ${displayPct}%` : ""}
              </span>
              {topic.manual_status === "mastered" && (
                <span className="rounded border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-400">
                  Self-Marked
                </span>
              )}
              {topic.manual_status === "pinned" && (
                <span className="inline-flex items-center gap-0.5 rounded border border-primary/25 bg-primary/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-primary">
                  <Bookmark className="h-2.5 w-2.5" />
                  Exam Pinned
                </span>
              )}
            </div>

            {cov?.reason ? (
              <p className="truncate text-[11px] text-muted-foreground">{cov.reason}</p>
            ) : (
              topic.description && (
                <p className="truncate text-[11px] text-muted-foreground">{topic.description}</p>
              )
            )}
          </div>
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="flex shrink-0 items-center gap-1.5 self-end sm:self-center"
        >
          {activeSyllabusId && (
            <InlineTopicEditor
              syllabusId={activeSyllabusId}
              tree={fullTree}
              topic={topic}
              onTreeUpdate={onTreeUpdate}
            />
          )}

          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onInspectTopic(topic)}
            className="h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
            title="Inspect coverage & citations"
          >
            <Eye className="h-3 w-3" />
          </Button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onFindSubtopicVideo(topic, rootModuleTitle)}
            className="shadow-xs h-7 gap-1.5 rounded-lg border-rose-500/30 bg-rose-500/5 px-2.5 text-xs font-semibold text-rose-500 transition-colors hover:bg-rose-500/15 hover:text-rose-400"
          >
            <Youtube className="h-3 w-3 text-rose-500" />
            <span>Find Video</span>
          </Button>
        </div>
      </div>

      {kids.length > 0 && (
        <div className="divide-y divide-border/30 border-t border-border/30 bg-muted/5">
          {kids.map((grandChild, gIdx) => (
            <TopicNode
              key={grandChild.id}
              topic={grandChild}
              depth={depth + 1}
              index={gIdx}
              rootModuleTitle={rootModuleTitle}
              expandedModules={expandedModules}
              onToggleExpand={onToggleExpand}
              coverageMap={coverageMap}
              activeSyllabusId={activeSyllabusId}
              fullTree={fullTree}
              onTreeUpdate={onTreeUpdate}
              onInspectTopic={onInspectTopic}
              onFindModuleVideos={onFindModuleVideos}
              onFindSubtopicVideo={onFindSubtopicVideo}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function SyllabusPage() {
  const { user, loading, signInAsDemo } = useAuth();

  // Navigation / Filter State
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({
    "mod-1": true,
    "mod-2": true,
    "mod-3": true,
  });

  // Syllabi State
  const [syllabusList, setSyllabusList] = useState<SyllabusResponse[]>([]);
  const [selectedSyllabusId, setSelectedSyllabusId] = useState<string | null>(null);
  const [activeSyllabus, setActiveSyllabus] = useState<SyllabusResponse | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingSyllabusId, setDeletingSyllabusId] = useState<string | null>(null);

  // Coverage & Document Scoping State
  const [coverage, setCoverage] = useState<SyllabusCoverage | null>(null);
  const [documents, setDocuments] = useState<DocumentResponse[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [isScanningCoverage, setIsScanningCoverage] = useState(false);
  const [scanProgress, setScanProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  // Inspector Drawer State
  const [inspectorTopic, setInspectorTopic] = useState<Topic | null>(null);

  // Upload Modal State
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadTab, setUploadTab] = useState<"file" | "text">("file");
  const [syllabusName, setSyllabusName] = useState("");
  const [syllabusText, setSyllabusText] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Video Resource Drawer & Player Modal State
  const [videoDrawerContext, setVideoDrawerContext] = useState<VideoDrawerContext | null>(null);
  const [blockResources, setBlockResources] = useState<BlockResourcesResponse | null>(null);
  const [directVideos, setDirectVideos] = useState<ResourceItem[]>([]);
  const [loadingResources, setLoadingResources] = useState(false);
  const [activeSubtopicFilter, setActiveSubtopicFilter] = useState<string>("all");
  const [activeVideoModal, setActiveVideoModal] = useState<ResourceItem | null>(null);
  const [activeVideoTopic, setActiveVideoTopic] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [watchedVideoIds, setWatchedVideoIds] = useState<Record<string, boolean>>({});
  const [loggingWatched, setLoggingWatched] = useState(false);

  const containerRef = useGsapEntrance(".gsap-syllabus", 0.05);

  useEffect(() => {
    if (!loading && !user) {
      signInAsDemo();
    }
  }, [loading, user, signInAsDemo]);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
    };
  }, []);

  // Load syllabi list + indexed documents on login
  useEffect(() => {
    if (!user) return;
    const fetchInitial = async () => {
      try {
        const [sylRes, docsRes] = await Promise.allSettled([listSyllabi(), listDocuments()]);
        if (sylRes.status === "fulfilled" && sylRes.value?.items?.length > 0) {
          setSyllabusList(sylRes.value.items);
          setSelectedSyllabusId((prev) => prev || sylRes.value.items[0]?.id || null);
        }
        if (docsRes.status === "fulfilled") {
          setDocuments(docsRes.value || []);
        }
      } catch (err) {
        console.warn("Could not fetch initial syllabus data:", err);
      }
    };
    void fetchInitial();
  }, [user]);

  // Load selected syllabus + stored coverage (NO auto-compute on 404)
  useEffect(() => {
    if (!selectedSyllabusId) {
      setActiveSyllabus(null);
      setCoverage(null);
      return;
    }

    scanAbortRef.current?.abort();
    setIsScanningCoverage(false);
    setScanProgress(null);

    let cancelled = false;
    const loadSelected = async () => {
      try {
        const sylData = await getSyllabus(selectedSyllabusId);
        if (cancelled) return;
        setActiveSyllabus(sylData);
        const initialExp: Record<string, boolean> = {};
        for (const mod of sylData.tree || []) {
          initialExp[mod.id] = true;
        }
        setExpandedModules(initialExp);
      } catch (err) {
        console.warn("Failed to load syllabus details:", err);
      }

      try {
        const covData = await getSyllabusCoverage(selectedSyllabusId);
        if (cancelled) return;
        setCoverage(covData);
        setSelectedDocIds(covData.scoped_document_ids || []);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          setCoverage(null);
        } else {
          setCoverage(null);
        }
      }
    };

    void loadSelected();
    return () => {
      cancelled = true;
    };
  }, [selectedSyllabusId]);

  const handleDeleteSyllabus = async (syllabusId: string) => {
    setDeletingSyllabusId(syllabusId);
    try {
      await deleteSyllabus(syllabusId);
      const remaining = syllabusList.filter((s) => s.id !== syllabusId);
      setSyllabusList(remaining);
      setConfirmDeleteId(null);
      if (selectedSyllabusId === syllabusId) {
        const nextId = remaining[0]?.id ?? null;
        setSelectedSyllabusId(nextId);
        if (!nextId) {
          setActiveSyllabus(null);
          setCoverage(null);
        }
      }
      notifySuccess("Syllabus deleted");
    } catch (err) {
      notifyError("Failed to delete syllabus", err);
    } finally {
      setDeletingSyllabusId(null);
    }
  };

  const handleRunCoverageScan = useCallback(
    async (forceRecompute = false) => {
      if (!selectedSyllabusId || !activeSyllabus) return;
      scanAbortRef.current?.abort();
      const controller = new AbortController();
      scanAbortRef.current = controller;

      setIsScanningCoverage(true);
      setScanProgress({ completed: 0, total: activeSyllabus.tree.length });

      try {
        await streamSyllabusCoverage(
          selectedSyllabusId,
          {
            document_ids: selectedDocIds.length > 0 ? selectedDocIds : null,
            force_recompute: forceRecompute || Boolean(coverage),
          },
          {
            onStart: (evt) => {
              setScanProgress({ completed: 0, total: evt.total_modules });
            },
            onModuleScored: (evt) => {
              setScanProgress({
                completed: evt.completed_modules,
                total: evt.total_modules,
              });
              setCoverage((prev) => {
                const nextTopics = { ...(prev?.topics ?? {}), ...evt.topics };
                const leafScores = collectLeafTopics(activeSyllabus.tree)
                  .map((leaf) => nextTopics[leaf.id]?.score)
                  .filter((val): val is number => typeof val === "number");
                const runningOverall =
                  leafScores.length > 0
                    ? Math.round(leafScores.reduce((a, b) => a + b, 0) / leafScores.length)
                    : evt.module_score;
                return {
                  syllabus_id: selectedSyllabusId,
                  overall_score: runningOverall,
                  previous_overall_score: prev?.overall_score ?? null,
                  score_delta: null,
                  corpus_fingerprint: prev?.corpus_fingerprint ?? "",
                  scoped_document_ids: selectedDocIds,
                  is_stale: false,
                  topics: nextTopics,
                  computed_at: new Date().toISOString(),
                };
              });
            },
            onDone: (finalCoverage) => {
              setCoverage(finalCoverage);
              toast.success("Coverage scan complete");
            },
            onError: (message) => {
              toast.error("Coverage scan failed", { description: message });
            },
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          notifyError("Coverage scan failed", err);
        }
      } finally {
        setIsScanningCoverage(false);
      }
    },
    [selectedSyllabusId, activeSyllabus, selectedDocIds, coverage],
  );

  const handleTreeUpdate = useCallback(
    (nextTree: Topic[]) => {
      if (!selectedSyllabusId) return;
      setActiveSyllabus((prev) => (prev ? { ...prev, tree: nextTree } : prev));
      setSyllabusList((prev) =>
        prev.map((item) => (item.id === selectedSyllabusId ? { ...item, tree: nextTree } : item)),
      );
      setInspectorTopic((prev) => (prev ? findTopicById(nextTree, prev.id) : null));
    },
    [selectedSyllabusId],
  );

  const handleToggleManualStatus = useCallback(
    async (topicId: string, next: ManualStatus) => {
      if (!selectedSyllabusId) return;
      try {
        const updated = await patchTopicManualStatus(selectedSyllabusId, topicId, next);
        setActiveSyllabus(updated);
        setSyllabusList((prev) =>
          prev.map((item) => (item.id === selectedSyllabusId ? updated : item)),
        );
        setInspectorTopic(findTopicById(updated.tree, topicId));
        toast.success(
          next === "mastered"
            ? "Marked topic as mastered"
            : next === "pinned"
              ? "Pinned topic for exam prep"
              : "Cleared manual status",
        );
      } catch (err) {
        notifyError("Failed to update topic status", err);
      }
    },
    [selectedSyllabusId],
  );

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) {
      setUploadFile(f);
      if (!syllabusName) {
        setSyllabusName(f.name.replace(/\.[^/.]+$/, ""));
      }
      if (f.type.startsWith("image/")) {
        const url = URL.createObjectURL(f);
        setImagePreviewUrl(url);
      } else {
        setImagePreviewUrl(null);
      }
    }
  };

  const handleUploadSyllabus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!syllabusName.trim()) {
      toast.error("Please enter a syllabus or course name");
      return;
    }

    setIsUploading(true);
    try {
      let created: SyllabusResponse;
      if (uploadTab === "file") {
        if (!uploadFile) {
          toast.error("Please choose a syllabus file or photo");
          setIsUploading(false);
          return;
        }
        created = await uploadSyllabusFile(syllabusName.trim(), uploadFile);
      } else {
        if (!syllabusText.trim()) {
          toast.error("Please enter syllabus text");
          setIsUploading(false);
          return;
        }
        created = await createSyllabus(syllabusName.trim(), syllabusText.trim());
      }

      toast.success("Syllabus uploaded & parsed successfully!");
      setSyllabusList((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setSelectedSyllabusId(created.id);
      setActiveSyllabus(created);
      setCoverage(null);
      setShowUploadModal(false);
      setSyllabusName("");
      setSyllabusText("");
      setUploadFile(null);
      setImagePreviewUrl(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to upload and parse syllabus.";
      toast.error("Upload failed", { description: msg });
    } finally {
      setIsUploading(false);
    }
  };

  const handleFindVideosForModule = async (moduleTopic: Topic, index: number) => {
    const descendants = collectDescendantLeaves(moduleTopic);
    setVideoDrawerContext({
      type: "module",
      topicId: moduleTopic.id,
      title: moduleTopic.title,
      badge: `UNIT ${index + 1} • MODULE PLAYLISTS & VIDEOS`,
      subtopics: descendants,
    });
    setBlockResources(null);
    setDirectVideos([]);
    setActiveSubtopicFilter("all");
    setLoadingResources(true);

    try {
      const subtopicTitles = descendants.map((s) => s.title);
      const data = await getBlockResources(moduleTopic.title, subtopicTitles);
      setBlockResources(data);
    } catch (err) {
      toast.error("Failed to load video resources for module", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoadingResources(false);
    }
  };

  const handleFindVideosForSubtopic = async (subtopic: Topic, moduleTitle: string) => {
    setVideoDrawerContext({
      type: "subtopic",
      topicId: subtopic.id,
      title: subtopic.title,
      badge: moduleTitle,
      subtopics: [subtopic],
    });
    setBlockResources(null);
    setDirectVideos([]);
    setActiveSubtopicFilter("all");
    setLoadingResources(true);

    try {
      const res = await quickDiscoverResources(subtopic.title, subtopic.id);
      if (res && res.resources && res.resources.length > 0) {
        setDirectVideos(res.resources);
      } else {
        const data = await getBlockResources(subtopic.title, [subtopic.title]);
        setBlockResources(data);
      }
    } catch (err) {
      toast.error(`Failed to find videos for "${subtopic.title}"`, {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoadingResources(false);
    }
  };

  const openVideoModal = (video: ResourceItem) => {
    let targetTopic: { id: string; title: string } = {
      id: videoDrawerContext?.topicId || "syllabus-topic",
      title: videoDrawerContext?.title || video.title,
    };

    if (videoDrawerContext?.type === "module" && activeSubtopicFilter !== "all") {
      const matched = videoDrawerContext.subtopics.find((s) => s.title === activeSubtopicFilter);
      if (matched) {
        targetTopic = { id: matched.id, title: matched.title };
      }
    }

    setActiveVideoTopic(targetTopic);
    setActiveVideoModal(video);
  };

  const handleMarkVideoWatched = async () => {
    if (!activeVideoModal || !activeVideoTopic || watchedVideoIds[activeVideoModal.video_id]) {
      return;
    }
    setLoggingWatched(true);
    try {
      await logVideoWatchedSignal({
        topicId: activeVideoTopic.id,
        topicTitle: activeVideoTopic.title,
        videoId: activeVideoModal.video_id,
        videoTitle: activeVideoModal.title,
      });
      setWatchedVideoIds((prev) => ({ ...prev, [activeVideoModal.video_id]: true }));
      toast.success("Logged to Academic Digital Twin");
    } catch (err) {
      notifyError("Failed to log watched video", err);
    } finally {
      setLoggingWatched(false);
    }
  };

  const displayedTree: Topic[] = useMemo(() => {
    if (syllabusList.length === 0) {
      return DEFAULT_SYLLABUS_MODULES;
    }
    return activeSyllabus?.tree || [];
  }, [syllabusList.length, activeSyllabus]);

  const filteredTree = useMemo(
    () => filterTreeByQuery(displayedTree, searchQuery),
    [displayedTree, searchQuery],
  );

  const leafTopics = useMemo(() => collectLeafTopics(displayedTree), [displayedTree]);
  const coverageMap = useMemo(() => coverage?.topics ?? {}, [coverage]);

  const masteredLeaves = useMemo(
    () =>
      leafTopics.filter(
        (leaf) =>
          mapCoverageStatusToUi(coverageMap[leaf.id]?.status, leaf.manual_status) === "mastered",
      ).length,
    [leafTopics, coverageMap],
  );

  const detectedGapLeaves = useMemo(
    () =>
      leafTopics.filter(
        (leaf) =>
          mapCoverageStatusToUi(coverageMap[leaf.id]?.status, leaf.manual_status) === "gap",
      ).length,
    [leafTopics, coverageMap],
  );

  if (loading || !user) return null;

  const isRealSyllabusActive = syllabusList.length > 0 && Boolean(selectedSyllabusId);
  const metadata = activeSyllabus?.metadata;
  const overallRounded = coverage ? Math.round(coverage.overall_score) : null;

  return (
    <div className="min-h-screen pb-32 pt-14 text-foreground selection:bg-primary/30 selection:text-foreground sm:pt-16">
      <SiteHeader />
      <main ref={containerRef} className="mx-auto max-w-7xl space-y-6 px-3 py-4 sm:px-6 lg:px-8">
        {/* Page Header */}
        <div className="gsap-syllabus">
          <PageHeader
            category="Course Syllabus"
            title="Syllabus Intelligence"
            description="Extract modules and sub-topics from course PDFs and photos. Stream Qdrant + LLM coverage analysis and discover targeted lecture videos."
            icon={BookOpen}
            badgeText={
              activeSyllabus?.name ||
              (syllabusList.length === 0 ? "Sample Curriculum Preview" : "Select a Syllabus")
            }
            badgeVariant="indigo"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  data-agent-target="upload-syllabus-btn"
                  onClick={() => setShowUploadModal(true)}
                  size="sm"
                  className="shadow-xs gap-2 rounded-xl bg-primary text-xs font-bold text-primary-foreground hover:bg-primary/90"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Syllabus</span>
                </Button>
                <Link href="/gaps" data-agent-target="syllabus-gaps-btn">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2 rounded-xl border-border/80 text-xs font-bold"
                  >
                    <Target className="h-4 w-4 text-primary" />
                    <span>Gap Analysis</span>
                    <ArrowRight className="ml-0.5 h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>
            }
          />
        </div>

        {/* Active Syllabus Controls Toolbar */}
        {isRealSyllabusActive && (
          <div className="gsap-syllabus bento-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card/85 p-3">
            <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
              <BookMarked className="h-4 w-4 text-primary" />
              <span>Active Syllabus:</span>
              <select
                data-agent-target="syllabus-select"
                value={selectedSyllabusId || ""}
                onChange={(e) => {
                  setConfirmDeleteId(null);
                  setSelectedSyllabusId(e.target.value);
                }}
                className="rounded-xl border border-border/80 bg-muted/50 px-3 py-1.5 font-sans text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {syllabusList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({new Date(s.created_at).toLocaleDateString()})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <CourseDocsSelector
                documents={documents}
                selectedIds={selectedDocIds}
                onChange={setSelectedDocIds}
              />

              <Button
                type="button"
                size="sm"
                data-agent-target="run-coverage-btn"
                disabled={isScanningCoverage}
                onClick={() => void handleRunCoverageScan(Boolean(coverage))}
                className="h-8 gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/90"
              >
                {isScanningCoverage ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>
                      Scanning{" "}
                      {scanProgress ? `${scanProgress.completed}/${scanProgress.total}` : "..."}
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{coverage ? "Re-scan Coverage" : "Run Coverage Scan"}</span>
                  </>
                )}
              </Button>

              {selectedSyllabusId &&
                (confirmDeleteId === selectedSyllabusId ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={deletingSyllabusId === selectedSyllabusId}
                      onClick={() => void handleDeleteSyllabus(selectedSyllabusId)}
                      className="h-8 rounded-xl px-3 text-xs font-semibold"
                    >
                      {deletingSyllabusId === selectedSyllabusId ? "Deleting..." : "Confirm Delete"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={deletingSyllabusId === selectedSyllabusId}
                      onClick={() => setConfirmDeleteId(null)}
                      className="h-8 rounded-xl px-2.5 text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmDeleteId(selectedSyllabusId)}
                    className="h-8 rounded-xl border-destructive/40 px-3 text-xs font-semibold text-destructive hover:bg-destructive/10"
                  >
                    Delete Syllabus
                  </Button>
                ))}
            </div>
          </div>
        )}

        {/* Extracted Syllabus Metadata Ribbon */}
        {isRealSyllabusActive &&
          metadata &&
          (metadata.estimated_total_hours != null ||
            metadata.exam_dates.length > 0 ||
            metadata.recommended_textbooks.length > 0 ||
            metadata.grading_notes) && (
            <div className="gsap-syllabus flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-card/70 px-4 py-2.5 text-xs">
              {metadata.estimated_total_hours != null && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 font-mono text-[11px] text-foreground">
                  <Clock className="h-3 w-3 text-primary" />
                  {metadata.estimated_total_hours} Total Hours
                </span>
              )}
              {metadata.exam_dates.map((dt) => (
                <span
                  key={dt}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] text-amber-400"
                >
                  <Calendar className="h-3 w-3" />
                  Exam: {dt}
                </span>
              ))}
              {metadata.recommended_textbooks.length > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground">
                  <BookOpen className="h-3 w-3 text-primary" />
                  Textbooks: {metadata.recommended_textbooks.slice(0, 2).join(" • ")}
                  {metadata.recommended_textbooks.length > 2
                    ? ` (+${metadata.recommended_textbooks.length - 2})`
                    : ""}
                </span>
              )}
              {metadata.grading_notes && (
                <span className="truncate text-[11px] text-muted-foreground">
                  Grading: {metadata.grading_notes}
                </span>
              )}
            </div>
          )}

        {/* Stale Coverage Alert Banner */}
        {isRealSyllabusActive && coverage?.is_stale && (
          <div className="gsap-syllabus flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span className="font-medium">
                New course materials detected — re-scan to update scores.
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={isScanningCoverage}
              onClick={() => void handleRunCoverageScan(true)}
              className="h-7 rounded-xl bg-amber-500 px-3 text-xs font-bold text-black hover:bg-amber-400"
            >
              Re-scan
            </Button>
          </div>
        )}

        {/* Unscanned Prompt Banner (shown only on 404 when no coverage exists yet) */}
        {isRealSyllabusActive && coverage === null && !isScanningCoverage && (
          <div className="gsap-syllabus flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-4 w-4 shrink-0 text-primary" />
              <div>
                <p className="font-semibold text-foreground">
                  This syllabus has not been scored against your indexed notes yet.
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Select course notes above (optional) and click Run Coverage Scan to evaluate each topic.
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleRunCoverageScan(false)}
              className="h-8 gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/90"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Run Coverage Scan</span>
            </Button>
          </div>
        )}

        {/* Telemetry Stats Grid */}
        <div className="gsap-syllabus grid grid-cols-1 gap-3 sm:grid-cols-3">
          {overallRounded !== null ? (
            <StatCard
              label="Curriculum Coverage"
              numericValue={overallRounded}
              value={`${overallRounded}%`}
              suffix="%"
              icon={BookMarked}
              colorScheme="emerald"
              trend={
                coverage?.score_delta != null
                  ? `${coverage.score_delta >= 0 ? "+" : ""}${Math.round(coverage.score_delta)}% vs prev`
                  : "Vector + Rubric"
              }
              trendPositive={coverage?.score_delta == null || coverage.score_delta >= 0}
              tag={coverage?.is_stale ? "Stale" : "Synced"}
            />
          ) : (
            <StatCard
              label="Curriculum Coverage"
              value="—"
              icon={BookMarked}
              colorScheme="emerald"
              trend={isRealSyllabusActive ? "Ready to scan" : "Preview mode"}
              trendPositive
              tag="Unscanned"
            />
          )}

          <StatCard
            label="Mastered Topics"
            numericValue={masteredLeaves}
            value={`${masteredLeaves}`}
            suffix={` / ${leafTopics.length || 0}`}
            icon={CheckCircle2}
            colorScheme="primary"
            trend={`${leafTopics.length} Leaf Topics`}
            trendPositive
            tag="Verified"
          />

          <StatCard
            label="Detected Gaps"
            numericValue={detectedGapLeaves}
            value={`${detectedGapLeaves}`}
            icon={Layers}
            colorScheme="purple"
            trend={
              metadata?.estimated_total_hours != null
                ? `${metadata.estimated_total_hours} hrs est.`
                : `${displayedTree.length} Modules`
            }
            trendPositive={detectedGapLeaves === 0}
            tag="Curriculum Blocks"
          />
        </div>

        {/* Search & Legend Bar */}
        <div className="gsap-syllabus space-y-3">
          <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
            <div className="relative max-w-md flex-1">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                data-agent-target="syllabus-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search modules or exact sub-topics..."
                className="shadow-xs w-full rounded-xl border border-border/80 bg-card/85 py-1.5 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-mono text-[10px] text-muted-foreground">Legend:</span>
              <span className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 font-mono text-[9px] font-bold text-emerald-500">
                Mastered (&gt;=70%)
              </span>
              <span className="rounded-md border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 font-mono text-[9px] font-bold text-amber-500">
                In Review (30-69%)
              </span>
              <span className="rounded-md border border-rose-500/20 bg-rose-500/10 px-2 py-0.5 font-mono text-[9px] font-bold text-rose-500">
                Gap (&lt;30%)
              </span>
            </div>
          </div>

          {/* Recursive Topic Tree */}
          <div className="space-y-4">
            {filteredTree.length === 0 ? (
              <Card className="rounded-2xl border border-border/80 bg-card/85 p-8 text-center text-xs text-muted-foreground">
                No modules or subtopics matched &quot;{searchQuery}&quot;.
              </Card>
            ) : (
              filteredTree.map((modTopic, modIdx) => (
                <TopicNode
                  key={modTopic.id}
                  topic={modTopic}
                  depth={0}
                  index={modIdx}
                  rootModuleTitle={modTopic.title}
                  expandedModules={expandedModules}
                  onToggleExpand={(id) =>
                    setExpandedModules((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }))
                  }
                  coverageMap={coverageMap}
                  activeSyllabusId={isRealSyllabusActive ? selectedSyllabusId : null}
                  fullTree={displayedTree}
                  onTreeUpdate={handleTreeUpdate}
                  onInspectTopic={setInspectorTopic}
                  onFindModuleVideos={handleFindVideosForModule}
                  onFindSubtopicVideo={handleFindVideosForSubtopic}
                />
              ))
            )}
          </div>
        </div>
      </main>

      {/* Coverage Inspector Drawer */}
      <CoverageInspectorDrawer
        topic={inspectorTopic}
        coverage={inspectorTopic ? coverageMap[inspectorTopic.id] || null : null}
        onClose={() => setInspectorTopic(null)}
        onToggleManualStatus={handleToggleManualStatus}
      />

      {/* Upload Syllabus Modal (Supports PDF, Photos/Images, and Text) */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-md duration-200 animate-in fade-in">
          <div className="w-full max-w-lg space-y-5 rounded-3xl border border-border/80 bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl border border-primary/20 bg-primary/10 p-2.5 text-primary">
                  <Upload className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">Upload Course Syllabus</h3>
                  <p className="text-xs text-muted-foreground">
                    Parse syllabus photos, camera captures, PDFs, or paste text
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowUploadModal(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-1 rounded-xl bg-muted/60 p-1">
              <button
                type="button"
                onClick={() => setUploadTab("file")}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all",
                  uploadTab === "file"
                    ? "shadow-xs bg-card text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Upload PDF / Photo</span>
              </button>
              <button
                type="button"
                onClick={() => setUploadTab("text")}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all",
                  uploadTab === "text"
                    ? "shadow-xs bg-card text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Paste Syllabus Text</span>
              </button>
            </div>

            <form onSubmit={handleUploadSyllabus} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-bold text-foreground">
                  Course or Subject Name
                </label>
                <input
                  type="text"
                  value={syllabusName}
                  onChange={(e) => setSyllabusName(e.target.value)}
                  placeholder="e.g. CS 301 — Advanced Algorithms & Data Structures"
                  required
                  className="w-full rounded-xl border border-border/80 bg-muted/40 px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              {uploadTab === "file" ? (
                <div>
                  <label className="mb-1 block text-xs font-bold text-foreground">
                    Syllabus Photo or Document (JPG, PNG, WebP, PDF, TXT)
                  </label>
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer rounded-2xl border-2 border-dashed border-border/80 bg-muted/20 p-5 text-center transition-colors hover:border-primary/60"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,image/*"
                      className="hidden"
                      onChange={handleFileSelect}
                    />

                    {imagePreviewUrl ? (
                      <div className="space-y-2">
                        <div className="relative mx-auto max-h-44 overflow-hidden rounded-xl border border-border/80 bg-black/20">
                          <img
                            src={imagePreviewUrl}
                            alt="Syllabus Preview"
                            className="mx-auto max-h-44 rounded-xl object-contain"
                          />
                        </div>
                        <div className="flex items-center justify-center gap-2 truncate font-mono text-xs font-bold text-primary">
                          <ImageIcon className="h-3.5 w-3.5" />
                          <span className="truncate">{uploadFile?.name}</span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            ({Math.round((uploadFile?.size || 0) / 1024)} KB)
                          </span>
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                          Photo ready for AI vision transcription & module extraction
                        </p>
                      </div>
                    ) : uploadFile ? (
                      <div className="space-y-1">
                        <FileText className="mx-auto mb-1 h-7 w-7 text-primary" />
                        <p className="truncate font-mono text-xs font-bold text-primary">
                          Selected: {uploadFile.name}
                        </p>
                        <p className="text-[10px] text-muted-foreground">Click to change file</p>
                      </div>
                    ) : (
                      <>
                        <Upload className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
                        <p className="text-xs font-medium text-foreground">
                          Click to select or drag & drop syllabus photo or PDF
                        </p>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">
                          Photos (JPG, PNG, WebP) & Documents (PDF, TXT) up to 20 MB
                        </p>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-bold text-foreground">
                    Syllabus Text
                  </label>
                  <textarea
                    value={syllabusText}
                    onChange={(e) => setSyllabusText(e.target.value)}
                    placeholder="Paste modules, unit breakdowns, chapters, and sub-topics here..."
                    rows={6}
                    required
                    className="w-full resize-none rounded-xl border border-border/80 bg-muted/40 px-3.5 py-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowUploadModal(false)}
                  disabled={isUploading}
                  className="rounded-xl text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isUploading}
                  size="sm"
                  className="gap-2 rounded-xl bg-primary text-xs font-bold text-primary-foreground hover:bg-primary/90"
                >
                  {isUploading ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Transcribing & Parsing…</span>
                    </>
                  ) : (
                    <>
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Extract Modules & Subtopics</span>
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Suggested Videos & Playlists Modal / Drawer */}
      {videoDrawerContext && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-3 backdrop-blur-md duration-200 animate-in fade-in sm:p-6">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-border/80 bg-card shadow-2xl">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/80 bg-muted/20 p-4 sm:p-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="rounded-md border border-rose-500/20 bg-rose-500/10 px-2 py-0.5 font-mono text-[9px] font-bold text-rose-500">
                    {videoDrawerContext.badge}
                  </span>
                  {videoDrawerContext.type === "module" && (
                    <span className="rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 font-mono text-[9px] font-bold text-primary">
                      {videoDrawerContext.subtopics.length} Sub-topics
                    </span>
                  )}
                </div>
                <h3 className="flex items-center gap-2 text-base font-bold text-foreground sm:text-lg">
                  <Youtube className="h-5 w-5 shrink-0 text-rose-500" />
                  <span className="truncate">{videoDrawerContext.title}</span>
                </h3>
              </div>
              <button
                onClick={() => setVideoDrawerContext(null)}
                className="rounded-xl p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
              {loadingResources ? (
                <div className="space-y-3 py-16 text-center">
                  <div className="flex items-center justify-center">
                    <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-rose-500">
                      <Youtube className="h-8 w-8" />
                    </div>
                  </div>
                  <h4 className="text-sm font-bold text-foreground">
                    Discovering YouTube Video Lectures & Playlists…
                  </h4>
                  <p className="font-mono text-xs text-muted-foreground">
                    Searching ranked educational videos for &quot;{videoDrawerContext.title}&quot;
                  </p>
                </div>
              ) : videoDrawerContext.type === "subtopic" ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-foreground sm:text-sm">
                      <Play className="h-4 w-4 text-primary" />
                      <span>Recommended Videos for Exact Sub-topic</span>
                    </h4>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {directVideos.length || (blockResources?.videos.length ?? 0)} videos found
                    </span>
                  </div>

                  {(() => {
                    const vids =
                      directVideos.length > 0 ? directVideos : (blockResources?.videos ?? []);

                    if (vids.length === 0) {
                      return (
                        <div className="space-y-1 rounded-2xl border border-border/40 bg-muted/20 p-8 text-center text-xs text-muted-foreground">
                          <p>No video tutorials discovered for this subtopic.</p>
                          <p className="text-[11px]">
                            Try checking back in a moment or searching on YouTube directly.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                        {vids.map((video, vIdx) => (
                          <div
                            key={vIdx}
                            className="bento-card shadow-xs group flex flex-col justify-between space-y-3 rounded-2xl border border-border/80 bg-card/90 p-3.5 transition-all hover:border-primary/40"
                          >
                            <div className="space-y-2.5">
                              <div className="flex gap-3">
                                <div className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-xl bg-muted sm:w-32">
                                  <img
                                    src={video.thumbnail_url}
                                    alt={video.title}
                                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                                    onError={(e) => {
                                      (e.target as HTMLElement).style.display = "none";
                                    }}
                                  />
                                  {video.duration !== "N/A" && (
                                    <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                                      {video.duration}
                                    </span>
                                  )}
                                </div>

                                <div className="min-w-0 flex-1 space-y-1">
                                  <h5 className="line-clamp-2 text-xs font-bold leading-snug text-foreground">
                                    {video.title}
                                  </h5>
                                  <p className="flex items-center gap-1 truncate font-mono text-[11px] text-muted-foreground">
                                    <Youtube className="h-3 w-3 shrink-0 text-rose-500" />
                                    {video.channel_title}
                                  </p>
                                </div>
                              </div>

                              {video.why_recommended && (
                                <p className="rounded-xl border border-border/40 bg-muted/40 p-2 font-sans text-[11px] leading-relaxed text-muted-foreground">
                                  <span className="font-semibold text-foreground">
                                    Why Recommended:
                                  </span>{" "}
                                  {video.why_recommended}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                              <button
                                onClick={() => openVideoModal(video)}
                                className="shadow-xs flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary py-1.5 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90"
                              >
                                <Play className="h-3 w-3 fill-current" />
                                <span>Watch on Website</span>
                              </button>
                              <a
                                href={video.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-center gap-1 rounded-xl border border-border/80 bg-muted/60 px-2.5 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                title="Open on YouTube"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              ) : blockResources ? (
                <>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-foreground sm:text-sm">
                        <ListVideo className="h-4 w-4 text-rose-500" />
                        <span>Suggested Full Course Playlists for Module</span>
                      </h4>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {blockResources.playlists.length} playlists found
                      </span>
                    </div>

                    {blockResources.playlists.length === 0 ? (
                      <div className="rounded-2xl border border-border/40 bg-muted/20 p-4 text-center text-xs text-muted-foreground">
                        No full series playlists found. Browse individual lectures below.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                        {blockResources.playlists.map((pl, pIdx) => (
                          <div
                            key={pIdx}
                            className="bento-card shadow-xs group flex flex-col justify-between overflow-hidden rounded-2xl border border-border/80 bg-card/90 transition-all hover:border-rose-500/40"
                          >
                            <div className="relative aspect-video overflow-hidden bg-muted">
                              <img
                                src={pl.thumbnail_url}
                                alt={pl.title}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = "none";
                                }}
                              />
                              <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/80 via-transparent to-transparent p-2.5">
                                <span className="rounded border border-white/20 bg-black/80 px-2 py-0.5 font-mono text-[9px] font-bold text-white">
                                  {pl.video_count || "Playlist"}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-1 flex-col justify-between space-y-1.5 p-3">
                              <div>
                                <h5 className="line-clamp-2 text-xs font-bold leading-snug text-foreground">
                                  {pl.title}
                                </h5>
                                <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                  {pl.channel_title}
                                </p>
                              </div>

                              <a
                                href={pl.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-rose-500/20 bg-rose-500/10 py-1.5 text-[11px] font-bold text-rose-500 transition-colors hover:bg-rose-500/20"
                              >
                                <span>Open Full Playlist</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between">
                      <h4 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-foreground sm:text-sm">
                        <Play className="h-4 w-4 text-primary" />
                        <span>Module Video Lectures & Subtopic Breakdowns</span>
                      </h4>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        Ranked by educational quality
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        onClick={() => setActiveSubtopicFilter("all")}
                        className={cn(
                          "whitespace-nowrap rounded-xl border px-3 py-1 text-xs font-bold transition-all",
                          activeSubtopicFilter === "all"
                            ? "shadow-xs border-primary bg-primary text-primary-foreground"
                            : "border-border/80 bg-muted/40 text-muted-foreground hover:text-foreground",
                        )}
                      >
                        All Module Videos ({blockResources.videos.length})
                      </button>

                      {videoDrawerContext.subtopics.map((sub) => {
                        const subVids = blockResources.subtopics_resources[sub.title] || [];
                        return (
                          <button
                            key={sub.id}
                            onClick={() => setActiveSubtopicFilter(sub.title)}
                            className={cn(
                              "flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1 text-xs font-bold transition-all",
                              activeSubtopicFilter === sub.title
                                ? "shadow-xs border-primary bg-primary text-primary-foreground"
                                : "border-border/80 bg-muted/40 text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <span>{sub.title}</span>
                            <span className="font-mono text-[9px] opacity-80">
                              ({subVids.length})
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {(() => {
                      const displayedVideos =
                        activeSubtopicFilter === "all"
                          ? blockResources.videos
                          : blockResources.subtopics_resources[activeSubtopicFilter] || [];

                      if (displayedVideos.length === 0) {
                        return (
                          <div className="rounded-2xl border border-border/40 bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                            No specific video tutorials found for this selection.
                          </div>
                        );
                      }

                      return (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {displayedVideos.map((video, vIdx) => (
                            <div
                              key={vIdx}
                              className="bento-card shadow-xs group flex flex-col justify-between space-y-3 rounded-2xl border border-border/80 bg-card/90 p-3.5 transition-all hover:border-primary/40"
                            >
                              <div className="space-y-2.5">
                                <div className="flex gap-3">
                                  <div className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-xl bg-muted sm:w-32">
                                    <img
                                      src={video.thumbnail_url}
                                      alt={video.title}
                                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                                      onError={(e) => {
                                        (e.target as HTMLElement).style.display = "none";
                                      }}
                                    />
                                    {video.duration !== "N/A" && (
                                      <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                                        {video.duration}
                                      </span>
                                    )}
                                  </div>

                                  <div className="min-w-0 flex-1 space-y-1">
                                    <h5 className="line-clamp-2 text-xs font-bold leading-snug text-foreground">
                                      {video.title}
                                    </h5>
                                    <p className="flex items-center gap-1 truncate font-mono text-[11px] text-muted-foreground">
                                      <Youtube className="h-3 w-3 shrink-0 text-rose-500" />
                                      {video.channel_title}
                                    </p>
                                  </div>
                                </div>

                                {video.why_recommended && (
                                  <p className="rounded-xl border border-border/40 bg-muted/40 p-2 font-sans text-[11px] leading-relaxed text-muted-foreground">
                                    <span className="font-semibold text-foreground">
                                      Why Recommended:
                                    </span>{" "}
                                    {video.why_recommended}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  onClick={() => openVideoModal(video)}
                                  className="shadow-xs flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary py-1.5 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90"
                                >
                                  <Play className="h-3 w-3 fill-current" />
                                  <span>Watch on Website</span>
                                </button>
                                <a
                                  href={video.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center justify-center gap-1 rounded-xl border border-border/80 bg-muted/60 px-2.5 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                  title="Open on YouTube"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Embedded YouTube Video Player Modal with Twin Signal */}
      {activeVideoModal && (
        <div className="z-60 fixed inset-0 flex items-center justify-center bg-black/85 p-3 backdrop-blur-md duration-200 animate-in fade-in sm:p-6">
          <div className="w-full max-w-3xl space-y-4 overflow-hidden rounded-3xl border border-border/80 bg-card p-4 shadow-2xl sm:p-5">
            <div className="flex items-center justify-between">
              <div className="min-w-0 pr-4">
                <h4 className="truncate text-sm font-bold text-foreground">
                  {activeVideoModal.title}
                </h4>
                <p className="mt-0.5 flex items-center gap-1 font-mono text-xs text-muted-foreground">
                  <Youtube className="h-3.5 w-3.5 text-rose-500" />
                  {activeVideoModal.channel_title}
                </p>
              </div>
              <button
                onClick={() => setActiveVideoModal(null)}
                className="rounded-xl p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="aspect-video w-full overflow-hidden rounded-2xl border border-border/40 bg-black shadow-inner">
              <iframe
                src={`https://www.youtube.com/embed/${activeVideoModal.video_id}?autoplay=1`}
                title={activeVideoModal.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <p className="min-w-0 flex-1 truncate font-sans text-[11px] text-muted-foreground">
                {activeVideoModal.why_recommended}
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={watchedVideoIds[activeVideoModal.video_id] ? "secondary" : "default"}
                  disabled={
                    loggingWatched || Boolean(watchedVideoIds[activeVideoModal.video_id])
                  }
                  onClick={() => void handleMarkVideoWatched()}
                  className="h-8 gap-1.5 rounded-xl px-3 text-xs font-bold"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {watchedVideoIds[activeVideoModal.video_id] ? "Watched" : "Mark Watched"}
                  </span>
                </Button>
                <a
                  href={activeVideoModal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex shrink-0 items-center gap-1 font-bold text-primary hover:underline"
                >
                  <span>Open in YouTube</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
