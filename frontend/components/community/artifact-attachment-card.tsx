"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Download, FileText, GitFork, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SharedArtifactRef, useCommunityStore } from "@/lib/community-store";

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
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/90 dark:border-zinc-800 dark:bg-zinc-900/70 ${
        compact ? "p-2.5" : "p-3.5"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-white dark:text-zinc-950">
          {isSyllabus ? <BookOpen className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
            <Badge
              variant="secondary"
              className="h-4 bg-zinc-200/80 px-1.5 py-0 text-[10px] font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
            >
              {isSyllabus ? "Syllabus Tree" : "Study Document"}
            </Badge>
            <span className="text-[11px] text-zinc-500">
              {artifact.fork_count} {artifact.fork_count === 1 ? "fork" : "forks"}
            </span>
          </div>
          <p className="truncate text-xs font-bold text-zinc-900 dark:text-zinc-100">
            {artifact.title}
          </p>
          {artifact.subtitle && (
            <p className="truncate text-[11px] text-zinc-500">{artifact.subtitle}</p>
          )}
        </div>
      </div>

      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={isForking}
        onClick={handleFork}
        className="h-8 shrink-0 rounded-full border-zinc-300 bg-white px-3 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:hover:bg-zinc-800"
      >
        {isForking ? (
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
        ) : isSyllabus ? (
          <GitFork className="mr-1.5 h-3.5 w-3.5" />
        ) : (
          <Download className="mr-1.5 h-3.5 w-3.5" />
        )}
        Fork to My Polaris
      </Button>
    </div>
  );
}
