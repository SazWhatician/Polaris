"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Bot,
  X,
  Sparkles,
  ArrowRight,
  Terminal,
  Play,
  Pause,
  Square,
  ChevronDown,
  ChevronUp,
  Eye,
  Zap,
  MousePointer,
  GripHorizontal,
  RotateCcw,
  CheckCircle2,
  Activity,
  Layers,
  Search,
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
    title: "Navigate Syllabus -> Open Menu -> Open Chat",
    prompt: "navigate to syllabus and open menu and open rag chat",
    badge: "Compound",
  },
  {
    title: "Open Menu & Open Grounded RAG Chat",
    prompt: "open navigation menu and click on grounded rag chat",
    badge: "DOM Cursor",
  },
  {
    title: "Add Quantum Mechanics Revision Task",
    prompt: "open tasks and add a high priority revision task for Quantum Mechanics",
    badge: "Tasks",
  },
  {
    title: "Delete Quantum Mechanics Task",
    prompt: "delete the quantum mechanics task",
    badge: "Delete",
  },
];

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
  const [isOpen, setIsOpen] = useState(false);
  const [inputTask, setInputTask] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [currentStepIndex, setCurrentStepIndex] = useState<number | null>(null);
  const [currentStepDesc, setCurrentStepDesc] = useState<string | null>(null);
  const [totalStepsCount, setTotalStepsCount] = useState<number | null>(null);
  const [aiPlanSummary, setAiPlanSummary] = useState<string | null>(null);
  const [reasoningPhases, setReasoningPhases] = useState<ReasoningPhases | null>(null);
  const [showThinkingDetails, setShowThinkingDetails] = useState(true);
  const [showInspector, setShowInspector] = useState(false);
  const [detectedNodes, setDetectedNodes] = useState<InteractiveElementNode[]>([]);
  const [actionStatus, setActionStatus] = useState<string | null>(null);

  // Moveable / Draggable window state
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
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

  // Live scan of page DOM elements
  const refreshDomScan = useCallback(() => {
    if (typeof window === "undefined") return;
    const nodes = pageController.scan();
    setDetectedNodes(nodes);
  }, []);

  useEffect(() => {
    refreshDomScan();
    const interval = setInterval(refreshDomScan, 2500);
    return () => clearInterval(interval);
  }, [pathname, refreshDomScan]);

  // Global event listener to open Copilot
  useEffect(() => {
    const handleOpen = () => {
      setIsOpen(true);
      refreshDomScan();
      setTimeout(() => inputRef.current?.focus(), 80);
    };

    window.addEventListener("polaris:open-copilot", handleOpen);
    return () => window.removeEventListener("polaris:open-copilot", handleOpen);
  }, [refreshDomScan]);

  // Global Shortcut: Ctrl+K or Cmd+K to toggle Copilot HUD
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Support both Ctrl+K / Cmd+K and Ctrl+Shift+K
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen((prev) => {
          const next = !prev;
          if (next) {
            refreshDomScan();
            setTimeout(() => inputRef.current?.focus(), 80);
          } else {
            virtualCursor.hide();
          }
          return next;
        });
      }
      if (e.key === "Escape" && isOpen && !executing) {
        setIsOpen(false);
        virtualCursor.hide();
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isOpen, executing, refreshDomScan]);

  // Pointer dragging handlers for moveable card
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

    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;

    const deltaX = e.clientX - dragStartRef.current.startX;
    const deltaY = e.clientY - dragStartRef.current.startY;

    const cardWidth = cardRef.current?.offsetWidth || 560;
    const cardHeight = cardRef.current?.offsetHeight || 380;

    const newX = Math.max(
      12,
      Math.min(window.innerWidth - cardWidth - 12, dragStartRef.current.initialPosX + deltaX),
    );
    const newY = Math.max(
      12,
      Math.min(window.innerHeight - cardHeight - 12, dragStartRef.current.initialPosY + deltaY),
    );

    setPosition({ x: newX, y: newY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      setIsDragging(false);
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // Ignored
      }
    }
  };

  const resetPosition = () => {
    setPosition(null);
  };

  const handleStopExecution = () => {
    stopExecutionRef.current = true;
    setExecuting(false);
    setIsPaused(false);
    setIsThinking(false);
    virtualCursor.hide();
    setCurrentStepIndex(null);
    setCurrentStepDesc(null);
    setActionStatus("Execution stopped.");
    toast.info("Agent execution stopped");
  };

  // Autonomous Multi-Step DOM Execution Engine with Virtual Cursor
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
      setActionStatus(`Step ${i + 1}/${steps.length}: ${step.description}`);

      const stepDelay = Math.max(200, 600 / speedMultiplier);

      // 1. Navigation
      if (step.actionType === "navigate" && step.targetRoute) {
        virtualCursor.setBadge(`Nav: ${step.targetRoute}`);

        if (pathname !== step.targetRoute) {
          router.push(step.targetRoute as Parameters<typeof router.push>[0]);
          await new Promise((r) => setTimeout(r, Math.max(500, 1000 / speedMultiplier)));
          pageController.scan();
        }
        await new Promise((r) => setTimeout(r, stepDelay));
      }

      // 2. Click
      else if (step.actionType === "click") {
        const target = step.domSelector || (step.targetIndex !== undefined ? step.targetIndex : "");
        if (target) {
          await pageController.clickElementWithCursor(target, {
            label: step.cursorTargetLabel,
            speedMultiplier,
          });

          if (step.targetRoute && pathname !== step.targetRoute) {
            router.push(step.targetRoute as Parameters<typeof router.push>[0]);
            await new Promise((r) => setTimeout(r, Math.max(500, 1000 / speedMultiplier)));
            pageController.scan();
          }
          await new Promise((r) => setTimeout(r, stepDelay));
        }
      }

      // 3. Input Text
      else if (step.actionType === "input") {
        const target = step.domSelector || (step.targetIndex !== undefined ? step.targetIndex : "");
        const textVal = step.inputValue || "";
        if (target && textVal) {
          await pageController.inputTextWithCursor(target, textVal, {
            label: step.cursorTargetLabel,
            speedMultiplier,
          });
          await new Promise((r) => setTimeout(r, stepDelay));
        }
      }

      // 4. Scroll
      else if (step.actionType === "scroll") {
        await pageController.scrollPage("down", 400);
        await new Promise((r) => setTimeout(r, stepDelay));
      }

      // 5. Wait
      else if (step.actionType === "wait") {
        await new Promise((r) => setTimeout(r, 600));
      }
    }

    if (!stopExecutionRef.current) {
      setActionStatus("Sequence completed successfully.");
      toast.success("Autonomous action completed");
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
    setActionStatus("Thinking and analyzing page state...");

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

      // Handle Todo updates if specified in plan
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
          setActionStatus(todoMods.messages.join(" • "));
        }
      }

      setAiPlanSummary(data.text || null);

      if (data.steps && data.steps.length > 0) {
        await executeAutonomousSequence(data.steps);
      } else {
        setActionStatus("Action completed.");
      }
    } catch (err: unknown) {
      setIsThinking(false);
      const errMsg = err instanceof Error ? err.message : String(err);
      setActionStatus(`Fallback execution: ${errMsg}`);

      const qLower = query.toLowerCase();

      // Fallback: Tasks deletion, addition, or completion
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
              cursorTargetLabel: "Open Tasks",
            },
          ]);
        } else if (isComplete) {
          applyTodoModifications({ todosToComplete: ["last"] });
          await executeAutonomousSequence([
            {
              actionType: "click",
              domSelector: "[data-agent-target='tasks-btn']",
              description: "Open Tasks Drawer",
              cursorTargetLabel: "Open Tasks",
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
              cursorTargetLabel: "Open Tasks",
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
            cursorTargetLabel: "Open Menu",
          });
        }
        if (qLower.includes("chat") || qLower.includes("rag")) {
          fallbackSteps.push({
            actionType: "click",
            domSelector: "[data-agent-target='nav-item-chat']",
            targetRoute: "/chat",
            description: "Click Grounded RAG Chat link",
            cursorTargetLabel: "Open RAG Chat",
          });
        }
        if (fallbackSteps.length > 0) {
          await executeAutonomousSequence(fallbackSteps);
        }
      }
    }
  };

  const handleTestElementClick = async (node: InteractiveElementNode) => {
    setActionStatus(`Testing click on #${node.index} <${node.tagName}>`);
    await pageController.clickElementWithCursor(node.element, { speedMultiplier });
    setActionStatus(`Click test finished.`);
  };

  if (!isOpen) return null;

  return (
    <>
      {/* Active Autonomous Agent Rainbow Aura Border Glow (Zero Screen Blur) */}
      {(executing || isThinking) && (
        <div className="polaris-rainbow-aura-active pointer-events-none" />
      )}

      {/* Ultra-Premium Curvy Floating & Moveable PolarAssist Card */}
      <div
        ref={cardRef}
        data-agent-ui="true"
        style={position ? { left: `${position.x}px`, top: `${position.y}px` } : undefined}
        className={cn(
          "fixed z-50 select-none font-sans transition-shadow duration-200",
          !position && "bottom-6 left-1/2 -translate-x-1/2",
          isDragging && "cursor-grabbing",
        )}
      >
        {/* Curvilinear Liquid Glow Border Wrapper */}
        <div className="rounded-[34px] bg-gradient-to-b from-sky-400/50 via-indigo-500/25 to-purple-500/40 p-[1.5px] shadow-[0_25px_80px_rgba(0,0,0,0.85),0_0_45px_rgba(56,189,248,0.22)]">
          <div
            className={cn(
              "dark:bg-black/92 flex w-[580px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[33px] bg-slate-950/90 text-foreground backdrop-blur-3xl duration-200 animate-in fade-in zoom-in-95",
            )}
          >
            {/* Ambient Radial Lighting Overlay */}
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_40%_at_50%_0%,rgba(56,189,248,0.12),transparent)]" />

            {/* Draggable Header Bar */}
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="relative flex cursor-grab select-none items-center justify-between gap-2 border-b border-white/[0.08] bg-white/[0.02] px-5 py-3 active:cursor-grabbing"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <GripHorizontal className="h-4 w-4 shrink-0 text-muted-foreground/40" />
                <div className="relative shrink-0 rounded-2xl border border-sky-500/30 bg-sky-500/15 p-2 text-sky-400 shadow-inner">
                  <Bot className="h-4 w-4" />
                  {(executing || isThinking) && (
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-ping rounded-full bg-emerald-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="bg-gradient-to-r from-sky-300 via-indigo-200 to-purple-300 bg-clip-text text-xs font-black uppercase tracking-wider text-transparent">
                      PolarAssist
                    </span>
                    <span className="rounded-full border border-sky-500/25 bg-sky-500/15 px-2 py-0.5 font-mono text-[9px] font-bold text-sky-300">
                      Autonomous
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                    Active Page: <span className="font-semibold text-sky-300">{pathname}</span>
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5" data-no-drag="true">
                {/* Reset to Bottom Center */}
                {position && (
                  <button
                    onClick={resetPosition}
                    className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
                    title="Reset Position to Center"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Speed Selector */}
                <div className="flex items-center rounded-full border border-white/10 bg-white/[0.06] p-0.5 font-mono text-[10px]">
                  <button
                    onClick={() => setSpeedMultiplier(1)}
                    className={cn(
                      "rounded-full px-2 py-0.5 transition-colors",
                      speedMultiplier === 1
                        ? "shadow-xs bg-sky-500 font-bold text-white"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    title="Cinematic Speed (1x)"
                  >
                    1x
                  </button>
                  <button
                    onClick={() => setSpeedMultiplier(2)}
                    className={cn(
                      "rounded-full px-2 py-0.5 transition-colors",
                      speedMultiplier === 2
                        ? "shadow-xs bg-sky-500 font-bold text-white"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    title="Fast Speed (2x)"
                  >
                    2x
                  </button>
                  <button
                    onClick={() => setSpeedMultiplier(4)}
                    className={cn(
                      "rounded-full px-2 py-0.5 transition-colors",
                      speedMultiplier === 4
                        ? "shadow-xs bg-sky-500 font-bold text-white"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    title="Turbo Speed (4x)"
                  >
                    4x
                  </button>
                </div>

                {/* DOM Inspector Toggle */}
                <button
                  onClick={() => setShowInspector(!showInspector)}
                  className={cn(
                    "rounded-full p-2 transition-colors",
                    showInspector
                      ? "border border-sky-500/40 bg-sky-500/20 text-sky-300"
                      : "text-muted-foreground hover:bg-white/10 hover:text-foreground",
                  )}
                  title="Toggle DOM Inspector"
                >
                  <Eye className="h-3.5 w-3.5" />
                </button>

                {/* Close button */}
                <button
                  onClick={() => {
                    setIsOpen(false);
                    virtualCursor.hide();
                  }}
                  className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
                  title="Close Copilot (Esc)"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Active Live Action Banner during Execution */}
            {executing && totalStepsCount && (
              <div className="flex animate-pulse items-center justify-between gap-3 border-b border-sky-500/20 bg-sky-500/15 px-5 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <MousePointer className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span className="truncate text-[11.5px] font-semibold text-sky-100">
                    Step {currentStepIndex || 1} of {totalStepsCount}:{" "}
                    {currentStepDesc || "Actuating DOM"}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5" data-no-drag="true">
                  <button
                    onClick={() => setIsPaused(!isPaused)}
                    className="rounded-full border border-white/20 bg-white/10 p-1.5 text-foreground hover:bg-white/20"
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
                    className="rounded-full border border-rose-500/40 bg-rose-500/20 p-1.5 text-rose-300 hover:bg-rose-500/30"
                    title="Stop Execution"
                  >
                    <Square className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Live Thinking & Reasoning UI */}
            {(isThinking || reasoningPhases || aiPlanSummary) && (
              <div className="max-h-[220px] space-y-2.5 overflow-y-auto border-b border-white/10 bg-white/[0.02] p-4 font-sans">
                {/* Thinking Indicator */}
                {isThinking && (
                  <div className="flex animate-pulse items-center gap-2 font-mono text-xs text-sky-300">
                    <Activity className="h-3.5 w-3.5 animate-spin text-sky-400" />
                    <span>[THINKING] Formulating cognitive DOM actuation plan...</span>
                  </div>
                )}

                {/* Goal Summary */}
                {aiPlanSummary && !isThinking && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-sky-500/25 bg-sky-500/10 p-3 text-xs text-sky-100">
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                    <div>
                      <span className="block font-mono text-[10px] font-bold uppercase tracking-wider text-sky-300">
                        Autonomous Objective
                      </span>
                      <p className="mt-0.5 text-[11.5px] leading-relaxed">{aiPlanSummary}</p>
                    </div>
                  </div>
                )}

                {/* Reasoning Monologue Breakdown */}
                {reasoningPhases && (
                  <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/40 font-mono text-[11px] shadow-inner">
                    <button
                      onClick={() => setShowThinkingDetails(!showThinkingDetails)}
                      className="flex w-full items-center justify-between bg-white/[0.03] px-3.5 py-2 text-[10px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <span className="flex items-center gap-1.5">
                        <Terminal className="h-3 w-3 text-sky-400" />
                        Cognitive Reasoning Process
                      </span>
                      {showThinkingDetails ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>

                    {showThinkingDetails && (
                      <div className="select-text space-y-2 border-t border-white/5 p-3.5 leading-relaxed text-slate-300">
                        {reasoningPhases.perception && (
                          <div className="space-y-0.5">
                            <span className="text-[9.5px] font-bold uppercase tracking-wide text-cyan-400">
                              [PERCEPTION]
                            </span>
                            <p className="text-[10.5px] text-slate-300">
                              {reasoningPhases.perception}
                            </p>
                          </div>
                        )}

                        {reasoningPhases.intent && (
                          <div className="space-y-0.5">
                            <span className="text-[9.5px] font-bold uppercase tracking-wide text-purple-400">
                              [INTENT]
                            </span>
                            <p className="text-[10.5px] text-slate-300">{reasoningPhases.intent}</p>
                          </div>
                        )}

                        {reasoningPhases.plan && (
                          <div className="space-y-0.5">
                            <span className="text-[9.5px] font-bold uppercase tracking-wide text-sky-400">
                              [PLAN]
                            </span>
                            <p className="text-[10.5px] text-slate-300">{reasoningPhases.plan}</p>
                          </div>
                        )}

                        {reasoningPhases.verify && (
                          <div className="space-y-0.5">
                            <span className="text-[9.5px] font-bold uppercase tracking-wide text-emerald-400">
                              [VERIFICATION]
                            </span>
                            <p className="text-[10.5px] text-slate-300">{reasoningPhases.verify}</p>
                          </div>
                        )}

                        {!reasoningPhases.perception &&
                          !reasoningPhases.intent &&
                          reasoningPhases.rawThought && (
                            <p className="text-[10.5px] text-slate-300">
                              {reasoningPhases.rawThought}
                            </p>
                          )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* DOM Inspector Panel (Collapsible) */}
            {showInspector && (
              <div className="max-h-[180px] space-y-1.5 overflow-y-auto border-b border-white/10 bg-black/50 p-3.5 font-mono text-[10px]">
                <div className="flex items-center justify-between border-b border-white/10 pb-1 text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Layers className="h-3 w-3 text-sky-400" />
                    Live DOM Nodes ({detectedNodes.length})
                  </span>
                  <button
                    onClick={refreshDomScan}
                    className="text-[9.5px] text-sky-400 hover:underline"
                  >
                    Rescan
                  </button>
                </div>
                {detectedNodes.slice(0, 15).map((node) => (
                  <div
                    key={node.index}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.03] p-1.5 hover:border-sky-500/40"
                  >
                    <div className="min-w-0 truncate">
                      <span className="mr-1 font-bold text-sky-400">#{node.index}</span>
                      <span className="mr-1 font-semibold text-foreground">
                        &lt;{node.tagName}&gt;
                      </span>
                      {node.dataAgentTarget && (
                        <span className="mr-1 text-purple-300">[{node.dataAgentTarget}]</span>
                      )}
                      <span className="truncate text-muted-foreground">
                        {node.text || node.selector}
                      </span>
                    </div>
                    <button
                      onClick={() => handleTestElementClick(node)}
                      disabled={executing}
                      className="shrink-0 rounded-full bg-sky-500/20 px-2.5 py-1 text-[9px] font-bold text-sky-300 transition-colors hover:bg-sky-500 hover:text-white disabled:opacity-40"
                    >
                      Click
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Preset Command Pills */}
            {!executing && !isThinking && (
              <div className="flex flex-wrap gap-1.5 px-4 pb-1 pt-3">
                {SAMPLE_COMMANDS.map((cmd, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      setInputTask(cmd.prompt);
                      handleRunTask(cmd.prompt);
                    }}
                    className="shadow-2xs group flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-left text-[10.5px] font-medium text-slate-300 transition-all hover:border-sky-500/40 hover:bg-sky-500/15 hover:text-white"
                  >
                    <Zap className="h-3 w-3 shrink-0 text-sky-400 transition-transform group-hover:scale-110" />
                    <span className="max-w-[240px] truncate">{cmd.title}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Interactive Agent Input Bar */}
            <div className="p-3.5">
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
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={inputTask}
                    onChange={(e) => setInputTask(e.target.value)}
                    placeholder="Ask PolarAssist (e.g. 'delete quantum task', 'open menu and open rag chat')..."
                    disabled={executing || isThinking}
                    className="w-full rounded-full border border-white/15 bg-white/[0.06] py-2.5 pl-10 pr-16 font-sans text-xs text-foreground shadow-inner transition-all placeholder:text-muted-foreground/50 focus:border-sky-400/80 focus:outline-none focus:ring-2 focus:ring-sky-400/60 disabled:opacity-50"
                  />
                  <kbd className="absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-full border border-white/10 bg-white/10 px-2 py-0.5 font-mono text-[9px] text-muted-foreground sm:inline-flex">
                    Ctrl+K
                  </kbd>
                </div>

                <button
                  type="submit"
                  disabled={executing || isThinking || !inputTask.trim()}
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-sky-500 via-indigo-500 to-purple-500 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-sky-500/25 transition-all hover:from-sky-400 hover:to-purple-400 hover:shadow-sky-500/40 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>Run</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </form>

              {/* Action status label */}
              {actionStatus && (
                <div className="mt-2 flex items-center gap-1.5 truncate px-2 font-mono text-[10px] text-muted-foreground">
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-sky-400" />
                  <span className="truncate">{actionStatus}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
