"use client";

import React from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { CommunityProfileSetupModal } from "./cloudflare-community-login";

export interface CommunityOnboardingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommunityOnboardingModal({ open, onOpenChange }: CommunityOnboardingModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 sm:max-w-lg">
        <DialogHeader className="sr-only">
          <DialogTitle>Polaris Scholar Profile</DialogTitle>
          <DialogDescription>
            Configure your Polaris community handle, campus, course, and academic focus.
          </DialogDescription>
        </DialogHeader>
        <CommunityProfileSetupModal
          embedded
          onSuccess={() => onOpenChange(false)}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
