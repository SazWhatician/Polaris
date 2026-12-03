"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Coffee, Pause, Play, RotateCcw, Sparkles, Timer, Users } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ingestSignal } from "@/lib/api/twin";
import { useCommunityStore } from "@/lib/community-store";

const FOCUS_SECONDS = 25 * 60;
const BREAK_SECONDS = 5 * 60;
const HEARTBEAT_INTERVAL_MS = 120_000;

function formatTimer(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? "";
  const second = parts[1]?.charAt(0) ?? "";
  if (first && second) {
    return `${first}${second}`.toUpperCase();
  }
  return (name.slice(0, 2) || "SC").toUpperCase();
}

export interface CoStudyBarProps {
  circleId?: string;
  circleName?: string;
  compact?: boolean;
}

export function CoStudyBar({ circleId, circleName, compact = false }: CoStudyBarProps) {
  const { authUser, presence, stats, heartbeat } = useCommunityStore();
  const [mode, setMode] = useState<"focus" | "break">("focus");
  const [secondsLeft, setSecondsLeft] = useState<number>(FOCUS_SECONDS);
  const [running, setRunning] = useState(false);
  const [topicLabel, setTopicLabel] = useState("Deep Work");

  const isDemo = Boolean(authUser?.is_demo ?? authUser?.isDemo);
  const effectiveCircleId = circleId || "all";
  const completedRef = useRef(false);

  const emitHeartbeat = useCallback(
    (activeMode: "focus" | "break", activeRunning: boolean) => {
      if (!authUser) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const activity = activeRunning
        ? activeMode === "focus"
          ? "pomodoro_focus"
          : "pomodoro_break"
        : "browsing";
      void heartbeat({
        circle_id: effectiveCircleId,
        activity,
        topic_label: topicLabel.trim() || circleName || "Silent Co-Study",
      });
    },
    [authUser, circleName, effectiveCircleId, heartbeat, topicLabel],
  );

  // Send initial visible heartbeat & keep 120s interval only while visible
  useEffect(() => {
    if (!authUser) return;
    emitHeartbeat(mode, running);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        emitHeartbeat(mode, running);
      }
    }, HEARTBEAT_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        emitHeartbeat(mode, running);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authUser, emitHeartbeat, mode, running]);

  // Countdown tick
  useEffect(() => {
    if (!running) return;
    completedRef.current = false;
    const tickId = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(tickId);
  }, [running]);

  // Handle sprint completion side effects safely outside state updater
  useEffect(() => {
    if (secondsLeft !== 0 || !running || completedRef.current) return;
    completedRef.current = true;
    setRunning(false);

    if (mode === "focus") {
      setMode("break");
      setSecondsLeft(BREAK_SECONDS);
      toast.success("25-minute focus sprint complete! Switched to 5-minute break.");
      if (authUser && !isDemo) {
        void ingestSignal({
          source: "extension",
          topic_id: "focus_sprint_completed",
        }).catch(() => undefined);
      }
    } else {
      setMode("focus");
      setSecondsLeft(FOCUS_SECONDS);
      toast.success("Break complete! Ready for your next 25-minute sprint.");
    }
  }, [authUser, isDemo, mode, running, secondsLeft]);

  const toggleTimer = () => {
    const nextRunning = !running;
    setRunning(nextRunning);
    emitHeartbeat(mode, nextRunning);
  };

  const switchMode = (nextMode: "focus" | "break") => {
    setRunning(false);
    setMode(nextMode);
    setSecondsLeft(nextMode === "focus" ? FOCUS_SECONDS : BREAK_SECONDS);
    emitHeartbeat(nextMode, false);
  };

  const resetTimer = () => {
    setRunning(false);
    setSecondsLeft(mode === "focus" ? FOCUS_SECONDS : BREAK_SECONDS);
    emitHeartbeat(mode, false);
  };

  const peers = presence?.active_peers ?? [];
  const visiblePeers = peers.slice(0, 5);
  const circleCount =
    circleId && presence?.by_circle?.[circleId] !== undefined
      ? presence.by_circle[circleId]
      : undefined;
  const activeCount = circleCount ?? presence?.total_active ?? stats?.active_now ?? 0;

  return (
    <div
      className={`rounded-2xl border border-zinc-200 bg-zinc-50/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-900/50 ${
        compact ? "p-3" : "px-4 py-3"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Live Room Presence */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
            </span>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  Silent Co-Study Room
                </span>
                <Badge
                  variant="secondary"
                  className="h-5 border-emerald-500/20 bg-emerald-500/10 px-1.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  <Users className="mr-1 h-3 w-3" />
                  {activeCount} active
                </Badge>
              </div>
              <p className="max-w-[260px] truncate text-[11px] text-zinc-500">
                {circleName ? `Room: ${circleName}` : "All Polaris Circles"}
              </p>
            </div>
          </div>

          {visiblePeers.length > 0 && (
            <div className="hidden items-center -space-x-1.5 border-l border-zinc-200 pl-2 dark:border-zinc-800 sm:flex">
              {visiblePeers.map((peer) => (
                <div
                  key={`${peer.username}-${peer.circle_id}`}
                  title={`${peer.display_name} (@${peer.username}) — ${peer.topic_label || peer.activity}`}
                  className="shadow-xs flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-zinc-200 text-[10px] font-bold text-zinc-800 dark:border-zinc-900 dark:bg-zinc-800 dark:text-zinc-200"
                >
                  {getInitials(peer.display_name || peer.username)}
                </div>
              ))}
              {activeCount > visiblePeers.length && (
                <span className="pl-2.5 text-[11px] font-medium text-zinc-500">
                  +{activeCount - visiblePeers.length}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right: Pomodoro Controls */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!compact && (
            <Input
              value={topicLabel}
              onChange={(e) => setTopicLabel(e.target.value)}
              placeholder="Study focus..."
              maxLength={40}
              aria-label="Co-study topic label"
              className="h-8 w-36 rounded-full border-zinc-200 bg-white px-3 text-xs dark:border-zinc-800 dark:bg-zinc-950"
            />
          )}

          <div className="flex items-center rounded-full bg-zinc-200/70 p-0.5 text-[11px] dark:bg-zinc-800/80">
            <button
              type="button"
              onClick={() => switchMode("focus")}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition-all ${
                mode === "focus"
                  ? "shadow-xs bg-white text-zinc-900 dark:bg-zinc-950 dark:text-white"
                  : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              <Timer className="h-3 w-3" />
              25m
            </button>
            <button
              type="button"
              onClick={() => switchMode("break")}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition-all ${
                mode === "break"
                  ? "shadow-xs bg-white text-zinc-900 dark:bg-zinc-950 dark:text-white"
                  : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              <Coffee className="h-3 w-3" />
              5m
            </button>
          </div>

          <span className="min-w-[48px] text-center font-mono text-sm font-bold tabular-nums text-zinc-900 dark:text-white">
            {formatTimer(secondsLeft)}
          </span>

          <Button
            type="button"
            size="sm"
            onClick={toggleTimer}
            data-agent-target="community-costudy-toggle"
            className="h-8 rounded-full bg-zinc-900 px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
          >
            {running ? (
              <>
                <Pause className="mr-1 h-3.5 w-3.5" />
                Pause
              </>
            ) : (
              <>
                <Play className="mr-1 h-3.5 w-3.5" />
                {mode === "focus" ? "Focus" : "Break"}
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={resetTimer}
            title="Reset timer"
            className="h-8 w-8 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>

          {running && mode === "focus" && !isDemo && (
            <span
              title="Completing a 25m sprint signals your Academic Twin"
              className="hidden items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 md:inline-flex"
            >
              <Sparkles className="h-3 w-3" />
              Twin Sync
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
