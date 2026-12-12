"use client";

import React, { useState } from "react";
import { Loader2, Plus, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Circle, useCommunityStore } from "@/lib/community-store";

export interface CreateCircleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (circle: Circle) => void;
}

export function CreateCircleDialog({ open, onOpenChange, onCreated }: CreateCircleDialogProps) {
  const { addCircle, isSubmitting } = useCommunityStore();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [campus, setCampus] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3 || description.trim().length < 4) return;
    const created = await addCircle({
      name: name.trim(),
      description: description.trim(),
      campus: campus.trim() || null,
    });
    if (created) {
      setName("");
      setDescription("");
      setCampus("");
      onOpenChange(false);
      onCreated?.(created);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-bold">Create Study Circle</DialogTitle>
          <DialogDescription className="text-xs">
            Launch a topic, course, or campus circle for scholars to join and collaborate in.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Circle Name
            </label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Distributed Systems Lab"
              minLength={3}
              maxLength={80}
              required
              className="h-9 rounded-lg text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Description
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What courses, topics, or study goals belong in this circle?"
              rows={3}
              minLength={4}
              maxLength={500}
              required
              className="w-full resize-none rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Campus / Subject Tag (optional)
            </label>
            <Input
              value={campus}
              onChange={(e) => setCampus(e.target.value)}
              placeholder="e.g. Stanford University or Systems"
              maxLength={100}
              className="h-9 rounded-lg text-xs"
            />
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              You will be assigned as Circle Admin and can moderate or remove this circle.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              className="rounded-full text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="rounded-full bg-zinc-900 px-5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Create Circle
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
