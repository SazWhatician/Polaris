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
  CornerDownLeft,
} from "lucide-react";
import { toast } from "sonner";

import { pageController, type DOMActionStep } from "@/lib/page-agent/page-controller";
import { getStoredToken } from "@/lib/auth-session";
import { virtualCursor } from "@/lib/page-agent/virtual-cursor";
import { type InteractiveElementNode } from "@/lib/page-agent/dom-tree";
import {
  PHI,
  INV_PHI,
  buildSuperellipseClipPath,
  quinticEase,
  sampleMaurerRose,
  samplePhyllotaxis,
  stepSpringRK4,
  type SpringState,
} from "@/lib/page-agent/math-engine";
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
    title: "Workspace → Syllabus",
    prompt: "open workspace menu and go to syllabus",
    index: "01",
  },
  {
    title: "Open RAG Chat",
    prompt: "open navigation menu and click on grounded rag chat",
    index: "02",
  },
  {
    title: "Queue Quantum Revision Task",
    prompt: "open tasks and add a high priority revision task for Quantum Mechanics",
    index: "03",
  },
  {
    title: "Find Linear Algebra Videos",
    prompt: "search videos for Linear Algebra on resources",
    index: "04",
  },
];

const SPEED_OPTIONS = [1, 2, 4] as const;

type CoreMode = "idle" | "thinking" | "executing";

/**
 * Live Canvas2D Mathematical AI Core:
 * Morphs a Maurer Rose (r = R sin(n*theta)) + Vogel Phyllotaxis nucleus
 * across symmetry manifolds using RK4 spring transitions.
 */
