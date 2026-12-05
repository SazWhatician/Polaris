"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  AtSign,
  BookOpen,
  Building2,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Sparkles,
  UserCheck,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COLLEGES, COURSES, YEARS, useCommunityStore } from "@/lib/community-store";

export interface CommunityProfileSetupProps {
  onSuccess?: () => void;
  onCancel?: () => void;
  embedded?: boolean;
}

function isEduEmail(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  return (
    lower.endsWith(".edu") ||
    lower.endsWith(".ac.in") ||
    lower.endsWith(".ac.uk") ||
    lower.includes(".edu.")
  );
}

export function CommunityProfileSetupModal({
  onSuccess,
  onCancel,
  embedded = false,
}: CommunityProfileSetupProps) {
  const { authUser, profile, isSubmitting, saveProfile } = useCommunityStore();

  const existingUsername = profile?.username || authUser?.username || "";
  const [username, setUsername] = useState(existingUsername);
  const [displayName, setDisplayName] = useState(
    profile?.display_name || authUser?.displayName || authUser?.name || "",
  );
  const initialCollegeInList = profile?.college ? COLLEGES.includes(profile.college) : true;
  const [college, setCollege] = useState<string>(
    profile?.college
      ? initialCollegeInList
        ? profile.college
        : "Other / Global Academy"
      : (COLLEGES[0] ?? "Other / Global Academy"),
  );
  const [customCollege, setCustomCollege] = useState<string>(
    profile?.college && !initialCollegeInList ? profile.college : "",
  );
  const [course, setCourse] = useState<string>(
    profile?.course || COURSES[0] || "B.S. Computer Science & AI",
  );
  const [year, setYear] = useState<string>(profile?.year || YEARS[2] || "3rd Year (Junior)");
  const [bio, setBio] = useState(profile?.bio || "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setUsername(profile.username);
      setDisplayName(profile.display_name);
      const inList = COLLEGES.includes(profile.college);
      setCollege(inList ? profile.college : "Other / Global Academy");
      setCustomCollege(inList ? "" : profile.college);
      setCourse(profile.course || COURSES[0] || "B.S. Computer Science & AI");
      setYear(profile.year || YEARS[2] || "3rd Year (Junior)");
      setBio(profile.bio || "");
    } else if (authUser) {
      if (!username && authUser.username) setUsername(authUser.username);
      if (!displayName) setDisplayName(authUser.displayName || authUser.name || "");
    }
    // Sync initial defaults when user/profile arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.user_id, authUser?.uid]);

  const eduVerified = useMemo(
    () => Boolean(profile?.is_edu_verified || isEduEmail(authUser?.email)),
    [authUser?.email, profile?.is_edu_verified],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanHandle = username.trim().replace(/^@/, "").toLowerCase();
    if (!authUser?.username) {
      if (!/^[a-z0-9_]{3,24}$/.test(cleanHandle)) {
        setError("Handle must be 3–24 characters using lowercase letters, numbers, or _.");
        return;
      }
    }

    const finalDisplay = displayName.trim();
    if (finalDisplay.length < 2) {
      setError("Please enter your scholar display name (at least 2 characters).");
      return;
    }

    const finalCollege =
      college === "Other / Global Academy" ? customCollege.trim() : college.trim();
    if (!finalCollege) {
      setError("Please enter your university or institution.");
      return;
    }

    const saved = await saveProfile(
      {
        display_name: finalDisplay,
        college: finalCollege,
        course,
        year,
        bio: bio.trim(),
      },
      authUser?.username ? undefined : cleanHandle,
    );

    if (saved) {
      onSuccess?.();
    }
  };

  const formContent = (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-2 dark:border-zinc-800">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-white dark:text-zinc-950">
            <GraduationCap className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold leading-tight text-zinc-900 dark:text-white">
              {profile ? "Edit Scholar Profile" : "Complete Your Scholar Profile"}
            </h2>
            <p className="text-xs text-zinc-500">
              Join course circles, share notes & syllabi, and sync in Co-Study rooms.
            </p>
          </div>
        </div>

        {eduVerified && (
          <Badge className="border-emerald-500/30 bg-emerald-500/15 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="mr-1 h-3 w-3" />
            Verified .edu
          </Badge>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <AtSign className="h-3.5 w-3.5 text-zinc-400" />
            Polaris Handle
          </label>
          {authUser?.username ? (
            <div className="flex h-9 items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 font-mono text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300">
              <span>@{authUser.username}</span>
              <span className="font-sans text-[10px] font-medium text-zinc-500">Permanent</span>
            </div>
          ) : (
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
              placeholder="e.g. aarav_cs"
              maxLength={24}
              className="h-9 rounded-lg text-sm"
            />
          )}
        </div>

        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <UserCheck className="h-3.5 w-3.5 text-zinc-400" />
            Display Name
          </label>
          <Input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your name or academic alias"
            maxLength={48}
            required
            className="h-9 rounded-lg text-sm"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
          <Building2 className="h-3.5 w-3.5 text-zinc-400" />
          University / Institution
        </label>
        <select
          value={college}
          onChange={(e) => setCollege(e.target.value)}
          className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
        >
          {COLLEGES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        {college === "Other / Global Academy" && (
          <Input
            value={customCollege}
            onChange={(e) => setCustomCollege(e.target.value)}
            placeholder="Enter your university or academy name..."
            className="mt-2 h-9 rounded-lg text-sm"
            required
          />
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <BookOpen className="h-3.5 w-3.5 text-zinc-400" />
            Field of Study / Course
          </label>
          <select
            value={course}
            onChange={(e) => setCourse(e.target.value)}
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
          >
            {COURSES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <Sparkles className="h-3.5 w-3.5 text-zinc-400" />
            Academic Year
          </label>
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
          >
            {YEARS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
          Short Academic Bio (optional)
        </label>
        <textarea
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="What courses, exams, or research topics are you focusing on this term?"
          rows={2}
          maxLength={240}
          className="w-full resize-none rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} className="rounded-full text-xs">
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          disabled={isSubmitting}
          className="rounded-full bg-zinc-900 px-5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              Saving Profile...
            </>
          ) : (
            <>
              {profile ? "Save Changes" : "Enter Scholar Network"}
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </>
          )}
        </Button>
      </div>
    </form>
  );

  if (embedded) {
    return formContent;
  }

  return (
    <div className="mx-auto my-8 max-w-xl rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      {formContent}
    </div>
  );
}

// Backwards-compatible alias for any external import
export const CloudflareCommunityLogin = CommunityProfileSetupModal;
