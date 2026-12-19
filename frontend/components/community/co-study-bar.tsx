"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Coffee, Pause, Play, RotateCcw, Sparkles, Timer } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ingestSignal } from "@/lib/api/twin";
import { useCommunityStore } from "@/lib/community-store";
import { cn } from "@/lib/utils";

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
  if (first && second) return `${first}${second}`.toUpperCase();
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

  useEffect(() => {
    if (!running) return;
    completedRef.current = false;
    const tickId = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(tickId);
  }, [running]);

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

  const totalDuration = mode === "focus" ? FOCUS_SECONDS : BREAK_SECONDS;
  const progressPct = Math.max(
    0,
    Math.min(100, ((totalDuration - secondsLeft) / totalDuration) * 100),
  );

  const peers = presence?.active_peers ?? [];
  const visiblePeers = peers.slice(0, 5);
  const circleCount =
    circleId && presence?.by_circle?.[circleId] !== undefined
      ? presence.by_circle[circleId]
      : undefined;
  const activeCount = circleCount ?? presence?.total_active ?? stats?.active_now ?? 0;

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-border/75 bg-card/55",
        compact ? "p-3" : "px-4 py-3",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Live Study Room Presence */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2 w-2 shrink-0">
              <span
                className={cn(
                  "absolute inline-flex h-full w-full rounded-full opacity-75",
                  running ? "animate-ping bg-emerald-400" : "bg-emerald-500/50",
                )}
              />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground">Silent Study Room</span>
                <span className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
                  {activeCount} online
                </span>
              </div>
              <p className="max-w-[260px] truncate text-[11px] text-muted-foreground">
                {circleName ? circleName : "All study circles"}
                {running && mode === "focus" && !isDemo ? " · Syncing to Twin" : ""}
              </p>
            </div>
          </div>

          {visiblePeers.length > 0 && (
            <div className="hidden items-center -space-x-1.5 border-l border-border/60 pl-3 sm:flex">
              {visiblePeers.map((peer) => (
                <div
                  key={`${peer.username}-${peer.circle_id}`}
                  title={`${peer.display_name} (@${peer.username}) — ${peer.topic_label || peer.activity}`}
                  className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-muted text-[9px] font-semibold text-foreground"
                >
                  {getInitials(peer.display_name || peer.username)}
                </div>
              ))}
              {activeCount > visiblePeers.length && (
                <span className="pl-2.5 font-mono text-[10px] tabular-nums text-muted-foreground">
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
              placeholder="Current focus..."
              maxLength={40}
              aria-label="Co-study topic label"
              className="h-8 w-36 rounded-lg border-border/75 bg-background/80 px-2.5 text-xs"
            />
          )}

          <div className="flex items-center rounded-lg border border-border/70 bg-muted/40 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => switchMode("focus")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors",
                mode === "focus"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Timer className="h-3 w-3" />
              25m
            </button>
            <button
              type="button"
              onClick={() => switchMode("break")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors",
                mode === "break"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Coffee className="h-3 w-3" />
              5m
            </button>
          </div>

          <span className="min-w-[52px] text-center font-mono text-sm font-semibold tabular-nums text-foreground">
            {formatTimer(secondsLeft)}
          </span>

          <Button
            type="button"
            size="sm"
            onClick={toggleTimer}
            data-agent-target="community-costudy-toggle"
            className="h-8 gap-1.5 rounded-lg px-3 text-xs font-semibold"
          >
            {running ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                {mode === "focus" ? "Focus" : "Break"}
              </>
            )}
          </Button>

          <button
            type="button"
            onClick={resetTimer}
            title="Reset timer"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          {running && mode === "focus" && !isDemo && (
            <Sparkles className="hidden h-3.5 w-3.5 text-emerald-500 md:inline-block" />
          )}
        </div>
      </div>

      {/* Hairline progress rail along bottom edge */}
      <div className="absolute inset-x-0 bottom-0 h-[2px] bg-border/40">
        <div
          className={cn(
            "h-full transition-all duration-700 ease-linear",
            mode === "focus" ? "bg-primary" : "bg-emerald-500",
          )}
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}
