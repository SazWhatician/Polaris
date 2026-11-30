"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  X,
  ArrowRight,
  Terminal,
  Play,
  Pause,
  Square,
  ChevronDown,
  Eye,
  MousePointer,
  GripHorizontal,
  RotateCcw,
  CheckCircle2,
  Layers,
  Command,
  CornerDownLeft,
} from "lucide-react";
import { toast } from "sonner";

import { pageController, type DOMActionStep } from "@/lib/page-agent/page-controller";
import { getStoredToken } from "@/lib/auth-session";
import { virtualCursor } from "@/lib/page-agent/virtual-cursor";
import { type InteractiveElementNode } from "@/lib/page-agent/dom-tree";
import {
  addTodo,
  deleteTodo,
  updateTodo,
  clearCompletedTodos,
  getStoredTodos,
  openTodoDrawer,
  type TodoItem,
  type TodoPriority,
  type TodoCategory,
} from "@/lib/todo-store";
import { cn } from "@/lib/utils";

interface TodoActionPlan {
  todosToAdd?: Array<{
    title: string;
    priority?: TodoPriority;
    category?: TodoCategory;
    dueDate?: string;
  }>;
  todosToDelete?: string[];
  todosToComplete?: string[];
  clearCompleted?: boolean;
}

interface ReasoningPhases {
  perception?: string;
  intent?: string;
  plan?: string;
  verify?: string;
  rawThought?: string;
}

const SAMPLE_COMMANDS = [
  {
    title: "Syllabus → Menu → RAG Chat",
    prompt: "navigate to syllabus and open menu and open rag chat",
    index: "01",
  },
  {
    title: "Open Menu & Grounded Chat",
    prompt: "open navigation menu and click on grounded rag chat",
    index: "02",
  },
  {
    title: "Queue Quantum Revision Task",
    prompt: "open tasks and add a high priority revision task for Quantum Mechanics",
    index: "03",
  },
  {
    title: "Purge Quantum Task",
    prompt: "delete the quantum mechanics task",
    index: "04",
  },
];

const SPEED_OPTIONS = [1, 2, 4] as const;

function applyTodoModifications(plan: TodoActionPlan): {
  created: TodoItem[];
  deleted: TodoItem[];
  completed: TodoItem[];
  messages: string[];
} {
  const created: TodoItem[] = [];
  const deleted: TodoItem[] = [];
  const completed: TodoItem[] = [];
  const messages: string[] = [];

  if (plan.clearCompleted) {
    const current = getStoredTodos();
    const completedItems = current.filter((t) => t.completed);
    if (completedItems.length > 0) {
      clearCompletedTodos();
      deleted.push(...completedItems);
      messages.push(`Cleared ${completedItems.length} completed task(s).`);
    }
  }

  if (plan.todosToDelete && plan.todosToDelete.length > 0) {
    for (const target of plan.todosToDelete) {
      if (!target) continue;
      const targetClean = target.trim().toLowerCase();
      const current = getStoredTodos();

      if (targetClean === "all" || targetClean === "everything") {
        current.forEach((t) => {
          deleteTodo(t.id);
          deleted.push(t);
        });
        messages.push(`Removed all ${current.length} tasks from drawer.`);
        continue;
      }

      if (
        targetClean === "last" ||
        targetClean === "recent" ||
        targetClean === "task" ||
        targetClean === "the task" ||
        !targetClean
      ) {
        const lastItem = current[current.length - 1];
        if (lastItem) {
          deleteTodo(lastItem.id);
          deleted.push(lastItem);
          messages.push(`Removed "${lastItem.title}"`);
        }
        continue;
      }

      const matched = current.find(
        (t) =>
          t.id.toLowerCase() === targetClean ||
          t.title.toLowerCase() === targetClean ||
          t.title.toLowerCase().includes(targetClean) ||
          targetClean.includes(t.title.toLowerCase()),
      );

      if (matched && !deleted.some((d) => d.id === matched.id)) {
        deleteTodo(matched.id);
        deleted.push(matched);
        messages.push(`Removed "${matched.title}"`);
      }
    }
  }

  if (plan.todosToComplete && plan.todosToComplete.length > 0) {
    for (const target of plan.todosToComplete) {
      if (!target) continue;
      const targetClean = target.trim().toLowerCase();
      const current = getStoredTodos();

      if (targetClean === "all") {
        current.forEach((t) => {
          if (!t.completed) {
            updateTodo(t.id, { completed: true });
            completed.push({ ...t, completed: true });
          }
        });
        messages.push(`Marked all tasks as completed.`);
        continue;
      }

      if (
        targetClean === "last" ||
        targetClean === "recent" ||
        targetClean === "task" ||
        !targetClean
      ) {
        const lastUncompleted = [...current].reverse().find((t) => !t.completed);
        if (lastUncompleted) {
          updateTodo(lastUncompleted.id, { completed: true });
          completed.push({ ...lastUncompleted, completed: true });
          messages.push(`Marked "${lastUncompleted.title}" as completed.`);
        }
        continue;
      }

      const matched = current.find(
        (t) =>
          t.id.toLowerCase() === targetClean ||
          t.title.toLowerCase() === targetClean ||
          t.title.toLowerCase().includes(targetClean) ||
          targetClean.includes(t.title.toLowerCase()),
      );
      if (matched && !matched.completed) {
        updateTodo(matched.id, { completed: true });
        completed.push({ ...matched, completed: true });
        messages.push(`Marked "${matched.title}" as completed.`);
      }
    }
  }

  if (plan.todosToAdd && plan.todosToAdd.length > 0) {
    for (const item of plan.todosToAdd) {
      if (!item.title?.trim()) continue;
      const priority = (
        ["high", "medium", "low"].includes(item.priority || "") ? item.priority : "medium"
      ) as TodoPriority;
      const category = (
        ["Syllabus", "Revision", "RAG Research", "Exam Prep", "Assignment", "General"].includes(
          item.category || "",
        )
          ? item.category
          : "General"
      ) as TodoCategory;
      const newItem = addTodo(item.title.trim(), priority, category, item.dueDate || "Today");
      created.push(newItem);
      messages.push(`Created "${newItem.title}" (${priority} priority)`);
    }
  }

  if (created.length > 0 || deleted.length > 0 || completed.length > 0 || plan.clearCompleted) {
    openTodoDrawer();
  }

  return { created, deleted, completed, messages };
}

