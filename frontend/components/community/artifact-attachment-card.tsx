"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Download, FileText, GitFork, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SharedArtifactRef, useCommunityStore } from "@/lib/community-store";
import { cn } from "@/lib/utils";

export interface ArtifactAttachmentCardProps {
  artifact: SharedArtifactRef;
  postId: string;
  compact?: boolean;
}

export function ArtifactAttachmentCard({
  artifact,
  postId,
  compact = false,
}: ArtifactAttachmentCardProps) {
  const router = useRouter();
  const { forkArtifact } = useCommunityStore();
  const [isForking, setIsForking] = useState(false);

  if (artifact.kind === "none") return null;

  const isSyllabus = artifact.kind === "syllabus";

  const handleFork = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isForking) return;
    setIsForking(true);
    try {
      const res = await forkArtifact(postId);
      if (!res) return;

      if (res.kind === "syllabus") {
        toast.success("Syllabus forked into your Polaris workspace!", {
          action: {
            label: "Open /syllabus",
            onClick: () => router.push("/syllabus"),
          },
        });
      } else if (res.download_url) {
        window.open(res.download_url, "_blank", "noopener,noreferrer");
        toast.success(`Downloading ${res.filename || artifact.title}...`);
      } else {
        toast.success("Artifact forked to your workspace.");
      }
    } finally {
      setIsForking(false);
    }
  };

  return (
    <div
      className={cn(
        "relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-xl border border-border/75 bg-muted/25 transition-colors hover:border-border hover:bg-muted/40",
        compact ? "py-2.5 pl-4 pr-3" : "py-3 pl-4 pr-3.5",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full",
          isSyllabus ? "bg-primary" : "bg-emerald-500",
        )}
      />

      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
            isSyllabus
              ? "border-primary/25 bg-primary/10 text-primary"
              : "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
          )}
        >
          {isSyllabus ? <BookOpen className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-foreground">
            <span
              className={cn(
                "font-semibold uppercase tracking-wider",
                isSyllabus ? "text-primary" : "text-emerald-600 dark:text-emerald-400",
              )}
            >
              {isSyllabus ? "Syllabus Tree" : "Study Document"}
            </span>
            <span>·</span>
            <span className="tabular-nums">
              {artifact.fork_count} {artifact.fork_count === 1 ? "fork" : "forks"}
            </span>
          </div>
          <p className="truncate text-xs font-semibold text-foreground sm:text-[13px]">
            {artifact.title}
          </p>
          {artifact.subtitle && (
            <p className="truncate text-[11px] text-muted-foreground">{artifact.subtitle}</p>
          )}
        </div>
      </div>

      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={isForking}
        onClick={handleFork}
        className="h-8 shrink-0 gap-1.5 rounded-lg border-border/80 bg-background/80 px-3 text-xs font-semibold text-foreground hover:border-primary/40 hover:bg-primary/5"
      >
        {isForking ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : isSyllabus ? (
          <GitFork className="h-3.5 w-3.5 text-primary" />
        ) : (
          <Download className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
        )}
        <span>Fork to Workspace</span>
      </Button>
    </div>
  );
}
