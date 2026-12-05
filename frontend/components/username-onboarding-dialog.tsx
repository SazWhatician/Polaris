"use client";

import { useEffect, useState } from "react";
import { AtSign, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

import { checkUsernameAvailability } from "@/lib/api/auth";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth-context";

export function UsernameOnboardingDialog() {
  const { user, loading, needsUsername, saveCommunityUsername } = useAuth();
  const [username, setUsername] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availability, setAvailability] = useState<
    "idle" | "checking" | "available" | "unavailable"
  >("idle");

  const cleanPreview = username.trim().replace(/^@/, "").toLowerCase();

  useEffect(() => {
    if (!cleanPreview || !/^[a-z0-9_]{3,24}$/.test(cleanPreview)) {
      setAvailability("idle");
      return;
    }
    let cancelled = false;
    setAvailability("checking");
    const t = window.setTimeout(async () => {
      try {
        const res = await checkUsernameAvailability(cleanPreview);
        if (cancelled) return;
        setAvailability(res.available ? "available" : "unavailable");
        if (!res.available && res.reason) setError(res.reason);
      } catch {
        if (!cancelled) setAvailability("idle");
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [cleanPreview]);

  if (loading || !user || user.is_demo || !needsUsername) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!/^[a-z0-9_]{3,24}$/.test(cleanPreview)) {
      setError("Use 3–24 lowercase letters, numbers, or underscores.");
      return;
    }

    setSaving(true);
    try {
      await saveCommunityUsername(cleanPreview);
      toast.success(`Community handle claimed: @${cleanPreview}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save username";
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={true}>
      <DialogContent
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        className="max-w-md rounded-2xl border-border/80 bg-card/95 p-6 backdrop-blur-xl [&>button]:hidden"
      >
        <DialogHeader className="space-y-2">
          <div className="flex items-center gap-2 text-primary">
            <div className="rounded-xl border border-primary/20 bg-primary/10 p-2">
              <AtSign className="h-4 w-4" />
            </div>
            <DialogTitle className="text-lg font-bold text-foreground">
              Choose your community username
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
            Set a permanent @handle for Polaris Community posts and study circles — once set, you
            will not be asked again.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <label htmlFor="onboarding-username" className="text-xs font-semibold text-foreground">
              Username
            </label>
            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-3 font-mono text-xs text-muted-foreground">
                @
              </span>
              <Input
                id="onboarding-username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""));
                  setError(null);
                }}
                placeholder="alex_vance"
                autoFocus
                required
                className="h-10 rounded-xl pl-7 font-mono text-xs"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              3–24 characters: lowercase letters, numbers, or underscores.
            </p>
            {availability === "available" && !error && (
              <p className="text-xs font-medium text-emerald-500">@{cleanPreview} is available</p>
            )}
            {error && <p className="text-xs font-medium text-destructive">{error}</p>}
          </div>

          <Button
            type="submit"
            disabled={saving || cleanPreview.length < 3 || availability === "unavailable"}
            className="h-10 w-full gap-2 rounded-xl text-xs font-bold"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{saving ? "Saving..." : "Continue with this handle"}</span>
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