function parseReasoningPhases(thoughtText?: string): ReasoningPhases {
  if (!thoughtText) return {};

  const phases: ReasoningPhases = { rawThought: thoughtText };
  const sentences = thoughtText.split(/(?<=\.)\s+/).filter(Boolean);

  let currentCategory: keyof ReasoningPhases | null = null;

  for (const sentence of sentences) {
    if (/Phase\s*1|PERCEPTION/i.test(sentence)) {
      currentCategory = "perception";
      phases.perception = sentence.replace(/Phase\s*1[^:]*:?\s*|PERCEPTION[^:]*:?\s*/gi, "").trim();
    } else if (/Phase\s*2|INTENT/i.test(sentence)) {
      currentCategory = "intent";
      phases.intent = sentence.replace(/Phase\s*2[^:]*:?\s*|INTENT[^:]*:?\s*/gi, "").trim();
    } else if (/Phase\s*3|PLAN/i.test(sentence)) {
      currentCategory = "plan";
      phases.plan = sentence.replace(/Phase\s*3[^:]*:?\s*|PLAN[^:]*:?\s*/gi, "").trim();
    } else if (/Phase\s*4|VERIF/i.test(sentence)) {
      currentCategory = "verify";
      phases.verify = sentence.replace(/Phase\s*4[^:]*:?\s*|VERIF[^:]*:?\s*/gi, "").trim();
    } else if (currentCategory && phases[currentCategory]) {
      phases[currentCategory] += ` ${sentence.trim()}`;
    }
  }

  return phases;
}