function HarmonicAICore({ mode }: { mode: CoreMode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef<CoreMode>(mode);
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = 36;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;

    let nSpring: SpringState = { value: 6, velocity: 0 };
    let dSpring: SpringState = { value: 71, velocity: 0 };
    let phase = 0;
    let lastTime = performance.now();
    let rafId = 0;

    const render = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.032);
      lastTime = now;

      const currentMode = modeRef.current;
      const targetN = currentMode === "thinking" ? 7 : currentMode === "executing" ? 8 : 6;
      const targetD = currentMode === "thinking" ? 119 : currentMode === "executing" ? 47 : 71;
      const angularSpeed =
        currentMode === "thinking" ? 1.85 : currentMode === "executing" ? 1.25 : 0.36;

      nSpring = stepSpringRK4(nSpring, targetN, 7, 0.85, dt);
      dSpring = stepSpringRK4(dSpring, targetD, 5.5, 0.88, dt);
      phase += dt * angularSpeed;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size * 0.5;
      const cy = size * 0.5;
      const outerR = size * 0.44;

      // Ambient radial intelligence aura
      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, outerR);
      if (currentMode === "thinking") {
        grad.addColorStop(0, "rgba(196, 181, 253, 0.42)");
        grad.addColorStop(0.6, "rgba(59, 130, 246, 0.16)");
        grad.addColorStop(1, "rgba(5, 8, 20, 0)");
      } else if (currentMode === "executing") {
        grad.addColorStop(0, "rgba(233, 200, 123, 0.42)");
        grad.addColorStop(0.55, "rgba(125, 211, 252, 0.18)");
        grad.addColorStop(1, "rgba(5, 8, 20, 0)");
      } else {
        grad.addColorStop(0, "rgba(125, 211, 252, 0.3)");
        grad.addColorStop(0.65, "rgba(59, 130, 246, 0.1)");
        grad.addColorStop(1, "rgba(5, 8, 20, 0)");
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fill();

      // Maurer Rose symmetry lattice
      const rosePts = sampleMaurerRose(
        cx,
        cy,
        outerR * 0.92,
        nSpring.value,
        dSpring.value,
        phase * 0.35,
        96,
      );
      ctx.beginPath();
      for (let i = 0; i < rosePts.length; i++) {
        const pt = rosePts[i];
        if (!pt) continue;
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle =
        currentMode === "thinking"
          ? "rgba(196, 181, 253, 0.72)"
          : currentMode === "executing"
            ? "rgba(233, 200, 123, 0.78)"
            : "rgba(125, 211, 252, 0.62)";
      ctx.lineWidth = 0.75;
      ctx.stroke();

      // Golden-Ratio Inner Ring (radius = R * PHI^-1)
      ctx.beginPath();
      ctx.arc(cx, cy, outerR * INV_PHI, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(233, 200, 123, 0.38)";
      ctx.lineWidth = 0.6;
      ctx.stroke();

      // Vogel Phyllotaxis Nucleus (13 Fibonacci seeds)
      const seeds = samplePhyllotaxis(cx, cy, 13, outerR * 0.45, -phase * INV_PHI);
      for (const seed of seeds) {
        ctx.fillStyle =
          seed.normalizedRadius < 0.55 ? "rgba(238, 244, 255, 0.92)" : "rgba(125, 211, 252, 0.72)";
        ctx.beginPath();
        ctx.arc(seed.x, seed.y, 1.05 - seed.normalizedRadius * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: 36, height: 36 }}
      className="shrink-0 rounded-xl border border-sky-300/20 bg-[#050814]/80 shadow-[inset_0_0_12px_rgba(59,130,246,0.2)]"
    />
  );
}

/**
 * Interactive Phase-Space Background Constellation:
 * Evaluates a Vogel Phyllotaxis harmonic lattice perturbed by an inverse-square
 * pointer dipole field across the HUD chassis.
 */
function PhaseSpaceField({
  mode,
  pointerRef,
}: {
  mode: CoreMode;
  pointerRef: React.MutableRefObject<{ x: number; y: number; active: boolean }>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef<CoreMode>(mode);
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = parent.clientWidth;
      height = parent.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const draw = (now: number) => {
      const t = now * 0.001;
      const m = modeRef.current;
      const speed = m === "thinking" ? 0.55 : m === "executing" ? 0.38 : 0.11;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const cx = width * INV_PHI; // Focal point placed at exact Golden Section horizontally
      const cy = height * (1 - INV_PHI);
      const maxR = Math.hypot(width, height) * 0.58;

      // Concentric Golden-Ratio Geometric Compass Rings (R, R*phi^-1, R*phi^-2)
      ctx.strokeStyle = "rgba(147, 197, 253, 0.065)";
      ctx.lineWidth = 0.75;
      for (let k = 1; k <= 3; k++) {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * Math.pow(INV_PHI, k), 0, Math.PI * 2);
        ctx.stroke();
      }

      // Phyllotaxis constellation perturbed by inverse-square pointer field
      const ptr = pointerRef.current;
      const seeds = samplePhyllotaxis(cx, cy, 55, maxR * 0.85, t * speed);

      for (let i = 0; i < seeds.length; i++) {
        const s = seeds[i];
        if (!s) continue;
        let x = s.x;
        let y = s.y;
        let boost = 0;

        if (ptr.active) {
          const dx = x - ptr.x;
          const dy = y - ptr.y;
          const distSq = dx * dx + dy * dy + 900;
          const force = 5200 / distSq;
          x += dx * force * 0.09;
          y += dy * force * 0.09;
          boost = Math.min(1, force * 0.35);
        }

        const alpha = (0.14 + boost * 0.45) * (1 - s.normalizedRadius * 0.55);
        ctx.fillStyle =
          i % 5 === 0
            ? `rgba(233, 200, 123, ${(alpha * 1.15).toFixed(3)})`
            : `rgba(147, 197, 253, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.1 + boost * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle Spectral Dipole Sheen following Pointer
      if (ptr.active) {
        const sheen = ctx.createRadialGradient(ptr.x, ptr.y, 0, ptr.x, ptr.y, 175);
        sheen.addColorStop(0, "rgba(125, 211, 252, 0.11)");
        sheen.addColorStop(0.45, "rgba(196, 181, 253, 0.045)");
        sheen.addColorStop(1, "rgba(5, 8, 20, 0)");
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, width, height);
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [pointerRef]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />;
}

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

  // Moveable HUD coordinates & inertia tilt
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragTilt, setDragTilt] = useState(0);

  const cardRef = useRef<HTMLDivElement>(null);
  const chassisRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const stopExecutionRef = useRef(false);
  const isPausedRef = useRef(false);
  const lastDragXRef = useRef(0);
  const pointerFieldRef = useRef({ x: 0, y: 0, active: false });
  const dragStartRef = useRef({
    startX: 0,
    startY: 0,
    initialPosX: 0,
    initialPosY: 0,
  });

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  const refreshDomScan = useCallback(() => {
    if (typeof window === "undefined") return;
    const nodes = pageController.scan();
    setDetectedNodes(nodes);
  }, []);

  /**
   * Drives the Lamé Superellipse Manifold reveal/collapse directly via rAF
   * so clip-path morphs smoothly from diamond singularity (p=1) -> circle (p=2) -> frame (p=14).
   */
  const runSuperellipseTransition = useCallback(
    (direction: "open" | "close", onDone?: () => void) => {
      const el = chassisRef.current;
      if (!el) {
        onDone?.();
        return;
      }

      const duration = direction === "open" ? Math.round(330 * PHI) : 260;
      const startTime = performance.now();

      const tick = (now: number) => {
        const raw = Math.min(1, (now - startTime) / duration);
        const progress = direction === "open" ? raw : 1 - raw;
        const s = quinticEase(progress);

        el.style.clipPath = buildSuperellipseClipPath(progress, 56);
        el.style.opacity = `${Math.min(1, s * 1.35).toFixed(3)}`;
        el.style.transform = `translate3d(0, ${((1 - s) * 18).toFixed(2)}px, 0) scale(${(
          0.92 +
          0.08 * s
        ).toFixed(4)})`;

        if (raw < 1) {
          requestAnimationFrame(tick);
        } else {
          if (direction === "open") {
            el.style.clipPath = "none";
            el.style.opacity = "1";
            el.style.transform = "";
          }
          onDone?.();
        }
      };

      requestAnimationFrame(tick);
    },
    [],
  );

  useEffect(() => {
    if (isOpen && !isClosing) {
      runSuperellipseTransition("open");
    }
  }, [isOpen, isClosing, runSuperellipseTransition]);

  const openHud = useCallback(() => {
    setIsClosing(false);
    setIsOpen(true);
    refreshDomScan();
    setTimeout(() => inputRef.current?.focus(), 140);
  }, [refreshDomScan]);

  const closeHud = useCallback(() => {
    if (!isOpen || isClosing) return;
    setIsClosing(true);
    virtualCursor.hide();
    runSuperellipseTransition("close", () => {
      setIsOpen(false);
      setIsClosing(false);
    });
  }, [isOpen, isClosing, runSuperellipseTransition]);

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

  // Dragging with subtle aerodynamic tilt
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

    const cardWidth = cardRef.current?.offsetWidth || 600;
    const cardHeight = cardRef.current?.offsetHeight || 380;

    const newX = Math.max(
      12,
      Math.min(window.innerWidth - cardWidth - 12, dragStartRef.current.initialPosX + deltaX),
    );
    const newY = Math.max(
      12,
      Math.min(window.innerHeight - cardHeight - 12, dragStartRef.current.initialPosY + deltaY),
    );

    setDragTilt(Math.max(-1.6, Math.min(1.6, velocityX * 0.08)));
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

  const handleChassisPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = chassisRef.current?.getBoundingClientRect();
    if (!rect) return;
    pointerFieldRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      active: true,
    };
  };

  const handleChassisPointerLeave = () => {
    pointerFieldRef.current.active = false;
  };

  const resetPosition = () => {
    setPosition(null);
    setDragTilt(0);
  };

  const handleStopExecution = () => {
    stopExecutionRef.current = true;
    isPausedRef.current = false;
    setExecuting(false);
    setIsPaused(false);
    setIsThinking(false);
    virtualCursor.hide();
    setCurrentStepIndex(null);
    setCurrentStepDesc(null);
    setActionStatus("Execution vector terminated.");
    toast.info("Agent execution stopped");
  };

  // Autonomous Multi-Step DOM Execution Engine
  const executeAutonomousSequence = async (
    steps: DOMActionStep[],
    options?: { sourceQuery?: string; allowDashboardFallback?: boolean },
  ) => {
    if (!steps.length) return;

    const getLivePathname = () =>
      typeof window !== "undefined" ? window.location.pathname : pathname;

    const waitForRouteSettle = async (targetRoute: string, maxWaitMs = 2400) => {
      const start = performance.now();
      while (performance.now() - start < maxWaitMs) {
        if (stopExecutionRef.current) return;
        if (getLivePathname() === targetRoute) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      await new Promise((r) => setTimeout(r, Math.max(220, 420 / speedMultiplier)));
      pageController.scan();
    };

    const triggerDashboardRecovery = async (): Promise<boolean> => {
      if (
        options?.allowDashboardFallback === false ||
        !options?.sourceQuery ||
        getLivePathname() === "/dashboard" ||
        stopExecutionRef.current
      ) {
        return false;
      }
      setActionStatus("Target missing on this page — returning to /dashboard to re-plan...");
      virtualCursor.setBadge("FAILSAFE → /dashboard");
      router.push("/dashboard" as Parameters<typeof router.push>[0]);
      await waitForRouteSettle("/dashboard");
      return true;
    };

    let recoveredToDashboard = false;
    let stepFailed = false;

    setExecuting(true);
    setIsPaused(false);
    isPausedRef.current = false;
    stopExecutionRef.current = false;
    setTotalStepsCount(steps.length);
    virtualCursor.show();

    for (let i = 0; i < steps.length; i++) {
      if (stopExecutionRef.current) break;

      while (isPausedRef.current && !stopExecutionRef.current) {
        await new Promise((r) => setTimeout(r, 140));
      }

      const step = steps[i];
      if (!step) continue;

      setCurrentStepIndex(i + 1);
      setCurrentStepDesc(step.description);
      setActionStatus(
        `${String(i + 1).padStart(2, "0")}/${String(steps.length).padStart(2, "0")} · ${step.description}`,
      );

      const stepDelay = Math.max(200, 480 / speedMultiplier);

      if (step.actionType === "navigate" && step.targetRoute) {
        const targetSlug = step.targetRoute.replace(/^\//, "");
        const routeSlugTarget = targetSlug ? `[data-agent-target="nav-item-${targetSlug}"]` : "";
        const visibleRouteLink =
          (routeSlugTarget ? pageController.findVisible(routeSlugTarget) : null) ||
          pageController.findVisible(`a[href="${step.targetRoute}"]`);

        if (getLivePathname() !== step.targetRoute) {
          if (visibleRouteLink) {
            await pageController.clickElementWithCursor(visibleRouteLink, {
              label: step.cursorTargetLabel || `NAV → ${step.targetRoute}`,
              speedMultiplier,
            });
            await waitForRouteSettle(step.targetRoute);
          } else {
            // Keep cursor visibly moving even for routes not pinned in top bar (e.g. /graph)
            const navAnchor =
              pageController.findVisible('[data-agent-target="nav-menu-btn"]') ||
              pageController.findVisible('[data-agent-target="nav-logo"]');
            if (navAnchor) {
              await virtualCursor.moveToElement(navAnchor, {
                label: step.cursorTargetLabel || `NAV → ${step.targetRoute}`,
                highlight: false,
              });
            } else {
              await virtualCursor.moveTo(window.innerWidth * 0.5, 24, {
                label: step.cursorTargetLabel || `NAV → ${step.targetRoute}`,
                durationMs: 320,
              });
            }
            router.push(step.targetRoute as Parameters<typeof router.push>[0]);
            await waitForRouteSettle(step.targetRoute);
          }
        } else {
          virtualCursor.setBadge(`ON ${step.targetRoute}`);
        }
        await new Promise((r) => setTimeout(r, stepDelay));
      } else if (step.actionType === "click") {
        const target = step.domSelector || (step.targetIndex !== undefined ? step.targetIndex : "");
        if (target) {
          const result = await pageController.clickElementWithCursor(target, {
            label: step.cursorTargetLabel,
            speedMultiplier,
          });

          if (!result.success) {
            setActionStatus(result.message);
            if (step.targetRoute && getLivePathname() !== step.targetRoute) {
              router.push(step.targetRoute as Parameters<typeof router.push>[0]);
              await waitForRouteSettle(step.targetRoute);
            } else if (await triggerDashboardRecovery()) {
              recoveredToDashboard = true;
              break;
            } else {
              stepFailed = true;
            }
          } else if (step.targetRoute && getLivePathname() !== step.targetRoute) {
            await waitForRouteSettle(step.targetRoute);
          }
          await new Promise((r) => setTimeout(r, stepDelay));
        }
      } else if (step.actionType === "input") {
        const target = step.domSelector || (step.targetIndex !== undefined ? step.targetIndex : "");
        const textVal = step.inputValue || "";
        if (target && textVal) {
          const result = await pageController.inputTextWithCursor(target, textVal, {
            label: step.cursorTargetLabel,
            speedMultiplier,
          });
          if (!result.success) {
            setActionStatus(result.message);
            if (await triggerDashboardRecovery()) {
              recoveredToDashboard = true;
              break;
            }
            stepFailed = true;
          }
          await new Promise((r) => setTimeout(r, stepDelay));
        }
      } else if (step.actionType === "scroll") {
        const dir = step.description.toLowerCase().includes("up") ? "up" : "down";
        await pageController.scrollPage(dir, 420);
        await new Promise((r) => setTimeout(r, stepDelay));
      } else if (step.actionType === "wait") {
        await new Promise((r) => setTimeout(r, 540));
      }
    }

    setExecuting(false);
    virtualCursor.hide();
    setCurrentStepIndex(null);
    setCurrentStepDesc(null);
    setTotalStepsCount(null);

    if (recoveredToDashboard && options?.sourceQuery && !stopExecutionRef.current) {
      toast.info("Returned to /dashboard to re-plan from full navigation.");
      await handleRunTask(options.sourceQuery, { allowDashboardFallback: false });
      return;
    }

    if (!stopExecutionRef.current) {
      if (stepFailed) {
        toast.warning("Could not locate one or more UI targets on this page.");
      } else {
        setActionStatus("Sequence complete.");
        toast.success("Autonomous action completed");
      }
      await new Promise((r) => setTimeout(r, 320));
    }
  };

  // Pure LLM Agent Planner & Runner
  const handleRunTask = async (
    taskText: string,
    runOptions?: { allowDashboardFallback?: boolean },
  ) => {
    const query = taskText.trim();
    if (!query) return;
    const allowDashboardFallback = runOptions?.allowDashboardFallback ?? true;
    const liveRoute = typeof window !== "undefined" ? window.location.pathname : pathname;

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
    setActionStatus(
      allowDashboardFallback
        ? "Resolving DOM topology & semantic graph..."
        : "Re-planning from /dashboard DOM topology...",
    );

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
            current_page: liveRoute,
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
        setReasoningPhases(parseReasoningPhases(data.thought));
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
        await executeAutonomousSequence(data.steps, {
          sourceQuery: query,
          allowDashboardFallback,
        });
      } else {
        setActionStatus("State synchronized.");
      }
    } catch (err: unknown) {
      setIsThinking(false);
      const errMsg = err instanceof Error ? err.message : String(err);
      setActionStatus(`Local heuristic fallback: ${errMsg}`);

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
      } else {
        const fallbackSteps: DOMActionStep[] = [];
        const livePath = typeof window !== "undefined" ? window.location.pathname : pathname;

        if (qLower.includes("dark") || qLower.includes("light mode") || qLower.includes("theme")) {
          fallbackSteps.push({
            actionType: "click",
            domSelector: "[data-agent-target='account-btn']",
            description: "Open Account Menu",
            cursorTargetLabel: "Account",
          });
          fallbackSteps.push({
            actionType: "click",
            domSelector: "[data-agent-target='theme-toggle-btn']",
            description: "Toggle Light / Dark Appearance",
            cursorTargetLabel: "Theme",
          });
        } else if (qLower.includes("notification") || qLower.includes("bell")) {
          fallbackSteps.push({
            actionType: "click",
            domSelector: "[data-agent-target='notifications-btn']",
            description: "Open Notifications",
            cursorTargetLabel: "Notifications",
          });
        } else if (qLower.includes("scroll")) {
          fallbackSteps.push({
            actionType: "scroll",
            description: qLower.includes("up") ? "Scroll up" : "Scroll down",
          });
        } else if (
          qLower.includes("video") ||
          qLower.includes("youtube") ||
          qLower.includes("resource") ||
          qLower.includes("lecture")
        ) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/resources",
            description: "Open Video Resources",
            cursorTargetLabel: "Resources",
          });
          const topic = query
            .replace(
              /\b(open|go to|navigate to|resources|find|search|videos?|youtube|lectures?|playlists?|for|on|about)\b/gi,
              "",
            )
            .trim();
          if (topic) {
            fallbackSteps.push({
              actionType: "input",
              domSelector: "[data-agent-target='resources-search-input']",
              inputValue: topic,
              description: `Search videos for ${topic}`,
              cursorTargetLabel: topic.slice(0, 18),
            });
            fallbackSteps.push({
              actionType: "click",
              domSelector: "[data-agent-target='resources-search-btn']",
              description: "Run Video Search",
              cursorTargetLabel: "Find Videos",
            });
          }
        } else if (qLower.includes("twin") || qLower.includes("readiness")) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/twin",
            description: "Open Digital Twin",
            cursorTargetLabel: "Digital Twin",
          });
          const concept = query
            .replace(
              /\b(open|go to|navigate to|check|digital twin|twin|readiness|my|for|on|learn)\b/gi,
              "",
            )
            .trim();
          if (concept) {
            fallbackSteps.push({
              actionType: "input",
              domSelector: "[data-agent-target='readiness-input']",
              inputValue: concept,
              description: `Enter concept "${concept}"`,
              cursorTargetLabel: concept.slice(0, 18),
            });
            fallbackSteps.push({
              actionType: "click",
              domSelector: "[data-agent-target='readiness-check-btn']",
              description: "Check Readiness",
              cursorTargetLabel: "Check",
            });
          }
        } else if (qLower.includes("pathfinder") || qLower.includes("career")) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/pathfinder",
            description: "Open Career Pathfinder",
            cursorTargetLabel: "Pathfinder",
          });
          if (qLower.includes("analyze") || qLower.includes("check")) {
            fallbackSteps.push({
              actionType: "click",
              domSelector: "[data-agent-target='analyze-career-btn']",
              description: "Run Career Skill Analysis",
              cursorTargetLabel: "Analyze",
            });
          }
        } else if (
          qLower.includes("plan") ||
          qLower.includes("timetable") ||
          qLower.includes("schedule")
        ) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/plan",
            description: "Open Study Plan",
            cursorTargetLabel: "Study Plan",
          });
          if (
            qLower.includes("generate") ||
            qLower.includes("create") ||
            qLower.includes("build")
          ) {
            fallbackSteps.push({
              actionType: "click",
              domSelector: "[data-agent-target='generate-plan-btn']",
              description: "Generate Revision Schedule",
              cursorTargetLabel: "Generate Plan",
            });
          }
        } else if (qLower.includes("graph") || qLower.includes("concept map")) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/graph",
            description: "Open Knowledge Graph",
            cursorTargetLabel: "Graph",
          });
          if (
            qLower.includes("extract") ||
            qLower.includes("refresh") ||
            qLower.includes("rebuild")
          ) {
            fallbackSteps.push({
              actionType: "click",
              domSelector: "[data-agent-target='graph-reextract-btn']",
              description: "Re-Extract Knowledge Graph",
              cursorTargetLabel: "Re-Extract",
            });
          }
        } else if (
          qLower.includes("ingest") ||
          qLower.includes("upload") ||
          qLower.includes("document") ||
          qLower.includes("pdf")
        ) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/ingest",
            description: "Open Document Ingest Studio",
            cursorTargetLabel: "Ingest",
          });
          if (qLower.includes("upload")) {
            fallbackSteps.push({
              actionType: "click",
              domSelector: "[data-agent-target='upload-trigger']",
              description: "Select Document to Upload",
              cursorTargetLabel: "Upload",
            });
          }
        } else if (
          qLower.includes("community") ||
          qLower.includes("forum") ||
          qLower.includes("scholar")
        ) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/community",
            description: "Open Scholar Community",
            cursorTargetLabel: "Community",
          });
        } else if (
          qLower.includes("profile") ||
          qLower.includes("history") ||
          qLower.includes("account")
        ) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/user",
            description: "Open Profile & History",
            cursorTargetLabel: "Profile",
          });
        } else if (qLower.includes("dashboard") || qLower.includes("overview")) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/dashboard",
            description: "Open Dashboard",
            cursorTargetLabel: "Dashboard",
          });
        } else if (qLower.includes("gap")) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/gaps",
            description: "Open Gap Detector",
            cursorTargetLabel: "Gaps",
          });
          if (
            qLower.includes("run") ||
            qLower.includes("analyze") ||
            qLower.includes("detect") ||
            qLower.includes("check")
          ) {
            fallbackSteps.push({
              actionType: "click",
              domSelector: "[data-agent-target='run-gap-agent-btn']",
              description: "Run Gap Agent",
              cursorTargetLabel: "Run Gaps",
            });
          }
        } else if (qLower.includes("syllabus") || qLower.includes("curriculum")) {
          fallbackSteps.push({
            actionType: "navigate",
            targetRoute: "/syllabus",
            description: "Open Syllabi",
            cursorTargetLabel: "Syllabi",
          });
        } else if (qLower.includes("ask ") || qLower.includes("explain ")) {
          if (livePath !== "/chat") {
            fallbackSteps.push({
              actionType: "navigate",
              targetRoute: "/chat",
              description: "Open Grounded RAG Chat",
              cursorTargetLabel: "RAG Chat",
            });
          }
          const promptBody = query.replace(/^(ask|explain)\s+(about\s+)?/i, "").trim();
          fallbackSteps.push({
            actionType: "input",
            domSelector: "[data-agent-target='chat-input']",
            inputValue: promptBody || query,
            description: "Enter question in RAG Chat",
            cursorTargetLabel: "Type question",
          });
          fallbackSteps.push({
            actionType: "click",
            domSelector: "[data-agent-target='chat-send-btn']",
            description: "Send Question",
            cursorTargetLabel: "Send",
          });
        } else {
          if (qLower.includes("menu") || qLower.includes("workspace")) {
            fallbackSteps.push({
              actionType: "click",
              domSelector: "[data-agent-target='nav-menu-btn']",
              description: "Open Workspace Menu",
              cursorTargetLabel: "Workspace",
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
        }

        if (fallbackSteps.length > 0) {
          await executeAutonomousSequence(fallbackSteps, {
            sourceQuery: query,
            allowDashboardFallback,
          });
        }
      }
    }
  };

  const handleTestElementClick = async (node: InteractiveElementNode) => {
    setActionStatus(`Actuating node #${node.index} <${node.tagName}>`);
    await pageController.clickElementWithCursor(node.element, { speedMultiplier });
    setActionStatus(`Node #${node.index} actuated.`);
  };

  if (!isOpen) return null;

  const coreMode: CoreMode = isThinking ? "thinking" : executing ? "executing" : "idle";
  const speedIndex = SPEED_OPTIONS.indexOf(speedMultiplier);
  const progressPercent =
    executing && totalStepsCount && currentStepIndex
      ? Math.min(100, Math.round((currentStepIndex / totalStepsCount) * 100))
      : 0;

  // Golden-ratio geometric stagger delays: 60ms, 157ms, 217ms
  const phiDelay = (band: number) =>
    `${Math.round(60 + band * 97 * Math.pow(INV_PHI, band - 1))}ms`;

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
      {/* Inner Lamé Superellipse Chassis */}
      <div
        ref={chassisRef}
        onPointerMove={handleChassisPointerMove}
        onPointerLeave={handleChassisPointerLeave}
        style={{
          transform: isDragging ? `rotate(${dragTilt}deg) scale(1.008)` : undefined,
          transition: isDragging ? "transform 75ms linear" : "transform 280ms var(--ai-spring)",
        }}
        className={cn(
          "relative flex w-[600px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[20px]",
          "border border-sky-300/[0.16] bg-[#050814]/[0.90] text-slate-100",
          "shadow-[0_30px_80px_-14px_rgba(2,6,23,0.9),0_0_40px_-12px_rgba(59,130,246,0.28),inset_0_1px_0_0_rgba(238,244,255,0.14)]",
          "backdrop-blur-2xl backdrop-saturate-150",
        )}
      >
        {/* Interactive Phyllotaxis & Dipole Background Field */}
        <PhaseSpaceField mode={coreMode} pointerRef={pointerFieldRef} />

        {/* Prismatic Refraction Top Border */}
        <div className="polaris-prismatic-edge" />

        {/* Harmonic Step Progress Vector */}
        {(executing || isThinking) && (
          <div className="absolute inset-x-0 top-0 z-20 h-[2px] overflow-hidden bg-sky-400/10">
            <div
              style={{
                width: isThinking ? "38.2%" : `${progressPercent}%`,
              }}
              className={cn(
                "h-full bg-gradient-to-r from-blue-500 via-sky-300 to-[#e9c87b] transition-all duration-300 ease-out",
                isThinking && "animate-pulse",
              )}
            />
          </div>
        )}

        {/* Draggable Celestial Header */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          style={{ ["--phi-delay" as string]: "40ms" }}
          className="polaris-phi-band relative z-10 flex cursor-grab select-none items-center justify-between gap-3 border-b border-sky-200/[0.09] bg-sky-950/[0.22] px-4 py-3 active:cursor-grabbing"
        >
          <div className="flex min-w-0 items-center gap-3">
            <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-600 transition-colors hover:text-sky-300" />

            {/* Real-Time Mathematical Maurer Rose + Phyllotaxis Core */}
            <HarmonicAICore mode={coreMode} />

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="bg-gradient-to-r from-slate-50 via-sky-200 to-indigo-200 bg-clip-text text-[13px] font-semibold tracking-tight text-transparent">
                  PolarAssist
                </span>
                <span className="rounded-md border border-[#e9c87b]/25 bg-[#e9c87b]/[0.07] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-widest text-[#e9c87b]">
                  Φ · {detectedNodes.length} NODES
                </span>
                {coreMode !== "idle" && (
                  <span className="font-mono text-[9px] uppercase tracking-widest text-sky-300">
                    {coreMode === "thinking" ? "D₇ SOLVING" : "D₈ ACTUATING"}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate font-mono text-[10px] tracking-tight text-slate-400">
                {pathname}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5" data-no-drag="true">
            {position && (
              <button
                onClick={resetPosition}
                className="rounded-lg border border-transparent p-1.5 text-slate-400 transition-all hover:border-sky-300/20 hover:bg-sky-400/10 hover:text-sky-200"
                title="Recenter HUD"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Magnetic Sliding Speed Selector */}
            <div className="relative grid grid-cols-3 rounded-lg border border-sky-200/[0.12] bg-[#040712]/70 p-0.5 font-mono text-[10px]">
              <div
                style={{
                  transform: `translateX(${speedIndex * 100}%)`,
                  transition: "transform 280ms var(--ai-spring)",
                }}
                className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md border border-sky-300/30 bg-gradient-to-b from-blue-500/25 to-indigo-500/20 shadow-[0_0_12px_rgba(59,130,246,0.25)]"
              />
              {SPEED_OPTIONS.map((rate) => (
                <button
                  key={rate}
                  onClick={() => setSpeedMultiplier(rate)}
                  className={cn(
                    "relative z-10 px-2 py-0.5 text-center transition-colors duration-150",
                    speedMultiplier === rate
                      ? "font-semibold text-sky-200"
                      : "text-slate-500 hover:text-slate-200",
                  )}
                  title={`Execution Velocity ${rate}x`}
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
                  ? "border-sky-300/35 bg-sky-400/15 text-sky-200 shadow-[0_0_12px_rgba(125,211,252,0.2)]"
                  : "border-transparent text-slate-400 hover:border-sky-300/20 hover:bg-sky-400/10 hover:text-sky-200",
              )}
              title="Inspect DOM Manifold"
            >
              <Eye className="h-3.5 w-3.5" />
            </button>

            {/* Close HUD */}
            <button
              onClick={closeHud}
              className="rounded-lg border border-transparent p-1.5 text-slate-400 transition-all hover:border-sky-300/20 hover:bg-sky-400/10 hover:text-sky-200"
              title="Close (Esc)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Active Step Execution Strip */}
        <div
          className="polaris-accordion-grid relative z-10"
          data-open={Boolean(executing && totalStepsCount)}
        >
          <div className="polaris-accordion-inner">
            <div className="flex items-center justify-between gap-3 border-b border-sky-200/[0.09] bg-blue-500/[0.08] px-4 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <MousePointer className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                <span className="font-mono text-[10px] tabular-nums text-[#e9c87b]">
                  {String(currentStepIndex || 1).padStart(2, "0")}/
                  {String(totalStepsCount || 1).padStart(2, "0")}
                </span>
                <span className="truncate text-[11.5px] font-medium text-slate-100">
                  {currentStepDesc || "Executing geodesic vector"}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1" data-no-drag="true">
                <button
                  onClick={() => setIsPaused(!isPaused)}
                  className="rounded-md border border-sky-300/20 bg-slate-900/80 p-1.5 text-sky-200 transition-colors hover:bg-sky-400/15"
                  title={isPaused ? "Resume" : "Pause"}
                >
                  {isPaused ? (
                    <Play className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Pause className="h-3 w-3 text-[#e9c87b]" />
                  )}
                </button>
                <button
                  onClick={handleStopExecution}
                  className="rounded-md border border-rose-400/30 bg-rose-500/15 p-1.5 text-rose-300 transition-colors hover:bg-rose-500/25"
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
          className="polaris-accordion-grid relative z-10"
          data-open={Boolean(isThinking || reasoningPhases || aiPlanSummary)}
        >
          <div className="polaris-accordion-inner">
            <div className="max-h-[215px] space-y-2.5 overflow-y-auto border-b border-sky-200/[0.09] bg-[#040611]/60 p-4">
              {isThinking && (
                <div className="flex items-center gap-2.5 font-mono text-[11px] text-sky-200/90">
                  <span className="inline-block h-1.5 w-1.5 animate-ping rounded-full bg-violet-300" />
                  <span>Synthesizing DOM graph & harmonic plan...</span>
                </div>
              )}

              {aiPlanSummary && !isThinking && (
                <div className="rounded-xl border border-sky-300/15 bg-sky-950/25 p-3">
                  <span className="block font-mono text-[9.5px] uppercase tracking-widest text-[#e9c87b]">
                    Synthesized Trajectory
                  </span>
                  <p className="mt-1 text-xs leading-relaxed text-slate-100">{aiPlanSummary}</p>
                </div>
              )}

              {reasoningPhases && (
                <div className="overflow-hidden rounded-xl border border-sky-200/[0.1] bg-[#03050f]/75 text-[11px]">
                  <button
                    onClick={() => setShowThinkingDetails(!showThinkingDetails)}
                    className="flex w-full items-center justify-between px-3 py-2 font-mono text-[10.5px] text-slate-300 transition-colors hover:bg-sky-400/[0.06] hover:text-sky-200"
                  >
                    <span className="flex items-center gap-1.5">
                      <Terminal className="h-3 w-3 text-sky-300/80" />
                      <span>COGNITIVE TRACE</span>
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
                      <div className="select-text space-y-2 border-t border-sky-200/[0.08] p-3 font-mono text-[10.5px] leading-relaxed text-slate-300/85">
                        {reasoningPhases.perception && (
                          <div>
                            <span className="text-[9.5px] uppercase tracking-wider text-sky-300">
                              01 · Perception
                            </span>
                            <p className="mt-0.5 text-slate-400">{reasoningPhases.perception}</p>
                          </div>
                        )}
                        {reasoningPhases.intent && (
                          <div>
                            <span className="text-[9.5px] uppercase tracking-wider text-violet-300">
                              02 · Intent
                            </span>
                            <p className="mt-0.5 text-slate-400">{reasoningPhases.intent}</p>
                          </div>
                        )}
                        {reasoningPhases.plan && (
                          <div>
                            <span className="text-[9.5px] uppercase tracking-wider text-[#e9c87b]">
                              03 · Execution Plan
                            </span>
                            <p className="mt-0.5 text-slate-400">{reasoningPhases.plan}</p>
                          </div>
                        )}
                        {reasoningPhases.verify && (
                          <div>
                            <span className="text-[9.5px] uppercase tracking-wider text-emerald-300">
                              04 · Verification
                            </span>
                            <p className="mt-0.5 text-slate-400">{reasoningPhases.verify}</p>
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
        <div className="polaris-accordion-grid relative z-10" data-open={showInspector}>
          <div className="polaris-accordion-inner">
            <div className="max-h-[180px] space-y-1.5 overflow-y-auto border-b border-sky-200/[0.09] bg-[#030612]/75 p-3.5 font-mono text-[10px]">
              <div className="flex items-center justify-between border-b border-sky-200/[0.08] pb-1.5 text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Layers className="h-3 w-3 text-sky-300" />
                  <span>INTERACTIVE MANIFOLD ({detectedNodes.length})</span>
                </span>
                <button
                  onClick={refreshDomScan}
                  className="text-[10px] text-sky-300 transition-colors hover:text-[#e9c87b]"
                >
                  RESCAN
                </button>
              </div>
              {detectedNodes.slice(0, 15).map((node) => (
                <div
                  key={node.index}
                  className="flex items-center justify-between gap-2 rounded-lg border border-sky-200/[0.08] bg-sky-950/[0.18] px-2.5 py-1.5 transition-colors hover:border-sky-300/25"
                >
                  <div className="min-w-0 truncate">
                    <span className="mr-1.5 text-[#e9c87b]">
                      #{String(node.index).padStart(2, "0")}
                    </span>
                    <span className="mr-1.5 text-sky-300/70">&lt;{node.tagName}&gt;</span>
                    {node.dataAgentTarget && (
                      <span className="mr-1.5 text-slate-100">[{node.dataAgentTarget}]</span>
                    )}
                    <span className="truncate text-slate-400">{node.text || node.selector}</span>
                  </div>
                  <button
                    onClick={() => handleTestElementClick(node)}
                    disabled={executing}
                    className="shrink-0 rounded border border-sky-300/20 bg-sky-500/10 px-2 py-0.5 text-[9.5px] font-medium text-sky-200 transition-all hover:border-[#e9c87b]/50 hover:text-[#e9c87b] active:scale-95 disabled:opacity-40"
                  >
                    Actuate
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Indexed Command Presets */}
        {!executing && !isThinking && (
          <div
            style={{ ["--phi-delay" as string]: phiDelay(1) }}
            className="polaris-phi-band relative z-10 grid grid-cols-1 gap-1.5 px-4 pt-3 sm:grid-cols-2"
          >
            {SAMPLE_COMMANDS.map((cmd) => (
              <button
                key={cmd.index}
                onClick={() => {
                  setInputTask(cmd.prompt);
                  handleRunTask(cmd.prompt);
                }}
                className="group flex items-center justify-between gap-2 rounded-xl border border-sky-200/[0.08] bg-sky-950/[0.18] px-3 py-2 text-left transition-all duration-150 hover:border-sky-300/30 hover:bg-sky-500/[0.1] active:scale-[0.99]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-[9.5px] text-slate-500 transition-colors group-hover:text-[#e9c87b]">
                    {cmd.index}
                  </span>
                  <span className="truncate text-[11.5px] font-medium text-slate-300 transition-colors group-hover:text-white">
                    {cmd.title}
                  </span>
                </div>
                <CornerDownLeft className="h-3 w-3 shrink-0 text-sky-300 opacity-0 transition-all group-hover:opacity-100" />
              </button>
            ))}
          </div>
        )}

        {/* Primary Command Input */}
        <div
          style={{ ["--phi-delay" as string]: phiDelay(2) }}
          className="polaris-phi-band relative z-10 p-3.5"
        >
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
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-sky-300">
                φ›
              </span>
              <input
                ref={inputRef}
                type="text"
                value={inputTask}
                onChange={(e) => setInputTask(e.target.value)}
                placeholder="Direct PolarAssist across routes, DOM targets, or tasks..."
                disabled={executing || isThinking}
                className="w-full rounded-xl border border-sky-200/[0.14] bg-[#030612]/80 py-2.5 pl-9 pr-16 text-xs text-slate-100 transition-all placeholder:text-slate-500 focus:border-sky-300/50 focus:bg-[#040819] focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50"
              />
              <kbd className="absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded border border-sky-200/[0.12] bg-sky-950/40 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-400 sm:inline-flex">
                ⌘K
              </kbd>
            </div>

            <button
              type="submit"
              disabled={executing || isThinking || !inputTask.trim()}
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-sky-200/30 bg-gradient-to-r from-blue-500 via-sky-400 to-indigo-400 px-4 py-2.5 text-xs font-semibold text-slate-950 shadow-[0_6px_24px_-4px_rgba(59,130,246,0.55)] transition-all hover:brightness-110 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <span>Engage</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>

          {actionStatus && (
            <div className="mt-2.5 flex items-center gap-1.5 truncate px-1 font-mono text-[10.5px] text-slate-400">
              <CheckCircle2 className="h-3 w-3 shrink-0 text-sky-300" />
              <span className="truncate">{actionStatus}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
