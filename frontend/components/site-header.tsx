"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  Clock,
  Compass,
  FileText,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Play,
  Shield,
  Sparkles,
  Sun,
  Target,
  Trash2,
  TrendingUp,
  User as UserIcon,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getStoredTodos, openCopilotModal, openTodoDrawer } from "@/lib/todo-store";
import { useAuth } from "@/lib/auth-context";
import { useNotifications, type PolarisNotification } from "@/lib/notifications";

type OpenMenu = "workspace" | "notifications" | "account" | "mobile" | null;

interface NavLinkItem {
  id: string;
  label: string;
  href: Route;
  icon: typeof LayoutGrid;
}

const PRIMARY_LINKS: NavLinkItem[] = [
  { id: "nav-btn-dashboard", label: "Dashboard", href: "/dashboard", icon: LayoutGrid },
  { id: "nav-btn-ingest", label: "Ingest", href: "/ingest", icon: FileText },
  { id: "nav-btn-rag-chat", label: "RAG Chat", href: "/chat", icon: MessageSquare },
  { id: "nav-btn-gap-detector", label: "Gap Detector", href: "/gaps", icon: Target },
  { id: "nav-btn-community", label: "Community", href: "/community", icon: Users },
];

const WORKSPACE_LINKS: Array<NavLinkItem & { subtitle: string }> = [
  {
    id: "nav-tool-syllabus",
    label: "Syllabi",
    subtitle: "Upload & inspect course modules",
    href: "/syllabus",
    icon: BookOpen,
  },
  {
    id: "nav-tool-plan",
    label: "Study Plan",
    subtitle: "Timetable & weekly milestones",
    href: "/plan",
    icon: Calendar,
  },
  {
    id: "nav-tool-twin",
    label: "Digital Twin",
    subtitle: "Mastery readiness telemetry",
    href: "/twin",
    icon: Compass,
  },
  {
    id: "nav-tool-pathfinder",
    label: "Pathfinder",
    subtitle: "Skill gap & career mapping",
    href: "/pathfinder",
    icon: TrendingUp,
  },
  {
    id: "nav-tool-resources",
    label: "Resources",
    subtitle: "Curated study playlists",
    href: "/resources",
    icon: Play,
  },
];