export function AgentCopilot() {
  const router = useRouter();
  const pathname = usePathname();

  // Lifecycle state for graceful aperture exit animation
  const [isOpen, setIsOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const [inputTask, setInputTask] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2 | 4>(1);
  const [currentStepIndex, setCurrentStepIndex] = useState<number | null>(null);
  const [currentStepDesc, setCurrentStepDesc] = useState<string | null>(null);
  const [totalStepsCount, setTotalStepsCount] = useState<number | null>(null);
  const [aiPlanSummary, setAiPlanSummary] = useState<string | null>(null);
  const [reasoningPhases, setReasoningPhases] = useState<ReasoningPhases | null>(null);
  const [showThinkingDetails, setShowThinkingDetails] = useState(true);
  const [showInspector, setShowInspector] = useState(false);
  const [detectedNodes, setDetectedNodes] = useState<InteractiveElementNode[]>([]);
  const [actionStatus, setActionStatus] = useState<string | null>(null);

  // Moveable / Draggable window state with inertia tilt
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragTilt, setDragTilt] = useState(0);
  const lastDragXRef = useRef(0);
  const dragStartRef = useRef<{
    startX: number;
    startY: number;
    initialPosX: number;
    initialPosY: number;
  }>({
    startX: 0,
    startY: 0,
    initialPosX: 0,
    initialPosY: 0,
  });

  const cardRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const stopExecutionRef = useRef(false);

  const refreshDomScan = useCallback(() => {
    if (typeof window === "undefined") return;
    const nodes = pageController.scan();
    setDetectedNodes(nodes);
  }, []);

  const openHud = useCallback(() => {
    setIsClosing(false);
    setIsOpen(true);
    refreshDomScan();
    setTimeout(() => inputRef.current?.focus(), 90);
  }, [refreshDomScan]);

  const closeHud = useCallback(() => {
    if (!isOpen || isClosing) return;
    setIsClosing(true);
    virtualCursor.hide();
    setTimeout(() => {
      setIsOpen(false);
      setIsClosing(false);
    }, 210);
  }, [isOpen, isClosing]);

  useEffect(() => {
    refreshDomScan();
    const interval = setInterval(refreshDomScan, 2500);
    return () => clearInterval(interval);
  }, [pathname, refreshDomScan]);

  useEffect(() => {
    const handleOpen = () => openHud();
    window.addEventListener("polaris:open-copilot", handleOpen);
    return () => window.removeEventListener("polaris:open-copilot", handleOpen);
  }, [openHud]);

  // Global Shortcut: Ctrl+K / Cmd+K & Esc
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        e.stopPropagation();
        if (isOpen && !isClosing) {
          closeHud();
        } else {
          openHud();
        }
      }
      if (e.key === "Escape" && isOpen && !executing) {
        closeHud();
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isOpen, isClosing, executing, openHud, closeHud]);

  // Pointer dragging handlers with subtle physical inertia tilt
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (
      target.closest("button") ||
      target.closest("input") ||
      target.closest("textarea") ||
      target.closest("[data-no-drag]")
    ) {
      return;
    }

    const card = cardRef.current;
    if (!card) return;

    const rect = card.getBoundingClientRect();
    const currentX = position ? position.x : rect.left;
    const currentY = position ? position.y : rect.top;

    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialPosX: currentX,
      initialPosY: currentY,
    };
    lastDragXRef.current = e.clientX;

    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;

    const deltaX = e.clientX - dragStartRef.current.startX;
    const deltaY = e.clientY - dragStartRef.current.startY;
    const velocityX = e.clientX - lastDragXRef.current;
    lastDragXRef.current = e.clientX;

    const cardWidth = cardRef.current?.offsetWidth || 580;
    const cardHeight = cardRef.current?.offsetHeight || 380;

    const newX = Math.max(
      12,
      Math.min(window.innerWidth - cardWidth - 12, dragStartRef.current.initialPosX + deltaX),
    );
    const newY = Math.max(
      12,
      Math.min(window.innerHeight - cardHeight - 12, dragStartRef.current.initialPosY + deltaY),
    );

    setDragTilt(Math.max(-1.4, Math.min(1.4, velocityX * 0.08)));
    setPosition({ x: newX, y: newY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      setIsDragging(false);
      setDragTilt(0);
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // Ignored
      }
    }
  };

  const resetPosition = () => {
    setPosition(null);
    setDragTilt(0);
  };

  const handleStopExecution = () => {
    stopExecutionRef.current = true;
    setExecuting(false);
    setIsPaused(false);
    setIsThinking(false);
    virtualCursor.hide();
    setCurrentStepIndex(null);
    setCurrentStepDesc(null);
    setActionStatus("Sequence aborted.");
    toast.info("Agent sequence aborted");
  };

  // Autonomous Multi-Step DOM Execution Engine
  const executeAutonomousSequence = async (steps: DOMActionStep[]) => {
    if (!steps.length) return;

    setExecuting(true);
    setIsPaused(false);
    stopExecutionRef.current = false;
    setTotalStepsCount(steps.length);
    virtualCursor.show();

    for (let i = 0; i < steps.length; i++) {
      if (stopExecutionRef.current) break;

      while (isPaused && !stopExecutionRef.current) {
        await new Promise((r) => setTimeout(r, 150));
      }

      const step = steps[i];
      if (!step) continue;

      setCurrentStepIndex(i + 1);
      setCurrentStepDesc(step.description);
      setActionStatus(`0${i + 1}/0${steps.length} · ${step.description}`);

      const stepDelay = Math.max(180, 540 / speedMultiplier);

      if (step.actionType === "navigate" && step.targetRoute) {
        virtualCursor.setBadge(`ROUTE → ${step.targetRoute}`);

        if (pathname !== step.targetRoute) {
          router.push(step.targetRoute as Parameters<typeof router.push>[0]);
          await new Promise((r) => setTimeout(r, Math.max(480, 920 / speedMultiplier)));
          pageController.scan();
        }
        await new Promise((r) => setTimeout(r, stepDelay));
      } else if (step.actionType === "click") {
        const target = step.domSelector || (step.targetIndex !== undefined ? step.targetIndex : "");
        if (target) {
          await pageController.clickElementWithCursor(target, {
            label: step.cursorTargetLabel,
            speedMultiplier,
          });

          if (step.targetRoute && pathname !== step.targetRoute) {
            router.push(step.targetRoute as Parameters<typeof router.push>[0]);
            await new Promise((r) => setTimeout(r, Math.max(480, 920 / speedMultiplier)));
            pageController.scan();
          }
          await new Promise((r) => setTimeout(r, stepDelay));
        }
      } else if (step.actionType === "input") {
        const target = step.domSelector || (step.targetIndex !== undefined ? step.targetIndex : "");
        const textVal = step.inputValue || "";
        if (target && textVal) {
          await pageController.inputTextWithCursor(target, textVal, {
            label: step.cursorTargetLabel,
            speedMultiplier,
          });
          await new Promise((r) => setTimeout(r, stepDelay));
        }
      } else if (step.actionType === "scroll") {
        await pageController.scrollPage("down", 400);
        await new Promise((r) => setTimeout(r, stepDelay));
      } else if (step.actionType === "wait") {
        await new Promise((r) => setTimeout(r, 550));
      }
    }

    if (!stopExecutionRef.current) {
      setActionStatus("Sequence executed cleanly.");
      toast.success("Autonomous sequence complete");
    }

    setExecuting(false);
    virtualCursor.hide();
    setCurrentStepIndex(null);
    setCurrentStepDesc(null);
    setTotalStepsCount(null);
  };

  // Pure LLM Agent Planner & Runner
  const handleRunTask = async (taskText: string) => {
    const query = taskText.trim();
    if (!query) return;

    const currentStoredTodos = getStoredTodos();
    const liveNodes = pageController.scan();

    setIsThinking(true);
    setExecuting(false);
    setAiPlanSummary(null);
    setReasoningPhases(null);
    setCurrentStepIndex(null);
    setCurrentStepDesc(null);
    setTotalStepsCount(null);
    stopExecutionRef.current = false;
    setActionStatus("Synthesizing DOM graph & intent...");

    try {
      const token = getStoredToken();
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8010"}/api/agent-llm/plan`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            prompt: query,
            current_page: pathname,
            dom_summary: pageController.getDomPromptContext(),
            dom_targets: liveNodes.map((n) => n.dataAgentTarget).filter(Boolean),
            existing_todos: currentStoredTodos.map((t) => ({
              id: t.id,
              title: t.title,
              completed: t.completed,
              priority: t.priority,
              category: t.category,
              dueDate: t.dueDate,
            })),
            temperature: 0.1,
          }),
        },
      );

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      setIsThinking(false);

      if (data.thought) {
        const parsed = parseReasoningPhases(data.thought);
        setReasoningPhases(parsed);
      }

      if (
        data.todos_to_add?.length ||
        data.todos_to_delete?.length ||
        data.todos_to_complete?.length ||
        data.clear_completed_todos
      ) {
        const todoMods = applyTodoModifications({
          todosToAdd: data.todos_to_add,
          todosToDelete: data.todos_to_delete,
          todosToComplete: data.todos_to_complete,
          clearCompleted: data.clear_completed_todos,
        });
        if (todoMods.messages.length > 0) {
          setActionStatus(todoMods.messages.join(" · "));
        }
      }

      setAiPlanSummary(data.text || null);

      if (data.steps && data.steps.length > 0) {
        await executeAutonomousSequence(data.steps);
      } else {
        setActionStatus("State updated.");
      }
    } catch (err: unknown) {
      setIsThinking(false);
      const errMsg = err instanceof Error ? err.message : String(err);
      setActionStatus(`Local fallback: ${errMsg}`);

      const qLower = query.toLowerCase();

      if (
        qLower.includes("task") ||
        qLower.includes("todo") ||
        qLower.includes("delete") ||
        qLower.includes("clear") ||
        qLower.includes("add")
      ) {
        const isDelete =
          qLower.includes("delete") ||
          qLower.includes("remove") ||
          qLower.includes("clear") ||
          qLower.includes("trash");
        const isComplete =
          qLower.includes("complete") || qLower.includes("check off") || qLower.includes("finish");

        if (isDelete) {
          let target = query;
          for (const word of [
            "delete",
            "remove",
            "clear",
            "trash",
            "erase",
            "task",
            "the",
            "todo",
            "item",
            "please",
            "my",
            "a",
          ]) {
            target = target.replace(new RegExp(`\\b${word}\\b`, "gi"), "");
          }
          target = target.trim();
          applyTodoModifications({ todosToDelete: [target || "last"] });
          await executeAutonomousSequence([
            {
              actionType: "click",
              domSelector: "[data-agent-target='tasks-btn']",
              description: "Open Tasks Drawer",
              cursorTargetLabel: "Tasks",
            },
          ]);
        } else if (isComplete) {
          applyTodoModifications({ todosToComplete: ["last"] });
          await executeAutonomousSequence([
            {
              actionType: "click",
              domSelector: "[data-agent-target='tasks-btn']",
              description: "Open Tasks Drawer",
              cursorTargetLabel: "Tasks",
            },
          ]);
        } else {
          let taskTitle = query;
          for (const word of [
            "open",
            "tasks",
            "task",
            "and",
            "add",
            "a",
            "revision",
            "for",
            "to-do",
            "todo",
            "create",
            "new",
            "schedule",
            "my",
            "please",
          ]) {
            taskTitle = taskTitle.replace(new RegExp(`\\b${word}\\b`, "gi"), "");
          }
          const cleanTitle = taskTitle.trim() || "Academic Revision Goal";
          applyTodoModifications({
            todosToAdd: [
              {
                title: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1),
                priority: "high",
                category: "Revision",
                dueDate: "Today",
              },
            ],
          });
          await executeAutonomousSequence([
            {
              actionType: "click",
              domSelector: "[data-agent-target='tasks-btn']",
              description: "Open Tasks Drawer",
              cursorTargetLabel: "Tasks",
            },
          ]);
        }
      } else if (
        qLower.includes("menu") ||
        qLower.includes("chat") ||
        qLower.includes("syllabus") ||
        qLower.includes("gaps")
      ) {
        const fallbackSteps: DOMActionStep[] = [];
        if (qLower.includes("syllabus")) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/syllabus",
            description: "Navigate to Syllabus",
            cursorTargetLabel: "Syllabus",
          });
        }
        if (qLower.includes("menu") || qLower.includes("sidebar")) {
          fallbackSteps.push({
            actionType: "click",
            domSelector: "[data-agent-target='nav-menu-btn']",
            description: "Open Navigation Menu",
            cursorTargetLabel: "Menu",
          });
        }
        if (qLower.includes("chat") || qLower.includes("rag")) {
          fallbackSteps.push({
            actionType: "click",
            domSelector: "[data-agent-target='nav-item-chat']",
            targetRoute: "/chat",
            description: "Open Grounded RAG Chat",
            cursorTargetLabel: "RAG Chat",
          });
        }
        if (fallbackSteps.length > 0) {
          await executeAutonomousSequence(fallbackSteps);
        }
      }
    }
  };

  const handleTestElementClick = async (node: InteractiveElementNode) => {
    setActionStatus(`Actuating #${node.index} <${node.tagName}>`);
    await pageController.clickElementWithCursor(node.element, { speedMultiplier });
    setActionStatus(`Actuation complete.`);
  };

  if (!isOpen) return null;

  const speedIndex = SPEED_OPTIONS.indexOf(speedMultiplier);
  const progressPercent =
    executing && totalStepsCount && currentStepIndex
      ? Math.min(100, Math.round((currentStepIndex / totalStepsCount) * 100))
      : 0;

  return (
    <div
      ref={cardRef}
      data-agent-ui="true"
      style={position ? { left: `${position.x}px`, top: `${position.y}px` } : undefined}
      className={cn(
        "fixed z-50 select-none font-sans",
        !position && "bottom-6 left-1/2 -translate-x-1/2",
        isDragging ? "cursor-grabbing" : "transition-[left,top] duration-300 ease-out",
      )}
    >
      {/* Inner Aperture Chassis (Isolates Reveal & Tilt Transforms from Positioning) */}
      <div
        style={{
          transform: isDragging ? `rotate(${dragTilt}deg) scale(1.008)` : undefined,
          transition: isDragging
            ? "transform 80ms linear"
            : "transform 280ms var(--polaris-spring)",
        }}
        className={cn(
          "relative flex w-[588px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-2xl",
          "bg-[#0b0c0f]/92 border border-white/[0.12] text-zinc-100",
          "shadow-[0_28px_70px_-12px_rgba(0,0,0,0.8),0_0_0_1px_rgba(0,0,0,0.6),inset_0_1px_0_0_rgba(255,255,255,0.09)]",
          "backdrop-blur-2xl backdrop-saturate-150",
          isClosing ? "polaris-hud-aperture-exit" : "polaris-hud-aperture-enter",
        )}
      >
        {/* One-Shot Specular Light Sweep Across Top Edge */}
        <div className="polaris-specular-line" />

        {/* Live Telemetry Progress Hairline */}
        {(executing || isThinking) && (
          <div className="absolute inset-x-0 top-0 z-20 h-[1.5px] overflow-hidden bg-white/[0.04]">
            <div
              style={{
                width: isThinking ? "38%" : `${progressPercent}%`,
              }}
              className={cn(
                "h-full bg-gradient-to-r from-amber-500/40 via-amber-400 to-amber-200 transition-all duration-300 ease-out",
                isThinking && "animate-pulse",
              )}
            />
          </div>
        )}

        {/* Draggable Instrument Header */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          style={{ ["--stagger" as string]: 0 }}
          className="polaris-stagger-item relative flex cursor-grab select-none items-center justify-between gap-3 border-b border-white/[0.08] bg-white/[0.02] px-4 py-3 active:cursor-grabbing"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition-colors hover:text-zinc-400" />

            {/* Precision Optical Aperture Emblem */}
            <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.12] bg-zinc-900/90 shadow-inner">
              <Command className="h-3.5 w-3.5 text-zinc-200" />
              <span
                className={cn(
                  "absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full ring-2 ring-[#0b0c0f] transition-colors duration-300",
                  executing || isThinking ? "bg-amber-400 shadow-[0_0_8px_#f59e0b]" : "bg-zinc-600",
                )}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-medium tracking-tight text-zinc-100">
                  PolarAssist
                </span>
                <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-widest text-zinc-400">
                  DOM · {detectedNodes.length}
                </span>
              </div>
              <p className="mt-0.5 truncate font-mono text-[10px] tracking-tight text-zinc-500">
                {pathname}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5" data-no-drag="true">
            {position && (
              <button
                onClick={resetPosition}
                className="rounded-lg border border-transparent p-1.5 text-zinc-500 transition-all hover:border-white/[0.08] hover:bg-white/[0.05] hover:text-zinc-200"
                title="Recenter HUD"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Magnetic Sliding Speed Selector */}
            <div className="relative grid grid-cols-3 rounded-lg border border-white/[0.08] bg-black/40 p-0.5 font-mono text-[10px]">
              <div
                style={{
                  transform: `translateX(${speedIndex * 100}%)`,
                  transition: "transform 260ms var(--polaris-spring)",
                }}
                className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md border border-white/[0.12] bg-zinc-800/90 shadow-sm"
              />
              {SPEED_OPTIONS.map((rate) => (
                <button
                  key={rate}
                  onClick={() => setSpeedMultiplier(rate)}
                  className={cn(
                    "relative z-10 px-2 py-0.5 text-center transition-colors duration-150",
                    speedMultiplier === rate
                      ? "font-semibold text-amber-400"
                      : "text-zinc-500 hover:text-zinc-300",
                  )}
                  title={`Execution Speed ${rate}x`}
                >
                  {rate}x
                </button>
              ))}
            </div>

            {/* DOM Inspector Toggle */}
            <button
              onClick={() => setShowInspector(!showInspector)}
              className={cn(
                "rounded-lg border p-1.5 transition-all duration-150",
                showInspector
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-400"
                  : "border-transparent text-zinc-500 hover:border-white/[0.08] hover:bg-white/[0.05] hover:text-zinc-200",
              )}
              title="Inspect Interactive Nodes"
            >
              <Eye className="h-3.5 w-3.5" />
            </button>

            {/* Close HUD */}
            <button
              onClick={closeHud}
              className="rounded-lg border border-transparent p-1.5 text-zinc-500 transition-all hover:border-white/[0.08] hover:bg-white/[0.05] hover:text-zinc-200"
              title="Close (Esc)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Active Step Execution Strip */}
        <div className="polaris-accordion-grid" data-open={Boolean(executing && totalStepsCount)}>
          <div className="polaris-accordion-inner">
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] bg-amber-500/[0.05] px-4 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <MousePointer className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="font-mono text-[10px] tabular-nums text-amber-400/90">
                  {String(currentStepIndex || 1).padStart(2, "0")}/
                  {String(totalStepsCount || 1).padStart(2, "0")}
                </span>
                <span className="truncate text-[11.5px] font-medium text-zinc-200">
                  {currentStepDesc || "Executing sequence"}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1" data-no-drag="true">
                <button
                  onClick={() => setIsPaused(!isPaused)}
                  className="rounded-md border border-white/[0.1] bg-zinc-900 p-1.5 text-zinc-200 transition-colors hover:bg-zinc-800"
                  title={isPaused ? "Resume" : "Pause"}
                >
                  {isPaused ? (
                    <Play className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Pause className="h-3 w-3 text-amber-400" />
                  )}
                </button>
                <button
                  onClick={handleStopExecution}
                  className="rounded-md border border-rose-500/25 bg-rose-500/10 p-1.5 text-rose-400 transition-colors hover:bg-rose-500/20"
                  title="Abort Sequence"
                >
                  <Square className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Reasoning & Plan Telemetry Drawer */}
        <div
          className="polaris-accordion-grid"
          data-open={Boolean(isThinking || reasoningPhases || aiPlanSummary)}
        >
          <div className="polaris-accordion-inner">
            <div className="max-h-[210px] space-y-2.5 overflow-y-auto border-b border-white/[0.08] bg-black/25 p-4">
              {isThinking && (
                <div className="flex items-center gap-2.5 font-mono text-[11px] text-zinc-400">
                  <span className="inline-block h-1.5 w-1.5 animate-ping rounded-full bg-amber-400" />
                  <span>Mapping DOM topology & action graph...</span>
                </div>
              )}

              {aiPlanSummary && !isThinking && (
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                  <span className="block font-mono text-[9.5px] uppercase tracking-widest text-amber-400/85">
                    Action Directive
                  </span>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-200">{aiPlanSummary}</p>
                </div>
              )}

              {reasoningPhases && (
                <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-black/35 text-[11px]">
                  <button
                    onClick={() => setShowThinkingDetails(!showThinkingDetails)}
                    className="flex w-full items-center justify-between px-3 py-2 font-mono text-[10.5px] text-zinc-400 transition-colors hover:bg-white/[0.03] hover:text-zinc-200"
                  >
                    <span className="flex items-center gap-1.5">
                      <Terminal className="h-3 w-3 text-zinc-500" />
                      <span>TELEMETRY TRACE</span>
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform duration-200",
                        showThinkingDetails && "rotate-180",
                      )}
                    />
                  </button>

                  <div className="polaris-accordion-grid" data-open={showThinkingDetails}>
                    <div className="polaris-accordion-inner">
                      <div className="select-text space-y-2 border-t border-white/[0.06] p-3 font-mono text-[10.5px] leading-relaxed text-zinc-400">
                        {reasoningPhases.perception && (
                          <div>
                            <span className="text-[9.5px] uppercase tracking-wider text-zinc-300">
                              01 · Perception
                            </span>
                            <p className="mt-0.5 text-zinc-400">{reasoningPhases.perception}</p>
                          </div>
                        )}
                        {reasoningPhases.intent && (
                          <div>
                            <span className="text-[9.5px] uppercase tracking-wider text-zinc-300">
                              02 · Intent
                            </span>
                            <p className="mt-0.5 text-zinc-400">{reasoningPhases.intent}</p>
                          </div>
                        )}
                        {reasoningPhases.plan && (
                          <div>
                            <span className="text-[9.5px] uppercase tracking-wider text-zinc-300">
                              03 · Execution Plan
                            </span>
                            <p className="mt-0.5 text-zinc-400">{reasoningPhases.plan}</p>
                          </div>
                        )}
                        {reasoningPhases.verify && (
                          <div>
                            <span className="text-[9.5px] uppercase tracking-wider text-zinc-300">
                              04 · Verification
                            </span>
                            <p className="mt-0.5 text-zinc-400">{reasoningPhases.verify}</p>
                          </div>
                        )}
                        {!reasoningPhases.perception &&
                          !reasoningPhases.intent &&
                          reasoningPhases.rawThought && <p>{reasoningPhases.rawThought}</p>}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* DOM Node Inspector Drawer */}
        <div className="polaris-accordion-grid" data-open={showInspector}>
          <div className="polaris-accordion-inner">
            <div className="max-h-[180px] space-y-1.5 overflow-y-auto border-b border-white/[0.08] bg-black/30 p-3.5 font-mono text-[10px]">
              <div className="flex items-center justify-between border-b border-white/[0.06] pb-1.5 text-zinc-400">
                <span className="flex items-center gap-1.5">
                  <Layers className="h-3 w-3 text-amber-400/80" />
                  <span>ACTIVE NODES ({detectedNodes.length})</span>
                </span>
                <button
                  onClick={refreshDomScan}
                  className="text-[10px] text-zinc-300 transition-colors hover:text-amber-400"
                >
                  RESCAN
                </button>
              </div>
              {detectedNodes.slice(0, 15).map((node) => (
                <div
                  key={node.index}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 transition-colors hover:border-white/[0.12]"
                >
                  <div className="min-w-0 truncate">
                    <span className="mr-1.5 text-amber-400/90">
                      #{String(node.index).padStart(2, "0")}
                    </span>
                    <span className="mr-1.5 text-zinc-500">&lt;{node.tagName}&gt;</span>
                    {node.dataAgentTarget && (
                      <span className="mr-1.5 text-zinc-200">[{node.dataAgentTarget}]</span>
                    )}
                    <span className="truncate text-zinc-400">{node.text || node.selector}</span>
                  </div>
                  <button
                    onClick={() => handleTestElementClick(node)}
                    disabled={executing}
                    className="shrink-0 rounded border border-white/[0.1] bg-zinc-900 px-2 py-0.5 text-[9.5px] font-medium text-zinc-200 transition-all hover:border-amber-400/40 hover:text-amber-300 active:scale-95 disabled:opacity-40"
                  >
                    Trigger
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Indexed Command Presets */}
        {!executing && !isThinking && (
          <div
            style={{ ["--stagger" as string]: 1 }}
            className="polaris-stagger-item grid grid-cols-1 gap-1.5 px-4 pt-3 sm:grid-cols-2"
          >
            {SAMPLE_COMMANDS.map((cmd) => (
              <button
                key={cmd.index}
                onClick={() => {
                  setInputTask(cmd.prompt);
                  handleRunTask(cmd.prompt);
                }}
                className="group flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-left transition-all duration-150 hover:border-white/[0.16] hover:bg-white/[0.045] active:scale-[0.99]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-[9.5px] text-zinc-500 transition-colors group-hover:text-amber-400">
                    {cmd.index}
                  </span>
                  <span className="truncate text-[11.5px] font-medium text-zinc-300 transition-colors group-hover:text-zinc-100">
                    {cmd.title}
                  </span>
                </div>
                <CornerDownLeft className="h-3 w-3 shrink-0 text-zinc-600 opacity-0 transition-all group-hover:translate-x-0 group-hover:text-amber-400 group-hover:opacity-100" />
              </button>
            ))}
          </div>
        )}

        {/* Primary Command Input */}
        <div style={{ ["--stagger" as string]: 2 }} className="polaris-stagger-item p-3.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (inputTask.trim() && !executing && !isThinking) {
                handleRunTask(inputTask);
              }
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-amber-400/90">
                ›
              </span>
              <input
                ref={inputRef}
                type="text"
                value={inputTask}
                onChange={(e) => setInputTask(e.target.value)}
                placeholder="Direct PolarAssist across routes, DOM controls, or tasks..."
                disabled={executing || isThinking}
                className="w-full rounded-xl border border-white/[0.1] bg-black/45 py-2.5 pl-8 pr-16 text-xs text-zinc-100 transition-all placeholder:text-zinc-500 focus:border-amber-400/45 focus:bg-black/65 focus:outline-none focus:ring-2 focus:ring-amber-400/10 disabled:opacity-50"
              />
              <kbd className="absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-500 sm:inline-flex">
                ⌘K
              </kbd>
            </div>

            <button
              type="submit"
              disabled={executing || isThinking || !inputTask.trim()}
              className="flex shrink-0 items-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2.5 text-xs font-semibold text-zinc-950 shadow-[0_1px_12px_rgba(255,255,255,0.12)] transition-all hover:bg-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <span>Execute</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>

          {actionStatus && (
            <div className="mt-2.5 flex items-center gap-1.5 truncate px-1 font-mono text-[10.5px] text-zinc-400">
              <CheckCircle2 className="h-3 w-3 shrink-0 text-amber-400" />
              <span className="truncate">{actionStatus}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
