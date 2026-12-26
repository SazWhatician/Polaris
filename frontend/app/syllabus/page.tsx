/* eslint-disable @next/next/no-img-element */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  ListVideo,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  Trash2,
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
import { HowToUse } from "@/components/ui/how-to-use";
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

type StatusFilter = "all" | "gap" | "learning" | "mastered" | "pinned";

interface VideoDrawerContext {
  type: "module" | "subtopic";
  topicId: string;
  title: string;
  badge: string;
  subtopics: Topic[];
}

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

function findTopicById(topics: Topic[], targetId: string): Topic | null {
  for (const node of topics) {
    if (node.id === targetId) return node;
    const found = findTopicById(node.children || [], targetId);
    if (found) return found;
  }
  return null;
}

function matchesStatusFilter(
  topic: Topic,
  statusFilter: StatusFilter,
  coverageMap: Record<string, TopicCoverage>,
): boolean {
  if (statusFilter === "all") return true;
  if (statusFilter === "pinned") return topic.manual_status === "pinned";
  const uiStatus = mapCoverageStatusToUi(coverageMap[topic.id]?.status, topic.manual_status);
  return uiStatus === statusFilter;
}

function filterTree(
  topics: Topic[],
  query: string,
  statusFilter: StatusFilter,
  coverageMap: Record<string, TopicCoverage>,
): Topic[] {
  const q = query.trim().toLowerCase();
  if (!q && statusFilter === "all") return topics;

  const filterNode = (node: Topic): Topic | null => {
    const kids = node.children || [];
    const matchedChildren = kids.map(filterNode).filter((c): c is Topic => c !== null);

    const textMatch =
      !q ||
      node.title.toLowerCase().includes(q) ||
      (node.description ? node.description.toLowerCase().includes(q) : false);

    if (kids.length === 0) {
      return textMatch && matchesStatusFilter(node, statusFilter, coverageMap) ? node : null;
    }

    // For parent nodes: if searching text with no status filter and parent matches, keep full subtree
    if (statusFilter === "all" && q && textMatch) {
      return node;
    }

    if (matchedChildren.length > 0) {
      return { ...node, children: matchedChildren };
    }

    return textMatch && matchesStatusFilter(node, statusFilter, coverageMap)
      ? { ...node, children: [] }
      : null;
  };

  return topics.map(filterNode).filter((n): n is Topic => n !== null);
}

function getStatusAccent(uiStatus: ReturnType<typeof mapCoverageStatusToUi>) {
  switch (uiStatus) {
    case "mastered":
      return {
        rail: "bg-emerald-500",
        text: "text-emerald-600 dark:text-emerald-400",
        label: "Mastered",
      };
    case "learning":
      return {
        rail: "bg-amber-500",
        text: "text-amber-600 dark:text-amber-400",
        label: "In Review",
      };
    case "gap":
      return {
        rail: "bg-rose-500",
        text: "text-rose-600 dark:text-rose-400",
        label: "Gap",
      };
    default:
      return {
        rail: "bg-border",
        text: "text-muted-foreground",
        label: "Unscanned",
      };
  }
}

function computeUnitStats(unit: Topic, coverageMap: Record<string, TopicCoverage>) {
  const leaves = collectDescendantLeaves(unit);
  let mastered = 0;
  let learning = 0;
  let gaps = 0;
  let pinned = 0;
  const scored: number[] = [];

  for (const leaf of leaves) {
    if (leaf.manual_status === "pinned") pinned += 1;
    const cov = coverageMap[leaf.id];
    if (cov && typeof cov.score === "number") scored.push(cov.score);
    const ui = mapCoverageStatusToUi(cov?.status, leaf.manual_status);
    if (ui === "mastered") mastered += 1;
    else if (ui === "learning") learning += 1;
    else if (ui === "gap") gaps += 1;
  }

  const unitCov = coverageMap[unit.id];
  const pct =
    unitCov && typeof unitCov.score === "number"
      ? Math.round(unitCov.score)
      : scored.length > 0
        ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length)
        : null;

  return {
    leafCount: leaves.length,
    mastered,
    learning,
    gaps,
    pinned,
    pct,
  };
}

interface SubtopicRowProps {
  topic: Topic;
  depth: number;
  numbering: string;
  rootModuleTitle: string;
  coverageMap: Record<string, TopicCoverage>;
  activeSyllabusId: string | null;
  fullTree: Topic[];
  onTreeUpdate: (nextTree: Topic[]) => void;
  onInspectTopic: (topic: Topic) => void;
  onFindSubtopicVideo: (topic: Topic, rootTitle: string) => void;
  onToggleManualStatus: (topicId: string, next: ManualStatus) => Promise<void>;
}