const DROPDOWN_MOTION = {
  initial: { opacity: 0, y: -8, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -6, scale: 0.97 },
  transition: { duration: 0.16, ease: [0.16, 1, 0.3, 1] as const },
};

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function getToneDotClass(type: PolarisNotification["type"]): string {
  if (type === "success") return "bg-emerald-500";
  if (type === "error") return "bg-rose-500";
  return "bg-sky-500";
}

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, demoSecondsLeft, signOut } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const {
    items: notifications,
    unreadCount,
    markAsRead,
    markAllRead,
    clearAll,
  } = useNotifications();

  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [activeTodoCount, setActiveTodoCount] = useState(0);
  const [mounted, setMounted] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setMounted(true);
    const updateCount = () => {
      const todos = getStoredTodos();
      setActiveTodoCount(todos.filter((t) => !t.completed).length);
    };
    updateCount();
    window.addEventListener("polaris:todos-updated", updateCount);
    return () => window.removeEventListener("polaris:todos-updated", updateCount);
  }, []);

  useEffect(() => {
    setOpenMenu(null);
  }, [pathname]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  const handleSignOut = async () => {
    setOpenMenu(null);
    await signOut();
    router.push("/login");
  };

  const isWorkspaceRoute = WORKSPACE_LINKS.some((item) => item.href === pathname);
  const isDark = mounted ? resolvedTheme === "dark" : true;
  const userInitial = (user?.displayName?.[0] || user?.email?.[0] || "S").toUpperCase();
  const handleLabel = user?.username ? `@${user.username}` : user?.displayName || "Account";

  return (
    <header
      id="site-notch-navbar"
      ref={headerRef}
      className="fixed left-1/2 top-0 z-50 w-full max-w-6xl -translate-x-1/2 px-3 sm:w-auto sm:px-0"
    >
      <div className="mx-auto flex items-center justify-between gap-2 rounded-b-2xl border-x border-b border-black/10 bg-white/95 px-3 py-2 text-neutral-950 shadow-[0_10px_30px_rgba(0,0,0,0.08)] backdrop-blur-xl dark:border-white/10 dark:bg-zinc-950/90 dark:text-zinc-100 sm:justify-center sm:gap-2.5 sm:px-4">
        {/* Brand */}
        <Link
          href="/dashboard"
          className="flex shrink-0 items-center gap-2 rounded-xl px-2 py-1 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-zinc-900 text-xs font-bold text-white dark:bg-white dark:text-zinc-950">
            P
          </span>
          <span className="hidden text-sm font-bold tracking-tight sm:inline">Polaris</span>
        </Link>

        {/* Primary Desktop Links */}
        <nav className="hidden items-center gap-0.5 lg:flex">
          {PRIMARY_LINKS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.id}
                id={item.id}
                href={item.href}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "bg-zinc-900 text-white shadow-sm dark:bg-white dark:text-zinc-950"
                    : "text-neutral-600 hover:bg-black/5 hover:text-neutral-950 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          {/* Animated Workspace Tools Dropdown */}
          <div className="relative">
            <button
              id="nav-btn-workspace"
              type="button"
              onClick={() => toggleMenu("workspace")}
              aria-expanded={openMenu === "workspace"}
              className={cn(
                "flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                openMenu === "workspace" || isWorkspaceRoute
                  ? "bg-zinc-900 text-white shadow-sm dark:bg-white dark:text-zinc-950"
                  : "text-neutral-600 hover:bg-black/5 hover:text-neutral-950 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white",
              )}
            >
              <span>Workspace</span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform duration-200",
                  openMenu === "workspace" && "rotate-180",
                )}
              />
            </button>

            <AnimatePresence>
              {openMenu === "workspace" && (
                <motion.div
                  {...DROPDOWN_MOTION}
                  className="absolute left-0 top-[calc(100%+10px)] z-50 w-72 overflow-hidden rounded-2xl border border-black/10 bg-white/95 p-2 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-zinc-900/95"
                >
                  <div className="space-y-1">
                    {WORKSPACE_LINKS.map((tool) => {
                      const Icon = tool.icon;
                      const active = pathname === tool.href;
                      return (
                        <Link
                          key={tool.id}
                          href={tool.href}
                          onClick={() => setOpenMenu(null)}
                          className={cn(
                            "flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors",
                            active
                              ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                              : "hover:bg-black/5 dark:hover:bg-white/10",
                          )}
                        >
                          <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold">{tool.label}</p>
                            <p
                              className={cn(
                                "truncate text-[11px]",
                                active
                                  ? "text-white/75 dark:text-zinc-700"
                                  : "text-neutral-500 dark:text-zinc-400",
                              )}
                            >
                              {tool.subtitle}
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-black/10 pt-2 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        openTodoDrawer();
                      }}
                      className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-neutral-700 transition-colors hover:bg-black/5 dark:text-zinc-200 dark:hover:bg-white/10"
                    >
                      <span className="flex items-center gap-1.5">
                        <CheckSquare className="h-3.5 w-3.5" />
                        Tasks
                      </span>
                      {activeTodoCount > 0 && (
                        <span className="rounded-full bg-zinc-900 px-1.5 py-0.5 text-[10px] font-bold text-white dark:bg-white dark:text-zinc-950">
                          {activeTodoCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        openCopilotModal();
                      }}
                      className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-neutral-700 transition-colors hover:bg-black/5 dark:text-zinc-200 dark:hover:bg-white/10"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                      <span>Copilot</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </nav>

        {/* Right Controls: Demo Timer + Notifications + Account + Mobile Menu */}
        <div className="flex items-center gap-1.5">
          {user?.is_demo && demoSecondsLeft !== null && (
            <Link
              href="/login"
              title="Time left in demo session"
              className={cn(
                "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors",
                demoSecondsLeft <= 120
                  ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
              )}
            >
              <Clock className="h-3 w-3" />
              <span>Demo {formatCountdown(demoSecondsLeft)}</span>
            </Link>
          )}

          {/* Tasks Quick Button (compact desktop shortcut) */}
          <button
            id="nav-btn-tasks"
            type="button"
            onClick={openTodoDrawer}
            title="Open Academic Tasks"
            className="hidden items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold text-neutral-600 transition-colors hover:bg-black/5 hover:text-neutral-950 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white sm:flex"
          >
            <CheckSquare className="h-3.5 w-3.5" />
            {activeTodoCount > 0 && (
              <span className="rounded-full bg-zinc-900 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white dark:bg-white dark:text-zinc-950">
                {activeTodoCount}
              </span>
            )}
          </button>

          {/* Notification Panel Trigger */}
          <div className="relative">
            <button
              id="nav-btn-notifications"
              type="button"
              onClick={() => toggleMenu("notifications")}
              aria-label="Notifications"
              aria-expanded={openMenu === "notifications"}
              className={cn(
                "relative flex h-8 w-8 items-center justify-center rounded-full transition-colors",
                openMenu === "notifications"
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                  : "text-neutral-600 hover:bg-black/5 hover:text-neutral-950 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white",
              )}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>

            <AnimatePresence>
              {openMenu === "notifications" && (
                <motion.div
                  {...DROPDOWN_MOTION}
                  className="fixed left-3 right-3 top-14 z-50 overflow-hidden rounded-2xl border border-black/10 bg-white/95 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-zinc-900/95 sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-80"
                >
                  <div className="flex items-center justify-between border-b border-black/10 px-4 py-3 dark:border-white/10">
                    <div>
                      <p className="text-xs font-bold">Notifications</p>
                      <p className="text-[11px] text-neutral-500 dark:text-zinc-400">
                        {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllRead}
                          className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-neutral-600 transition-colors hover:bg-black/5 dark:text-zinc-300 dark:hover:bg-white/10"
                        >
                          <Check className="h-3 w-3" />
                          Mark read
                        </button>
                      )}
                      {notifications.length > 0 && (
                        <button
                          type="button"
                          onClick={clearAll}
                          aria-label="Clear notifications"
                          className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-black/5 hover:text-rose-500 dark:text-zinc-400 dark:hover:bg-white/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-72 divide-y divide-black/5 overflow-y-auto dark:divide-white/5">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center">
                        <Bell className="mx-auto mb-2 h-5 w-5 text-neutral-400 dark:text-zinc-500" />
                        <p className="text-xs font-medium text-neutral-600 dark:text-zinc-400">
                          No activity notifications yet.
                        </p>
                      </div>
                    ) : (
                      notifications.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => markAsRead(entry.id)}
                          className={cn(
                            "flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5",
                            !entry.read && "bg-neutral-50/80 dark:bg-white/[0.03]",
                          )}
                        >
                          <span
                            className={cn(
                              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                              getToneDotClass(entry.type),
                            )}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-xs font-semibold">{entry.title}</p>
                              <span className="shrink-0 text-[10px] text-neutral-400 dark:text-zinc-500">
                                {formatRelativeTime(entry.createdAt)}
                              </span>
                            </div>
                            {entry.description && (
                              <p className="mt-0.5 line-clamp-2 text-[11px] text-neutral-600 dark:text-zinc-400">
                                {entry.description}
                              </p>
                            )}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Animated Account Dropdown */}
          <div className="relative">
            <button
              id="nav-btn-account"
              type="button"
              onClick={() => toggleMenu("account")}
              aria-expanded={openMenu === "account"}
              className="flex items-center gap-1.5 rounded-full border border-black/10 bg-black/[0.03] py-1 pl-1 pr-2 text-xs font-semibold transition-colors hover:bg-black/5 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
            >
              {user?.photoURL ? (
                <Image
                  src={user.photoURL}
                  alt={user.displayName || "Profile"}
                  width={24}
                  height={24}
                  unoptimized
                  className="h-6 w-6 rounded-full object-cover"
                />
              ) : (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-bold text-white dark:bg-white dark:text-zinc-950">
                  {userInitial}
                </span>
              )}
              <span className="hidden max-w-[96px] truncate sm:inline">{handleLabel}</span>
              <ChevronDown
                className={cn(
                  "h-3 w-3 text-neutral-500 transition-transform duration-200",
                  openMenu === "account" && "rotate-180",
                )}
              />
            </button>

            <AnimatePresence>
              {openMenu === "account" && (
                <motion.div
                  {...DROPDOWN_MOTION}
                  className="absolute right-0 top-[calc(100%+10px)] z-50 w-60 overflow-hidden rounded-2xl border border-black/10 bg-white/95 p-1.5 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-zinc-900/95"
                >
                  <div className="border-b border-black/10 px-3 py-2.5 dark:border-white/10">
                    <p className="truncate text-xs font-bold">{user?.displayName || "Scholar"}</p>
                    <p className="truncate text-[11px] text-neutral-500 dark:text-zinc-400">
                      {user?.username ? `@${user.username}` : user?.email || "Session active"}
                    </p>
                  </div>

                  <div className="space-y-0.5 py-1">
                    <Link
                      href="/user"
                      onClick={() => setOpenMenu(null)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <UserIcon className="h-3.5 w-3.5" />
                      <span>Profile & History</span>
                    </Link>

                    {user?.role === "admin" && (
                      <Link
                        href={"/admin" as Route}
                        onClick={() => setOpenMenu(null)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-500/10 dark:text-indigo-400"
                      >
                        <Shield className="h-3.5 w-3.5" />
                        <span>Admin Console</span>
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={() => setTheme(isDark ? "light" : "dark")}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                      <span>{isDark ? "Light Appearance" : "Dark Appearance"}</span>
                    </button>
                  </div>

                  <div className="border-t border-black/10 pt-1 dark:border-white/10">
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-500/10 dark:text-rose-400"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Mobile Animated Dropdown Toggle */}
          <button
            type="button"
            data-agent-target="nav-menu-btn"
            aria-label="Toggle navigation menu"
            aria-expanded={openMenu === "mobile"}
            onClick={() => toggleMenu("mobile")}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-black/10 text-neutral-700 transition-colors hover:bg-black/5 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/10 lg:hidden"
          >
            {openMenu === "mobile" ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Animated Mobile Navigation Dropdown */}
      <AnimatePresence>
        {openMenu === "mobile" && (
          <motion.div
            {...DROPDOWN_MOTION}
            className="mt-2 overflow-hidden rounded-2xl border border-black/10 bg-white/95 p-3 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-zinc-900/95 lg:hidden"
          >
            <div className="grid grid-cols-2 gap-1.5">
              {[...PRIMARY_LINKS, ...WORKSPACE_LINKS].map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={() => setOpenMenu(null)}
                    className={cn(
                      "flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors",
                      active
                        ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                        : "text-neutral-700 hover:bg-black/5 dark:text-zinc-200 dark:hover:bg-white/10",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-black/10 pt-2.5 dark:border-white/10">
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  openTodoDrawer();
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-black/5 px-3 py-2 text-xs font-semibold dark:bg-white/10"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>Tasks ({activeTodoCount})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  openCopilotModal();
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-black/5 px-3 py-2 text-xs font-semibold dark:bg-white/10"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                <span>Copilot</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
