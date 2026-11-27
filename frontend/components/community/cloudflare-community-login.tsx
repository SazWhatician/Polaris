"use client";

import { useEffect, useState } from "react";
import { ArrowRight, GraduationCap, Sparkles, UserCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { COLLEGES, COURSES, YEARS, useCommunityStore } from "@/lib/community-store";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

interface Props {
  onSuccess?: () => void;
}

export function CloudflareCommunityLogin({ onSuccess }: Props) {
  const { user, saveCommunityUsername } = useAuth();
  const { loginWithCloudflare } = useCommunityStore();

  const [username, setUsername] = useState(user?.username || "");
  const [alias, setAlias] = useState(user?.displayName || "");
  const [college, setCollege] = useState<string>(COLLEGES[0] || "Stanford University");
  const [customCollege, setCustomCollege] = useState("");
  const [course, setCourse] = useState<string>(COURSES[0] || "B.S. Computer Science & AI");
  const [year, setYear] = useState<string>(YEARS[2] || "3rd Year (Junior)");
  const [bio, setBio] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (user?.username && !username) {
      setUsername(user.username);
    }
    if (user?.displayName && !alias) {
      setAlias(user.displayName);
    }
  }, [user?.username, user?.displayName, username, alias]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawHandle = username.trim().replace(/^@/, "").toLowerCase();
    const finalCollege = college === "Other University" ? customCollege.trim() : college;

    if (!rawHandle || rawHandle.length < 3) {
      toast.error("Choose a community handle (at least 3 characters)");
      return;
    }
    if (!alias.trim()) {
      toast.error("Please enter your display name");
      return;
    }
    if (!finalCollege) {
      toast.error("Please select or enter your university");
      return;
    }

    setIsSubmitting(true);
    try {
      if (user && !user.is_demo && !user.username) {
        await saveCommunityUsername(rawHandle);
      }

      loginWithCloudflare({
        username: rawHandle,
        college: finalCollege,
        alias: alias.trim(),
        course,
        year,
        bio: bio.trim() || `${year} student studying ${course}`,
      });

      toast.success(`Joined community as @${rawHandle}`);
      onSuccess?.();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl py-6">
      <div className="grid grid-cols-1 overflow-hidden rounded-3xl border border-[#2c2d30] bg-[#161719] shadow-2xl md:grid-cols-12">
        {/* Left Editorial Welcome Column */}
        <div className="flex flex-col justify-between border-b border-[#2c2d30] bg-[#111214] p-7 md:col-span-5 md:border-b-0 md:border-r">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-zinc-300">
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              <span>Polaris Community</span>
            </div>

            <div className="space-y-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Connect with students in your courses
              </h1>
              <p className="text-xs leading-relaxed text-zinc-400 sm:text-sm">
                Share lecture takeaways, discuss exam prep topics, and browse campus study hubs with
                a public handle.
              </p>
            </div>
          </div>

          <div className="mt-8 space-y-3 border-t border-white/10 pt-5 text-xs text-zinc-400">
            <div className="flex items-start gap-2.5">
              <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-zinc-200" />
              <span>Campus-grouped study discussions and resource threads</span>
            </div>
            <div className="flex items-start gap-2.5">
              <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                {user?.username
                  ? `Linked to your Polaris handle @${user.username}`
                  : "Pick any unique @handle across Polaris and Community"}
              </span>
            </div>
          </div>
        </div>

        {/* Right Clean Onboarding Form */}
        <form onSubmit={handleSubmit} className="space-y-4 p-7 md:col-span-7">
          <div className="flex items-center justify-between border-b border-[#2c2d30] pb-3.5">
            <div>
              <h2 className="text-base font-bold text-white">Set Up Your Profile</h2>
              <p className="text-xs text-zinc-400">
                Choose your handle and academic details to enter the feed.
              </p>
            </div>
            <Sparkles className="h-4 w-4 text-zinc-500" />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="community-username"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Community Handle
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">
                  @
                </span>
                <input
                  id="community-username"
                  type="text"
                  required
                  value={username.replace(/^@/, "")}
                  onChange={(e) =>
                    setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))
                  }
                  placeholder="saswat_cs"
                  maxLength={24}
                  className="h-10 w-full rounded-xl border border-[#2f3136] bg-[#1e2023] pl-7 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="community-alias"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Display Name
              </label>
              <input
                id="community-alias"
                type="text"
                required
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                placeholder="Alex Morgan"
                maxLength={40}
                className="h-10 w-full rounded-xl border border-[#2f3136] bg-[#1e2023] px-3 text-sm text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="community-college"
              className="mb-1.5 block text-xs font-medium text-zinc-300"
            >
              University / Institution
            </label>
            <select
              id="community-college"
              value={college}
              onChange={(e) => setCollege(e.target.value)}
              className="h-10 w-full rounded-xl border border-[#2f3136] bg-[#1e2023] px-3 text-sm text-white focus:border-white/40 focus:outline-none"
            >
              {COLLEGES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value="Other University">Other University</option>
            </select>
          </div>

          {college === "Other University" && (
            <div>
              <label
                htmlFor="community-custom-college"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Institution Name
              </label>
              <input
                id="community-custom-college"
                type="text"
                required
                value={customCollege}
                onChange={(e) => setCustomCollege(e.target.value)}
                placeholder="Enter your university"
                className="h-10 w-full rounded-xl border border-[#2f3136] bg-[#1e2023] px-3 text-sm text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="community-course"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Field of Study
              </label>
              <select
                id="community-course"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#2f3136] bg-[#1e2023] px-3 text-sm text-white focus:border-white/40 focus:outline-none"
              >
                {COURSES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="community-year"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Academic Year
              </label>
              <select
                id="community-year"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#2f3136] bg-[#1e2023] px-3 text-sm text-white focus:border-white/40 focus:outline-none"
              >
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="community-bio"
              className="mb-1.5 block text-xs font-medium text-zinc-300"
            >
              Study Focus <span className="text-zinc-500">(optional)</span>
            </label>
            <input
              id="community-bio"
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="e.g., Operating Systems, ML theory, Midterm prep"
              maxLength={120}
              className="h-10 w-full rounded-xl border border-[#2f3136] bg-[#1e2023] px-3 text-sm text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none"
            />
          </div>

          <button
            id="community-submit-btn"
            type="submit"
            disabled={isSubmitting}
            className={cn(
              "mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white text-xs font-bold text-zinc-950 transition-all hover:bg-zinc-200 disabled:opacity-50",
            )}
          >
            <span>{isSubmitting ? "Entering Community..." : "Join Scholar Community"}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
