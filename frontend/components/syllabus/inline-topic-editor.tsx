"use client";

import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { patchSyllabusTree, type Topic } from "@/lib/api/syllabus";

interface InlineTopicEditorProps {
  syllabusId: string | null;
  tree: Topic[];
  topic: Topic;
  onTreeUpdate: (nextTree: Topic[]) => void;
}

function renameTopicRecursive(topics: Topic[], targetId: string, newTitle: string): Topic[] {
  return topics.map((node) => ({
    ...node,
    title: node.id === targetId ? newTitle : node.title,
    children: renameTopicRecursive(node.children || [], targetId, newTitle),
  }));
}

function addChildRecursive(topics: Topic[], parentId: string, newChild: Topic): Topic[] {
  return topics.map((node) => {
    const nextChildren = addChildRecursive(node.children || [], parentId, newChild);
    if (node.id === parentId) {
      return { ...node, children: [...nextChildren, newChild] };
    }
    return { ...node, children: nextChildren };
  });
}

function deleteTopicRecursive(topics: Topic[], targetId: string): Topic[] {
  return topics
    .filter((node) => node.id !== targetId)
    .map((node) => ({
      ...node,
      children: deleteTopicRecursive(node.children || [], targetId),
    }));
}

export function InlineTopicEditor({
  syllabusId,
  tree,
  topic,
  onTreeUpdate,
}: InlineTopicEditorProps) {
  const [mode, setMode] = useState<"idle" | "rename" | "add">("idle");
  const [draftTitle, setDraftTitle] = useState(topic.title);
  const [newChildTitle, setNewChildTitle] = useState("");
  const [saving, setSaving] = useState(false);

  if (!syllabusId) return null;

  const commitTreePatch = async (nextTree: Topic[], successMsg: string) => {
    if (nextTree.length === 0) {
      toast.error("Cannot delete the last remaining module in a syllabus.");
      return;
    }
    const previousTree = tree;
    onTreeUpdate(nextTree);
    setSaving(true);
    try {
      const updated = await patchSyllabusTree(syllabusId, nextTree);
      onTreeUpdate(updated.tree);
      toast.success(successMsg);
    } catch (err) {
      onTreeUpdate(previousTree);
      toast.error("Failed to save syllabus edit", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRenameSubmit = async () => {
    const trimmed = draftTitle.trim();
    if (!trimmed || trimmed === topic.title) {
      setMode("idle");
      setDraftTitle(topic.title);
      return;
    }
    setMode("idle");
    const nextTree = renameTopicRecursive(tree, topic.id, trimmed);
    await commitTreePatch(nextTree, "Topic renamed");
  };

  const handleAddSubmit = async () => {
    const trimmed = newChildTitle.trim();
    if (!trimmed) {
      setMode("idle");
      setNewChildTitle("");
      return;
    }
    const childId = `${topic.id}-sub-${Date.now().toString(36)}`;
    const newChild: Topic = {
      id: childId,
      title: trimmed,
      description: null,
      estimated_hours: null,
      manual_status: "none",
      children: [],
    };
    setNewChildTitle("");
    setMode("idle");
    const nextTree = addChildRecursive(tree, topic.id, newChild);
    await commitTreePatch(nextTree, "Subtopic added");
  };

  const handleDelete = async () => {
    const nextTree = deleteTopicRecursive(tree, topic.id);
    await commitTreePatch(nextTree, "Topic removed");
  };

  if (mode === "rename") {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-1 rounded-lg border border-primary/40 bg-background px-2 py-0.5"
      >
        <input
          type="text"
          value={draftTitle}
          autoFocus
          onChange={(e) => setDraftTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void handleRenameSubmit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setDraftTitle(topic.title);
              setMode("idle");
            }
          }}
          className="w-40 bg-transparent text-xs text-foreground focus:outline-none sm:w-52"
        />
        <button
          type="button"
          onClick={() => void handleRenameSubmit()}
          disabled={saving}
          aria-label="Save rename"
          className="rounded p-0.5 text-emerald-500 hover:bg-emerald-500/10"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDraftTitle(topic.title);
            setMode("idle");
          }}
          aria-label="Cancel rename"
          className="rounded p-0.5 text-muted-foreground hover:bg-muted"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (mode === "add") {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-1 rounded-lg border border-primary/40 bg-background px-2 py-0.5"
      >
        <input
          type="text"
          value={newChildTitle}
          autoFocus
          placeholder="New subtopic title..."
          onChange={(e) => setNewChildTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void handleAddSubmit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setNewChildTitle("");
              setMode("idle");
            }
          }}
          className="w-40 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none sm:w-48"
        />
        <button
          type="button"
          onClick={() => void handleAddSubmit()}
          disabled={saving}
          aria-label="Confirm add subtopic"
          className="rounded p-0.5 text-emerald-500 hover:bg-emerald-500/10"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setNewChildTitle("");
            setMode("idle");
          }}
          aria-label="Cancel add subtopic"
          className="rounded p-0.5 text-muted-foreground hover:bg-muted"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="flex items-center gap-1"
    >
      <button
        type="button"
        disabled={saving}
        onClick={() => {
          setDraftTitle(topic.title);
          setMode("rename");
        }}
        title="Rename topic"
        aria-label="Rename topic"
        className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Pencil className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => {
          setNewChildTitle("");
          setMode("add");
        }}
        title="+ Add Subtopic"
        aria-label="Add subtopic"
        className="flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Plus className="h-3 w-3" />
        <span className="hidden sm:inline">Add Subtopic</span>
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => void handleDelete()}
        title="Delete topic"
        aria-label="Delete topic"
        className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );
}
