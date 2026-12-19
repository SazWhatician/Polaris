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
      <DialogContent className="rounded-xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold tracking-tight text-foreground">
            Create Study Circle
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Launch a topic, course, or campus circle for peers to join and share grounded material.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Circle Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Distributed Systems Lab"
              minLength={3}
              maxLength={80}
              required
              className="h-9 rounded-lg border-border/80 bg-background text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What courses, topics, or exam goals belong in this circle?"
              rows={3}
              minLength={4}
              maxLength={500}
              required
              className="w-full resize-none rounded-lg border border-border/80 bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">
              Campus or Subject Tag{" "}
              <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input
              value={campus}
              onChange={(e) => setCampus(e.target.value)}
              placeholder="e.g. MIT or Systems"
              maxLength={100}
              className="h-9 rounded-lg border-border/80 bg-background text-xs"
            />
          </div>

          <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5 text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              You will be assigned as Circle Admin and can remove this circle at any time.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-9 rounded-lg text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="h-9 gap-1.5 rounded-lg px-4 text-xs font-semibold"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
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