function SubtopicRow({
  topic,
  depth,
  numbering,
  rootModuleTitle,
  coverageMap,
  activeSyllabusId,
  fullTree,
  onTreeUpdate,
  onInspectTopic,
  onFindSubtopicVideo,
  onToggleManualStatus,
}: SubtopicRowProps) {
  const kids = topic.children || [];
  const cov = coverageMap[topic.id];
  const uiStatus = mapCoverageStatusToUi(cov?.status, topic.manual_status);
  const accent = getStatusAccent(uiStatus);
  const displayPct = cov !== undefined ? Math.round(cov.score) : null;
  const isPinned = topic.manual_status === "pinned";
  const isSelfMastered = topic.manual_status === "mastered";

  return (
    <div>
      <div
        onClick={() => onInspectTopic(topic)}
        className={cn(
          "group relative flex cursor-pointer flex-col justify-between gap-3 py-3.5 pr-4 transition-colors hover:bg-muted/35 sm:flex-row sm:items-center sm:pr-5",
          depth > 1 && "bg-muted/[0.12]",
        )}
        style={{ paddingLeft: `${depth > 1 ? 20 + (depth - 1) * 20 : 18}px` }}
      >
        {/* Hairline vertical status bar */}
        <span
          aria-hidden
          className={cn("absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full", accent.rail)}
        />

        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="w-8 shrink-0 pt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
            {numbering}
          </span>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h4 className="text-sm font-medium leading-snug text-foreground transition-colors group-hover:text-primary">
                {topic.title}
              </h4>

              <span
                className={cn(
                  "font-mono text-[10px] font-semibold uppercase tracking-wide",
                  accent.text,
                )}
              >
                {accent.label}
              </span>

              {isPinned && (
                <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                  <Bookmark className="h-2.5 w-2.5 fill-current" />
                  Exam Focus
                </span>
              )}

              {isSelfMastered && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3 w-3" />
                  Verified
                </span>
              )}
            </div>

            {(cov?.reason || topic.description) && (
              <p className="line-clamp-1 text-xs text-muted-foreground">
                {cov?.reason || topic.description}
              </p>
            )}
          </div>
        </div>

        {/* Right telemetry + compact hover/accessible controls */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex shrink-0 items-center justify-between gap-3 pl-11 sm:justify-end sm:pl-0"
        >
          <div className="flex items-center gap-1 opacity-100 transition-opacity sm:opacity-75 sm:group-hover:opacity-100">
            <button
              type="button"
              onClick={() => void onToggleManualStatus(topic.id, isPinned ? "none" : "pinned")}
              title={isPinned ? "Unpin exam topic" : "Pin for exam focus"}
              className={cn(
                "rounded-md p-1.5 transition-colors hover:bg-muted",
                isPinned ? "text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Bookmark className={cn("h-3.5 w-3.5", isPinned && "fill-current")} />
            </button>

            {activeSyllabusId && (
              <InlineTopicEditor
                syllabusId={activeSyllabusId}
                tree={fullTree}
                topic={topic}
                onTreeUpdate={onTreeUpdate}
              />
            )}

            <button
              type="button"
              onClick={() => onInspectTopic(topic)}
              title="Inspect coverage & citations"
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Eye className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onFindSubtopicVideo(topic, rootModuleTitle)}
              className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/60 px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-500"
            >
              <Youtube className="h-3 w-3 text-rose-500" />
              <span>Lectures</span>
            </button>
          </div>

          <div className="flex w-20 items-center justify-end gap-2">
            <div className="h-1 w-10 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full transition-all duration-300", accent.rail)}
                style={{ width: `${displayPct ?? 0}%` }}
              />
            </div>
            <span className="w-8 text-right font-mono text-xs tabular-nums text-foreground">
              {displayPct !== null ? `${displayPct}%` : "—"}
            </span>
          </div>
        </div>
      </div>

      {kids.length > 0 && (
        <div className="divide-y divide-border/40 border-t border-border/40">
          {kids.map((grandChild, gIdx) => (
            <SubtopicRow
              key={grandChild.id}
              topic={grandChild}
              depth={depth + 1}
              numbering={`${numbering}.${gIdx + 1}`}
              rootModuleTitle={rootModuleTitle}
              coverageMap={coverageMap}
              activeSyllabusId={activeSyllabusId}
              fullTree={fullTree}
              onTreeUpdate={onTreeUpdate}
              onInspectTopic={onInspectTopic}
              onFindSubtopicVideo={onFindSubtopicVideo}
              onToggleManualStatus={onToggleManualStatus}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function SyllabusPage() {
  const { user, loading, signInAsDemo } = useAuth();

  // Workbench Navigation & Filter State
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [focusedUnitId, setFocusedUnitId] = useState<string | "all">("all");
  const [collapsedInAllView, setCollapsedInAllView] = useState<Record<string, boolean>>({});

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

  // Upload State (shared between Empty State Workbench and Modal)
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

  const containerRef = useGsapEntrance(".gsap-syllabus", 0.04);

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

  // Keyboard Escape handler for drawers/modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (activeVideoModal) {
        setActiveVideoModal(null);
      } else if (videoDrawerContext) {
        setVideoDrawerContext(null);
      } else if (showUploadModal && !isUploading) {
        setShowUploadModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeVideoModal, videoDrawerContext, showUploadModal, isUploading]);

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
      setFocusedUnitId("all");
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
        setCollapsedInAllView({});
        setFocusedUnitId(sylData.tree[0]?.id ?? "all");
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
          setFocusedUnitId("all");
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
        setInspectorTopic((prev) =>
          prev && prev.id === topicId ? findTopicById(updated.tree, topicId) : prev,
        );
        toast.success(
          next === "mastered"
            ? "Marked topic as mastered"
            : next === "pinned"
              ? "Pinned topic for exam focus"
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

      toast.success("Syllabus uploaded & parsed");
      setSyllabusList((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setSelectedSyllabusId(created.id);
      setActiveSyllabus(created);
      setFocusedUnitId(created.tree[0]?.id ?? "all");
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
      badge: `UNIT ${String(index + 1).padStart(2, "0")} · MODULE PLAYLISTS`,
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
    if (syllabusList.length === 0) return [];
    return activeSyllabus?.tree || [];
  }, [syllabusList.length, activeSyllabus]);

  const coverageMap = useMemo(() => coverage?.topics ?? {}, [coverage]);

  const filteredTree = useMemo(
    () => filterTree(displayedTree, searchQuery, statusFilter, coverageMap),
    [displayedTree, searchQuery, statusFilter, coverageMap],
  );

  const leafTopics = useMemo(() => collectLeafTopics(displayedTree), [displayedTree]);

  const counts = useMemo(() => {
    let mastered = 0;
    let learning = 0;
    let gaps = 0;
    let pinned = 0;
    for (const leaf of leafTopics) {
      if (leaf.manual_status === "pinned") pinned += 1;
      const ui = mapCoverageStatusToUi(coverageMap[leaf.id]?.status, leaf.manual_status);
      if (ui === "mastered") mastered += 1;
      else if (ui === "learning") learning += 1;
      else if (ui === "gap") gaps += 1;
    }
    return {
      total: leafTopics.length,
      mastered,
      learning,
      gaps,
      pinned,
      unscanned: Math.max(0, leafTopics.length - mastered - learning - gaps),
    };
  }, [leafTopics, coverageMap]);

  if (loading || !user) return null;

  const isRealSyllabusActive = syllabusList.length > 0 && Boolean(selectedSyllabusId);
  const metadata = activeSyllabus?.metadata;
  const overallRounded = coverage ? Math.round(coverage.overall_score) : null;

  const isSearchingOrFiltering = searchQuery.trim().length > 0 || statusFilter !== "all";
  const effectiveFocus =
    isSearchingOrFiltering || focusedUnitId === "all"
      ? "all"
      : displayedTree.some((u) => u.id === focusedUnitId)
        ? focusedUnitId
        : "all";

  const visibleUnits =
    effectiveFocus === "all" ? filteredTree : filteredTree.filter((u) => u.id === effectiveFocus);

  const focusedIndex =
    effectiveFocus !== "all" ? displayedTree.findIndex((u) => u.id === effectiveFocus) : -1;
  const prevUnit = focusedIndex > 0 ? displayedTree[focusedIndex - 1] : null;
  const nextUnit =
    focusedIndex >= 0 && focusedIndex < displayedTree.length - 1
      ? displayedTree[focusedIndex + 1]
      : null;

  return (
    <div className="min-h-screen pb-28 pt-14 text-foreground selection:bg-primary/25 selection:text-foreground sm:pt-16">
      <SiteHeader />

      <main ref={containerRef} className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-8">
        {/* Editorial Masthead & Command Strip */}
        <header className="gsap-syllabus flex flex-col justify-between gap-5 border-b border-border/70 pb-6 lg:flex-row lg:items-end">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              <span>Curriculum Workbench</span>
              {isRealSyllabusActive && (
                <>
                  <span>/</span>
                  <span className="text-foreground">
                    {displayedTree.length} {displayedTree.length === 1 ? "Unit" : "Units"} ·{" "}
                    {counts.total} Topics
                  </span>
                </>
              )}
            </div>

            <h1 className="truncate text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {activeSyllabus?.name || "Syllabus Intelligence"}
            </h1>

            {isRealSyllabusActive && metadata && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {metadata.estimated_total_hours != null && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-primary" />
                    {metadata.estimated_total_hours} est. hrs
                  </span>
                )}
                {metadata.exam_dates.map((dt) => (
                  <span
                    key={dt}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-amber-600 dark:text-amber-400"
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    Exam {dt}
                  </span>
                ))}
                {metadata.recommended_textbooks.length > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5" />
                    {metadata.recommended_textbooks.slice(0, 2).join(" · ")}
                    {metadata.recommended_textbooks.length > 2
                      ? ` +${metadata.recommended_textbooks.length - 2}`
                      : ""}
                  </span>
                )}
                {metadata.grading_notes && (
                  <span className="truncate text-muted-foreground/85">
                    {metadata.grading_notes}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRealSyllabusActive && (
              <>
                <select
                  data-agent-target="syllabus-select"
                  value={selectedSyllabusId || ""}
                  onChange={(e) => {
                    setConfirmDeleteId(null);
                    setSearchQuery("");
                    setStatusFilter("all");
                    setSelectedSyllabusId(e.target.value);
                  }}
                  aria-label="Select active syllabus"
                  className="h-9 max-w-[230px] rounded-lg border border-border/80 bg-background px-3 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {syllabusList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({new Date(s.created_at).toLocaleDateString()})
                    </option>
                  ))}
                </select>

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
                  className="h-9 gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  {isScanningCoverage ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span className="tabular-nums">
                        Scanning{" "}
                        {scanProgress ? `${scanProgress.completed}/${scanProgress.total}` : "..."}
                      </span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{coverage ? "Re-scan Notes" : "Scan Coverage"}</span>
                    </>
                  )}
                </Button>

                {selectedSyllabusId &&
                  (confirmDeleteId === selectedSyllabusId ? (
                    <div className="flex items-center gap-1 rounded-lg border border-destructive/40 bg-destructive/5 px-1.5 py-1">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={deletingSyllabusId === selectedSyllabusId}
                        onClick={() => void handleDeleteSyllabus(selectedSyllabusId)}
                        className="h-7 rounded px-2.5 text-xs font-semibold"
                      >
                        {deletingSyllabusId === selectedSyllabusId ? "Deleting..." : "Confirm"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={deletingSyllabusId === selectedSyllabusId}
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-7 rounded px-2 text-xs"
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirmDeleteId(selectedSyllabusId)}
                      title="Delete current syllabus"
                      className="h-9 w-9 rounded-lg p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ))}
              </>
            )}

            <Button
              data-agent-target="upload-syllabus-btn"
              onClick={() => setShowUploadModal(true)}
              size="sm"
              variant={isRealSyllabusActive ? "outline" : "default"}
              className="h-9 gap-1.5 rounded-lg px-3.5 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Syllabus</span>
            </Button>

            <Link href="/gaps" data-agent-target="syllabus-gaps-btn">
              <Button
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 rounded-lg px-3 text-xs font-semibold"
              >
                <Target className="h-3.5 w-3.5 text-primary" />
                <span>Gap Analysis</span>
                <ArrowRight className="h-3 w-3 opacity-70" />
              </Button>
            </Link>
          </div>
        </header>

        {/* Empty State: Zero Dummy Syllabi — Direct Ingestion Workbench */}
        {!isRealSyllabusActive ? (
          <section className="gsap-syllabus grid grid-cols-1 gap-10 py-10 lg:grid-cols-12 lg:items-start">
            <div className="space-y-6 lg:col-span-7">
              <div className="space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-primary">
                  No Course Loaded
                </span>
                <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                  Add your first course syllabus to start tracking coverage
                </h2>
                <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                  Upload a course PDF, snap a photo of a printed syllabus, or paste unit outlines.
                  Polaris extracts units and subtopics cleanly without sample placeholders.
                </p>
              </div>

              <form
                onSubmit={handleUploadSyllabus}
                className="space-y-4 rounded-xl border border-border/70 bg-card/40 p-5 sm:p-6"
              >
                <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-3">
                  <div className="flex gap-4 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setUploadTab("file")}
                      className={cn(
                        "border-b-2 pb-1 transition-colors",
                        uploadTab === "file"
                          ? "border-primary text-foreground"
                          : "border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      PDF or Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => setUploadTab("text")}
                      className={cn(
                        "border-b-2 pb-1 transition-colors",
                        uploadTab === "text"
                          ? "border-primary text-foreground"
                          : "border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Paste Text
                    </button>
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    PDF · JPG · PNG · TXT
                  </span>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-foreground">
                    Course Name
                  </label>
                  <input
                    type="text"
                    value={syllabusName}
                    onChange={(e) => setSyllabusName(e.target.value)}
                    placeholder="e.g. CS 301 — Operating Systems"
                    required
                    className="h-9 w-full rounded-lg border border-border/80 bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                {uploadTab === "file" ? (
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer rounded-lg border border-dashed border-border bg-muted/20 p-6 text-center transition-colors hover:border-primary/60 hover:bg-muted/30"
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
                        <img
                          src={imagePreviewUrl}
                          alt="Syllabus Preview"
                          className="mx-auto max-h-40 rounded border border-border/70 object-contain"
                        />
                        <p className="font-mono text-xs font-medium text-primary">
                          {uploadFile?.name}
                        </p>
                      </div>
                    ) : uploadFile ? (
                      <div className="space-y-1">
                        <FileText className="mx-auto h-6 w-6 text-primary" />
                        <p className="font-mono text-xs font-medium text-foreground">
                          {uploadFile.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground">Click to replace file</p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Upload className="mx-auto h-5 w-5 text-muted-foreground" />
                        <p className="text-xs font-medium text-foreground">
                          Select a syllabus PDF or photo
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Up to 20 MB · Vision OCR enabled for camera captures
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <textarea
                    value={syllabusText}
                    onChange={(e) => setSyllabusText(e.target.value)}
                    placeholder="Paste modules, unit numbers, and topic lists..."
                    rows={6}
                    required
                    className="w-full resize-none rounded-lg border border-border/80 bg-background p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                )}

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    disabled={isUploading}
                    size="sm"
                    className="h-9 gap-2 rounded-lg px-4 text-xs font-semibold"
                  >
                    {isUploading ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        <span>Parsing Syllabus…</span>
                      </>
                    ) : (
                      <>
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Build Curriculum Workbench</span>
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </div>

            {/* Minimal workflow steps rail */}
            <aside className="space-y-5 border-t border-border/60 pt-6 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                How It Works
              </p>
              <ol className="space-y-6">
                <li className="flex gap-4">
                  <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                    01
                  </span>
                  <div className="space-y-1">
                    <h3 className="text-sm font-medium text-foreground">
                      Structured unit &amp; subtopic tree
                    </h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      PDFs, screenshots, and raw text are parsed into numbered units and editable
                      leaf topics—including exam dates and textbooks when present.
                    </p>
                  </div>
                </li>
                <li className="flex gap-4">
                  <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                    02
                  </span>
                  <div className="space-y-1">
                    <h3 className="text-sm font-medium text-foreground">
                      Note-to-topic coverage grading
                    </h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Scope any subset of your uploaded course notes and stream per-module coverage
                      scores with exact citations and missing concepts.
                    </p>
                  </div>
                </li>
                <li className="flex gap-4">
                  <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                    03
                  </span>
                  <div className="space-y-1">
                    <h3 className="text-sm font-medium text-foreground">
                      Targeted revision &amp; lecture playlists
                    </h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Filter straight to uncovered gaps, bookmark high-yield exam topics, and watch
                      ranked lecture breakdowns inline.
                    </p>
                  </div>
                </li>
              </ol>
            </aside>
          </section>
        ) : (
          <>
            <HowToUse
              id="syllabus"
              className="gsap-syllabus mt-5"
              steps={[
                {
                  title: "Select your course notes",
                  description:
                    "Pick which uploaded documents belong to this syllabus before scanning coverage.",
                },
                {
                  title: "Scan per-module coverage",
                  description:
                    "Run a coverage scan to compute exact topic scores, citations, and missing concepts.",
                },
                {
                  title: "Drill into weak topics",
                  description:
                    "Click any topic row to edit status, inspect note citations, or open lecture videos.",
                },
              ]}
            />

            {/* Single Hairline Telemetry Ribbon (Replaces 3 generic StatCard boxes) */}
            <section className="gsap-syllabus mt-5 grid grid-cols-1 divide-y divide-border/60 rounded-xl border border-border/70 bg-card/40 md:grid-cols-12 md:divide-x md:divide-y-0">
              <div className="flex flex-col justify-between gap-3 p-4 md:col-span-6">
                <div className="flex items-baseline justify-between gap-4">
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                      {overallRounded !== null ? `${overallRounded}%` : "Unscanned"}
                    </span>
                    <span className="text-xs text-muted-foreground">overall note coverage</span>
                    {coverage?.score_delta != null && (
                      <span
                        className={cn(
                          "font-mono text-[11px] tabular-nums",
                          coverage.score_delta >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400",
                        )}
                      >
                        {coverage.score_delta >= 0 ? "+" : ""}
                        {Math.round(coverage.score_delta)}%
                      </span>
                    )}
                  </div>

                  {coverage?.is_stale ? (
                    <button
                      type="button"
                      disabled={isScanningCoverage}
                      onClick={() => void handleRunCoverageScan(true)}
                      className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-600 transition-colors hover:bg-amber-500/25 dark:text-amber-400"
                    >
                      <AlertTriangle className="h-3 w-3" />
                      Notes updated · Re-scan
                    </button>
                  ) : coverage === null && !isScanningCoverage ? (
                    <button
                      type="button"
                      onClick={() => void handleRunCoverageScan(false)}
                      className="font-mono text-[11px] font-medium text-primary hover:underline"
                    >
                      Run initial scan →
                    </button>
                  ) : null}
                </div>

                {/* Proportional segmented bar across leaf topics */}
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  {counts.total > 0 && (
                    <>
                      <div
                        className="bg-emerald-500 transition-all duration-500"
                        style={{ width: `${(counts.mastered / counts.total) * 100}%` }}
                      />
                      <div
                        className="bg-amber-500 transition-all duration-500"
                        style={{ width: `${(counts.learning / counts.total) * 100}%` }}
                      />
                      <div
                        className="bg-rose-500 transition-all duration-500"
                        style={{ width: `${(counts.gaps / counts.total) * 100}%` }}
                      />
                    </>
                  )}
                </div>
              </div>

              {/* Interactive Topic Breakdown & Quick Filters */}
              <div className="flex flex-wrap items-center gap-2 p-4 md:col-span-6">
                {(
                  [
                    { id: "all", label: "All", count: counts.total, dot: "bg-foreground/40" },
                    {
                      id: "mastered",
                      label: "Mastered",
                      count: counts.mastered,
                      dot: "bg-emerald-500",
                    },
                    {
                      id: "learning",
                      label: "In Review",
                      count: counts.learning,
                      dot: "bg-amber-500",
                    },
                    { id: "gap", label: "Gaps", count: counts.gaps, dot: "bg-rose-500" },
                    { id: "pinned", label: "Exam Focus", count: counts.pinned, dot: "bg-primary" },
                  ] as const
                ).map((item) => {
                  const active = statusFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setStatusFilter(item.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
                        active
                          ? "border-primary/50 bg-primary/10 font-semibold text-foreground"
                          : "border-border/60 bg-background/50 text-muted-foreground hover:border-border hover:text-foreground",
                      )}
                    >
                      <span className={cn("h-1.5 w-1.5 rounded-full", item.dot)} />
                      <span>{item.label}</span>
                      <span className="font-mono text-[11px] tabular-nums opacity-75">
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Split Master-Detail Curriculum Workbench */}
            <div className="gsap-syllabus mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
              {/* Left Sticky Course Spine */}
              <aside className="space-y-4 lg:sticky lg:top-20 lg:col-span-4">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    data-agent-target="syllabus-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter units or topics..."
                    className="h-9 w-full rounded-lg border border-border/80 bg-background pl-9 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear filter"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <nav
                  aria-label="Course units"
                  className="overflow-hidden rounded-xl border border-border/70 bg-card/30"
                >
                  <div className="flex items-center justify-between border-b border-border/60 px-3.5 py-2.5">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Unit Spine
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setStatusFilter("all");
                        setFocusedUnitId("all");
                      }}
                      className={cn(
                        "font-mono text-[11px] transition-colors",
                        effectiveFocus === "all"
                          ? "font-semibold text-primary"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      View All
                    </button>
                  </div>

                  <div className="divide-y divide-border/40">
                    {displayedTree.map((unit, idx) => {
                      const stats = computeUnitStats(unit, coverageMap);
                      const isSelected = effectiveFocus === unit.id;
                      return (
                        <button
                          key={unit.id}
                          type="button"
                          onClick={() => {
                            if (isSearchingOrFiltering) {
                              setSearchQuery("");
                              setStatusFilter("all");
                            }
                            setFocusedUnitId(unit.id);
                          }}
                          className={cn(
                            "group flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors",
                            isSelected ? "bg-primary/[0.08] text-foreground" : "hover:bg-muted/40",
                          )}
                        >
                          <span
                            className={cn(
                              "mt-0.5 font-mono text-[11px] font-semibold tabular-nums",
                              isSelected ? "text-primary" : "text-muted-foreground",
                            )}
                          >
                            {String(idx + 1).padStart(2, "0")}
                          </span>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <p className="line-clamp-2 text-xs font-medium leading-snug text-foreground">
                              {unit.title}
                            </p>
                            <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                              <span className="tabular-nums">
                                {stats.leafCount} topics
                                {stats.gaps > 0 && (
                                  <span className="ml-1.5 font-mono text-rose-500">
                                    · {stats.gaps} {stats.gaps === 1 ? "gap" : "gaps"}
                                  </span>
                                )}
                              </span>
                              <span className="font-mono tabular-nums text-foreground/80">
                                {stats.pct !== null ? `${stats.pct}%` : "—"}
                              </span>
                            </div>
                            <div className="h-0.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full bg-primary transition-all duration-300"
                                style={{ width: `${stats.pct ?? 0}%` }}
                              />
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </nav>
              </aside>

              {/* Right Focused Curriculum Sheet */}
              <section className="space-y-6 lg:col-span-8">
                {visibleUnits.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border/80 bg-card/30 px-6 py-14 text-center">
                    <p className="text-sm font-medium text-foreground">No matching topics found</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Try clearing your search query or switching the status filter back to All.
                    </p>
                    {(searchQuery || statusFilter !== "all") && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSearchQuery("");
                          setStatusFilter("all");
                        }}
                        className="mt-4 h-8 rounded-lg text-xs"
                      >
                        Reset Filters
                      </Button>
                    )}
                  </div>
                ) : (
                  visibleUnits.map((unit) => {
                    const realIndex = displayedTree.findIndex((u) => u.id === unit.id);
                    const unitNumber = realIndex >= 0 ? realIndex + 1 : 1;
                    const stats = computeUnitStats(unit, coverageMap);
                    const kids = unit.children || [];
                    const isAllMode = effectiveFocus === "all";
                    const isExpanded = isAllMode ? !(collapsedInAllView[unit.id] ?? false) : true;

                    return (
                      <article
                        key={unit.id}
                        className="overflow-hidden rounded-xl border border-border/75 bg-card/45"
                      >
                        {/* Unit Header */}
                        <div className="flex flex-col justify-between gap-4 border-b border-border/60 px-5 py-4 sm:flex-row sm:items-start">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
                              {isAllMode && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCollapsedInAllView((prev) => ({
                                      ...prev,
                                      [unit.id]: !isExpanded,
                                    }))
                                  }
                                  aria-label="Toggle unit rows"
                                  className="rounded p-0.5 hover:bg-muted hover:text-foreground"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                              <span className="font-semibold text-primary">
                                UNIT {String(unitNumber).padStart(2, "0")}
                              </span>
                              <span>·</span>
                              <span className="tabular-nums">{stats.leafCount} subtopics</span>
                              {unit.estimated_hours != null && unit.estimated_hours > 0 && (
                                <>
                                  <span>·</span>
                                  <span className="tabular-nums">{unit.estimated_hours} hrs</span>
                                </>
                              )}
                              {stats.pct !== null && (
                                <>
                                  <span>·</span>
                                  <span className="font-semibold tabular-nums text-foreground">
                                    {stats.pct}% covered
                                  </span>
                                </>
                              )}
                            </div>

                            <h2 className="text-lg font-semibold tracking-tight text-foreground">
                              {unit.title}
                            </h2>

                            {unit.description && (
                              <p className="text-xs leading-relaxed text-muted-foreground">
                                {unit.description}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {isRealSyllabusActive && selectedSyllabusId && (
                              <InlineTopicEditor
                                syllabusId={selectedSyllabusId}
                                tree={displayedTree}
                                topic={unit}
                                onTreeUpdate={handleTreeUpdate}
                              />
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setInspectorTopic(unit)}
                              className="h-8 gap-1.5 rounded-lg text-xs"
                            >
                              <Eye className="h-3.5 w-3.5 text-primary" />
                              <span>Inspect</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void handleFindVideosForModule(unit, unitNumber - 1)}
                              className="h-8 gap-1.5 rounded-lg border-rose-500/30 bg-rose-500/5 text-xs font-medium text-rose-500 hover:bg-rose-500/15 hover:text-rose-400"
                            >
                              <Youtube className="h-3.5 w-3.5" />
                              <span>Module Lectures</span>
                            </Button>
                          </div>
                        </div>

                        {/* Subtopic Rows */}
                        {isExpanded && (
                          <div className="divide-y divide-border/50">
                            {kids.length === 0 ? (
                              <div className="px-5 py-8 text-center text-xs text-muted-foreground">
                                No subtopics listed in this unit. Click Inspect to review unit-level
                                coverage or use &quot;+&quot; above to add subtopics.
                              </div>
                            ) : (
                              kids.map((child, cIdx) => (
                                <SubtopicRow
                                  key={child.id}
                                  topic={child}
                                  depth={1}
                                  numbering={`${unitNumber}.${cIdx + 1}`}
                                  rootModuleTitle={unit.title}
                                  coverageMap={coverageMap}
                                  activeSyllabusId={
                                    isRealSyllabusActive ? selectedSyllabusId : null
                                  }
                                  fullTree={displayedTree}
                                  onTreeUpdate={handleTreeUpdate}
                                  onInspectTopic={setInspectorTopic}
                                  onFindSubtopicVideo={handleFindVideosForSubtopic}
                                  onToggleManualStatus={handleToggleManualStatus}
                                />
                              ))
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })
                )}

                {/* Focused Unit Prev/Next Navigation */}
                {effectiveFocus !== "all" && (prevUnit || nextUnit) && (
                  <div className="flex items-center justify-between gap-3 pt-1">
                    {prevUnit ? (
                      <button
                        type="button"
                        onClick={() => setFocusedUnitId(prevUnit.id)}
                        className="group flex items-center gap-2 rounded-lg border border-border/70 bg-card/30 px-3 py-2 text-left text-xs transition-colors hover:border-border hover:bg-muted/40"
                      >
                        <ArrowLeft className="h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground" />
                        <span className="max-w-[200px] truncate font-medium text-foreground">
                          {prevUnit.title}
                        </span>
                      </button>
                    ) : (
                      <div />
                    )}

                    {nextUnit && (
                      <button
                        type="button"
                        onClick={() => setFocusedUnitId(nextUnit.id)}
                        className="group flex items-center gap-2 rounded-lg border border-border/70 bg-card/30 px-3 py-2 text-right text-xs transition-colors hover:border-border hover:bg-muted/40"
                      >
                        <span className="max-w-[200px] truncate font-medium text-foreground">
                          {nextUnit.title}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground" />
                      </button>
                    )}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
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
        <div
          onClick={() => !isUploading && setShowUploadModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm duration-150 animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-5 rounded-2xl border border-border bg-card p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-foreground">Add Course Syllabus</h3>
                <p className="text-xs text-muted-foreground">
                  Upload a PDF, camera photo, or paste your curriculum outline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isUploading && setShowUploadModal(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-4 border-b border-border/60 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setUploadTab("file")}
                className={cn(
                  "flex items-center gap-1.5 border-b-2 pb-2 transition-colors",
                  uploadTab === "file"
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Upload PDF / Photo</span>
              </button>
              <button
                type="button"
                onClick={() => setUploadTab("text")}
                className={cn(
                  "flex items-center gap-1.5 border-b-2 pb-2 transition-colors",
                  uploadTab === "text"
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Paste Syllabus Text</span>
              </button>
            </div>

            <form onSubmit={handleUploadSyllabus} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-foreground">
                  Course or Subject Name
                </label>
                <input
                  type="text"
                  value={syllabusName}
                  onChange={(e) => setSyllabusName(e.target.value)}
                  placeholder="e.g. CS 301 — Operating Systems"
                  required
                  className="h-9 w-full rounded-lg border border-border/80 bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              {uploadTab === "file" ? (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-foreground">
                    Syllabus File (PDF, JPG, PNG, WebP, TXT)
                  </label>
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer rounded-xl border border-dashed border-border bg-muted/20 p-5 text-center transition-colors hover:border-primary/60"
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
                        <div className="mx-auto max-h-44 overflow-hidden rounded-lg border border-border/80 bg-black/20">
                          <img
                            src={imagePreviewUrl}
                            alt="Syllabus Preview"
                            className="mx-auto max-h-44 object-contain"
                          />
                        </div>
                        <div className="flex items-center justify-center gap-1.5 truncate font-mono text-xs font-medium text-primary">
                          <ImageIcon className="h-3.5 w-3.5" />
                          <span className="truncate">{uploadFile?.name}</span>
                          <span className="text-[10px] text-muted-foreground">
                            ({Math.round((uploadFile?.size || 0) / 1024)} KB)
                          </span>
                        </div>
                      </div>
                    ) : uploadFile ? (
                      <div className="space-y-1">
                        <FileText className="mx-auto mb-1 h-6 w-6 text-primary" />
                        <p className="truncate font-mono text-xs font-medium text-primary">
                          {uploadFile.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground">Click to change file</p>
                      </div>
                    ) : (
                      <>
                        <Upload className="mx-auto mb-2 h-5 w-5 text-muted-foreground" />
                        <p className="text-xs font-medium text-foreground">
                          Click to select a PDF or syllabus photo
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          Up to 20 MB · Vision OCR ready
                        </p>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-foreground">
                    Syllabus Text
                  </label>
                  <textarea
                    value={syllabusText}
                    onChange={(e) => setSyllabusText(e.target.value)}
                    placeholder="Paste modules, unit breakdowns, chapters, and subtopics..."
                    rows={6}
                    required
                    className="w-full resize-none rounded-lg border border-border/80 bg-background p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowUploadModal(false)}
                  disabled={isUploading}
                  className="h-9 rounded-lg text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isUploading}
                  size="sm"
                  className="h-9 gap-2 rounded-lg text-xs font-semibold"
                >
                  {isUploading ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Extracting…</span>
                    </>
                  ) : (
                    <>
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Extract Syllabus</span>
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Suggested Videos & Playlists Drawer */}
      {videoDrawerContext && (
        <div
          onClick={() => setVideoDrawerContext(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-3 backdrop-blur-sm duration-150 animate-in fade-in sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/80 px-5 py-4">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-rose-500">
                  <span>{videoDrawerContext.badge}</span>
                  {videoDrawerContext.type === "module" && (
                    <span className="text-muted-foreground">
                      · {videoDrawerContext.subtopics.length} subtopics
                    </span>
                  )}
                </div>
                <h3 className="flex items-center gap-2 truncate text-base font-semibold text-foreground sm:text-lg">
                  <Youtube className="h-5 w-5 shrink-0 text-rose-500" />
                  <span className="truncate">{videoDrawerContext.title}</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setVideoDrawerContext(null)}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-5">
              {loadingResources ? (
                <div className="space-y-2 py-16 text-center">
                  <RefreshCw className="mx-auto h-6 w-6 animate-spin text-rose-500" />
                  <h4 className="text-sm font-semibold text-foreground">
                    Finding lecture breakdowns &amp; playlists…
                  </h4>
                  <p className="font-mono text-xs text-muted-foreground">
                    {videoDrawerContext.title}
                  </p>
                </div>
              ) : videoDrawerContext.type === "subtopic" ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Recommended Lectures
                    </h4>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {directVideos.length || (blockResources?.videos.length ?? 0)} found
                    </span>
                  </div>

                  {(() => {
                    const vids =
                      directVideos.length > 0 ? directVideos : (blockResources?.videos ?? []);

                    if (vids.length === 0) {
                      return (
                        <div className="rounded-xl border border-border/60 bg-muted/20 p-8 text-center text-xs text-muted-foreground">
                          No video tutorials discovered for this subtopic yet.
                        </div>
                      );
                    }

                    return (
                      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                        {vids.map((video, vIdx) => (
                          <div
                            key={vIdx}
                            className="group flex flex-col justify-between space-y-3 rounded-xl border border-border/75 bg-background/50 p-3.5 transition-colors hover:border-primary/40"
                          >
                            <div className="space-y-2.5">
                              <div className="flex gap-3">
                                <div className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-muted sm:w-32">
                                  <img
                                    src={video.thumbnail_url}
                                    alt={video.title}
                                    className="h-full w-full object-cover"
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
                                  <h5 className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">
                                    {video.title}
                                  </h5>
                                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                                    {video.channel_title}
                                  </p>
                                </div>
                              </div>

                              {video.why_recommended && (
                                <p className="rounded-lg bg-muted/40 p-2 text-[11px] leading-relaxed text-muted-foreground">
                                  {video.why_recommended}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => openVideoModal(video)}
                                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                              >
                                <Play className="h-3 w-3 fill-current" />
                                <span>Watch Inline</span>
                              </button>
                              <a
                                href={video.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-center rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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
                      <h4 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <ListVideo className="h-4 w-4 text-rose-500" />
                        <span>Full Course Playlists</span>
                      </h4>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {blockResources.playlists.length} playlists
                      </span>
                    </div>

                    {blockResources.playlists.length === 0 ? (
                      <div className="rounded-xl border border-border/50 bg-muted/20 p-4 text-center text-xs text-muted-foreground">
                        No full playlists matched this module.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                        {blockResources.playlists.map((pl, pIdx) => (
                          <div
                            key={pIdx}
                            className="flex flex-col justify-between overflow-hidden rounded-xl border border-border/75 bg-background/50 transition-colors hover:border-rose-500/40"
                          >
                            <div className="relative aspect-video overflow-hidden bg-muted">
                              <img
                                src={pl.thumbnail_url}
                                alt={pl.title}
                                className="h-full w-full object-cover"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = "none";
                                }}
                              />
                              <span className="absolute bottom-2 left-2 rounded bg-black/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                                {pl.video_count || "Playlist"}
                              </span>
                            </div>

                            <div className="flex flex-1 flex-col justify-between space-y-2 p-3">
                              <div>
                                <h5 className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">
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
                                className="flex w-full items-center justify-center gap-1 rounded-lg border border-rose-500/25 bg-rose-500/10 py-1.5 text-[11px] font-semibold text-rose-500 transition-colors hover:bg-rose-500/20"
                              >
                                <span>Open Playlist</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 pt-2">
                    <h4 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <Play className="h-4 w-4 text-primary" />
                      <span>Topic Breakdowns</span>
                    </h4>

                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setActiveSubtopicFilter("all")}
                        className={cn(
                          "whitespace-nowrap rounded-lg border px-3 py-1 text-xs font-medium transition-colors",
                          activeSubtopicFilter === "all"
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border/70 bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        All ({blockResources.videos.length})
                      </button>

                      {videoDrawerContext.subtopics.map((sub) => {
                        const subVids = blockResources.subtopics_resources[sub.title] || [];
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => setActiveSubtopicFilter(sub.title)}
                            className={cn(
                              "flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1 text-xs font-medium transition-colors",
                              activeSubtopicFilter === sub.title
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border/70 bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <span>{sub.title}</span>
                            <span className="font-mono text-[10px] opacity-75">
                              {subVids.length}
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
                          <div className="rounded-xl border border-border/50 bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                            No specific lectures found for this selection.
                          </div>
                        );
                      }

                      return (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {displayedVideos.map((video, vIdx) => (
                            <div
                              key={vIdx}
                              className="flex flex-col justify-between space-y-3 rounded-xl border border-border/75 bg-background/50 p-3.5 transition-colors hover:border-primary/40"
                            >
                              <div className="space-y-2.5">
                                <div className="flex gap-3">
                                  <div className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-muted sm:w-32">
                                    <img
                                      src={video.thumbnail_url}
                                      alt={video.title}
                                      className="h-full w-full object-cover"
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
                                    <h5 className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">
                                      {video.title}
                                    </h5>
                                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                                      {video.channel_title}
                                    </p>
                                  </div>
                                </div>

                                {video.why_recommended && (
                                  <p className="rounded-lg bg-muted/40 p-2 text-[11px] leading-relaxed text-muted-foreground">
                                    {video.why_recommended}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => openVideoModal(video)}
                                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                                >
                                  <Play className="h-3 w-3 fill-current" />
                                  <span>Watch Inline</span>
                                </button>
                                <a
                                  href={video.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center justify-center rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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
        <div
          onClick={() => setActiveVideoModal(null)}
          className="z-60 fixed inset-0 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm duration-150 animate-in fade-in sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl space-y-4 overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-2xl sm:p-5"
          >
            <div className="flex items-center justify-between">
              <div className="min-w-0 pr-4">
                <h4 className="truncate text-sm font-semibold text-foreground">
                  {activeVideoModal.title}
                </h4>
                <p className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                  <Youtube className="h-3.5 w-3.5 text-rose-500" />
                  {activeVideoModal.channel_title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveVideoModal(null)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="aspect-video w-full overflow-hidden rounded-xl border border-border/50 bg-black">
              <iframe
                src={`https://www.youtube.com/embed/${activeVideoModal.video_id}?autoplay=1`}
                title={activeVideoModal.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <p className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
                {activeVideoModal.why_recommended}
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={watchedVideoIds[activeVideoModal.video_id] ? "secondary" : "default"}
                  disabled={loggingWatched || Boolean(watchedVideoIds[activeVideoModal.video_id])}
                  onClick={() => void handleMarkVideoWatched()}
                  className="h-8 gap-1.5 rounded-lg px-3 text-xs font-semibold"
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
                  className="flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline"
                >
                  <span>YouTube</span>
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
