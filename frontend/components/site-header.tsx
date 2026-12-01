"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  Clock,
  Compass,
  FileText,
  Layers,
  LayoutGrid,
  LogOut,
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
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getStoredTodos, openCopilotModal, openTodoDrawer } from "@/lib/todo-store";
import { useAuth } from "@/lib/auth-context";
import { useNotifications, type PolarisNotification } from "@/lib/notifications";
import {
  NotchCornerLeftWing,
  NotchCornerRightWing,
  NotchLeftWing,
  NotchRightWing,
} from "@/components/ui/adaptive-notch-navigation-bar";

type OpenMenu = "workspace" | "notifications" | "account" | "mobile" | null;
type LandingSectionId = "overview" | "workflow" | "features";

const LANDING_SECTIONS: Array<{
  id: LandingSectionId;
  label: string;
  targetId?: string;
  icon: typeof Compass;
}> = [
  { id: "overview", label: "Overview", icon: Compass },
  {
    id: "workflow",
    label: "Workflow",
    targetId: "codex-manuscript-section",
    icon: BookOpen,
  },
  { id: "features", label: "Features", targetId: "features-section", icon: Layers },
];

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
  const layoutGroupId = useId();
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
  const [landingSection, setLandingSection] = useState<LandingSectionId>("overview");
  const [activeTodoCount, setActiveTodoCount] = useState(0);
  const [mounted, setMounted] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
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

  const scrollToLandingSection = (section: LandingSectionId, targetId?: string) => {
    setLandingSection(section);
    setOpenMenu(null);
    if (pathname !== "/") {
      router.push((targetId ? `/#${targetId}` : "/") as Route);
      return;
    }
    if (!targetId) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth" });
  };

  const showWorkspaceNav = Boolean(user);
  const allNavItems = [...PRIMARY_LINKS, ...WORKSPACE_LINKS];
  const activeRouteItem = allNavItems.find((item) => item.href === pathname) ?? PRIMARY_LINKS[0]!;
  const isWorkspaceRoute = WORKSPACE_LINKS.some((item) => item.href === pathname);
  const isDark = mounted ? resolvedTheme === "dark" : true;
  const userInitial = (user?.displayName?.[0] || user?.email?.[0] || "S").toUpperCase();
  const handleLabel = user?.username ? `@${user.username}` : user?.displayName || "Account";

  const notificationsPopover = (
    <AnimatePresence>
      {openMenu === "notifications" && (
        <motion.div
          {...DROPDOWN_MOTION}
          className="fixed left-3 right-3 top-12 z-[110] overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/95 text-zinc-50 shadow-2xl backdrop-blur-2xl dark:border-zinc-300 dark:bg-zinc-100/95 dark:text-zinc-950 sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-80"
        >
          <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3 dark:border-zinc-300">
            <div>
              <p className="text-xs font-bold">Notifications</p>
              <p className="text-[11px] text-zinc-400 dark:text-zinc-600">
                {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-zinc-800 dark:text-zinc-700 dark:hover:bg-zinc-200"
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
                  className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-rose-400 dark:text-zinc-600 dark:hover:bg-zinc-200 dark:hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-72 divide-y divide-zinc-800/70 overflow-y-auto dark:divide-zinc-300/80">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto mb-2 h-5 w-5 text-zinc-500" />
                <p className="text-xs font-medium text-zinc-400 dark:text-zinc-600">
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
                    "flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-zinc-900 dark:hover:bg-zinc-200/70",
                    !entry.read && "bg-zinc-900/60 dark:bg-zinc-200/50",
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
                      <span className="shrink-0 text-[10px] text-zinc-400 dark:text-zinc-600">
                        {formatRelativeTime(entry.createdAt)}
                      </span>
                    </div>
                    {entry.description && (
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-400 dark:text-zinc-600">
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
  );

  const accountPopover = (
    <AnimatePresence>
      {openMenu === "account" && (
        <motion.div
          {...DROPDOWN_MOTION}
          className="fixed right-3 top-12 z-[110] w-60 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/95 p-1.5 text-zinc-50 shadow-2xl backdrop-blur-2xl dark:border-zinc-300 dark:bg-zinc-100/95 dark:text-zinc-950 sm:absolute sm:right-0 sm:top-[calc(100%+10px)]"
        >
          <div className="border-b border-zinc-800 px-3 py-2.5 dark:border-zinc-300">
            <p className="truncate text-xs font-bold">{user?.displayName || "Scholar"}</p>
            <p className="truncate text-[11px] text-zinc-400 dark:text-zinc-600">
              {user?.username ? `@${user.username}` : user?.email || "Session active"}
            </p>
          </div>

          <div className="space-y-0.5 py-1">
            <Link
              href="/user"
              onClick={() => setOpenMenu(null)}
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors hover:bg-zinc-800 dark:hover:bg-zinc-200"
            >
              <UserIcon className="h-3.5 w-3.5" />
              <span>Profile & History</span>
            </Link>

            {user?.role === "admin" && (
              <Link
                href={"/admin" as Route}
                onClick={() => setOpenMenu(null)}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-indigo-400 transition-colors hover:bg-indigo-500/15 dark:text-indigo-600"
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Admin Console</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setTheme(isDark ? "light" : "dark")}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-zinc-800 dark:hover:bg-zinc-200"
            >
              {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{isDark ? "Light Appearance" : "Dark Appearance"}</span>
            </button>
          </div>

          <div className="border-t border-zinc-800 pt-1 dark:border-zinc-300">
            <button
              type="button"
              onClick={handleSignOut}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-400 transition-colors hover:bg-rose-500/15 dark:text-rose-600"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const rightControls = showWorkspaceNav ? (
    <div className="flex items-center gap-1.5">
      {user?.is_demo && demoSecondsLeft !== null && (
        <Link
          href="/login"
          title="Time remaining in demo session"
          className={cn(
            "flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors",
            demoSecondsLeft <= 120
              ? "bg-rose-500/20 text-rose-300 dark:bg-rose-500/15 dark:text-rose-700"
              : "bg-amber-500/20 text-amber-300 dark:bg-amber-500/20 dark:text-amber-800",
          )}
        >
          <Clock className="h-3 w-3" />
          <span className="hidden sm:inline">Demo</span>
          <span>{formatCountdown(demoSecondsLeft)}</span>
        </Link>
      )}

      <button
        id="nav-btn-tasks"
        type="button"
        onClick={openTodoDrawer}
        title="Open Academic Tasks"
        className="hidden items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white dark:text-zinc-700 dark:hover:bg-zinc-300 dark:hover:text-zinc-950 sm:flex"
      >
        <CheckSquare className="h-3.5 w-3.5" />
        {activeTodoCount > 0 && (
          <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
            {activeTodoCount}
          </span>
        )}
      </button>

      {/* Notification Bell Dropdown */}
      <div className="relative">
        <button
          id="nav-btn-notifications"
          type="button"
          onClick={() => toggleMenu("notifications")}
          aria-label="Notifications"
          aria-expanded={openMenu === "notifications"}
          className={cn(
            "relative flex h-7 w-7 items-center justify-center rounded-full transition-colors",
            openMenu === "notifications"
              ? "bg-zinc-800 text-white dark:bg-zinc-300 dark:text-zinc-950"
              : "text-zinc-300 hover:bg-zinc-800 hover:text-white dark:text-zinc-700 dark:hover:bg-zinc-300 dark:hover:text-zinc-950",
          )}
        >
          <Bell className="h-3.5 w-3.5" />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-none text-white">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
        {notificationsPopover}
      </div>

      {/* Account Dropdown */}
      <div className="relative">
        <button
          id="nav-btn-account"
          type="button"
          onClick={() => toggleMenu("account")}
          aria-expanded={openMenu === "account"}
          className="flex items-center gap-1.5 rounded-full bg-zinc-800/80 py-0.5 pl-0.5 pr-2 text-xs font-semibold text-zinc-50 transition-colors hover:bg-zinc-800 dark:bg-zinc-300/80 dark:text-zinc-950 dark:hover:bg-zinc-300"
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
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-700 text-[11px] font-bold text-white dark:bg-zinc-900 dark:text-white">
              {userInitial}
            </span>
          )}
          <span className="hidden max-w-[88px] truncate sm:inline">{handleLabel}</span>
          <ChevronDown
            className={cn(
              "h-3 w-3 opacity-70 transition-transform duration-200",
              openMenu === "account" && "rotate-180",
            )}
          />
        </button>
        {accountPopover}
      </div>
    </div>
  ) : (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setTheme(isDark ? "light" : "dark")}
        aria-label="Toggle appearance"
        title={isDark ? "Switch to light mode" : "Switch to dark mode"}
        className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white dark:text-zinc-700 dark:hover:bg-zinc-300 dark:hover:text-zinc-950"
      >
        {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      </button>

      <Link
        href="/login"
        className="hidden rounded-full px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white dark:text-zinc-700 dark:hover:bg-zinc-300 dark:hover:text-zinc-950 sm:inline-flex"
      >
        Sign in
      </Link>

      <Link
        href="/login?mode=signup"
        className="inline-flex items-center gap-1 rounded-full bg-zinc-50 px-3 py-1 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 dark:bg-zinc-950 dark:text-zinc-50 dark:hover:bg-zinc-800"
      >
        <span>Get started</span>
        <ArrowUpRight className="h-3 w-3" />
      </Link>
    </div>
  );

  return (
    <div id="site-notch-navbar" ref={containerRef}>
      {/* Desktop Backdrop Dim when Dropdowns Open */}
      <div
        aria-hidden="true"
        onClick={() => setOpenMenu(null)}
        className={cn(
          "fixed inset-0 z-[80] transition-opacity duration-200 xl:hidden",
          openMenu === "mobile"
            ? "pointer-events-auto bg-black/25 opacity-100 backdrop-blur-[2px] dark:bg-black/45"
            : "pointer-events-none opacity-0",
        )}
      />

      {/* 1. Desktop Left Brand Notch */}
      <aside
        aria-label="Brand logo notch"
        className="fixed left-0 top-0 z-[90] hidden h-11 select-none items-center rounded-br-[24px] bg-zinc-950 px-5 text-zinc-50 transition-colors duration-200 dark:bg-zinc-200 dark:text-zinc-950 xl:flex"
      >
        <Link
          href={showWorkspaceNav ? "/dashboard" : "/"}
          id="notch-nav-logo"
          className="flex items-center"
        >
          <Image
            src="/polaris-monochrome.png"
            alt="Polaris"
            width={102}
            height={28}
            priority
            className="h-5 w-auto object-contain invert transition-transform hover:scale-105 dark:invert-0"
          />
        </Link>
        <NotchRightWing position="top" />
        <NotchCornerLeftWing position="top" />
      </aside>

      {/* 2. Desktop Center Menu Notch */}
      <header
        role="navigation"
        aria-label="Main Notch Top Navigation"
        className="fixed left-1/2 top-0 z-[90] hidden h-11 -translate-x-1/2 select-none items-center rounded-b-[24px] bg-zinc-950 px-4 text-zinc-50 transition-colors duration-200 dark:bg-zinc-200 dark:text-zinc-950 xl:flex"
      >
        <NotchLeftWing position="top" />
        <NotchRightWing position="top" />

        <LayoutGroup id={layoutGroupId}>
          {showWorkspaceNav ? (
            <div className="flex items-center gap-1">
              {PRIMARY_LINKS.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.id}
                    id={item.id}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "relative flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-full px-3 text-xs font-medium outline-none transition-colors",
                      isActive
                        ? "font-semibold text-zinc-50 dark:text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200 dark:text-zinc-600 dark:hover:text-zinc-900",
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="notch-active-pill"
                        className="absolute inset-0 rounded-full bg-zinc-800 dark:bg-zinc-300"
                        transition={{ type: "spring", stiffness: 400, damping: 30 }}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      <Icon className="size-3.5 shrink-0" />
                      <span className="leading-none">{item.label}</span>
                    </span>
                  </Link>
                );
              })}

              {/* Workspace Animated Dropdown Pill */}
              <div className="relative">
                <button
                  id="nav-btn-workspace"
                  type="button"
                  onClick={() => toggleMenu("workspace")}
                  aria-expanded={openMenu === "workspace"}
                  className={cn(
                    "relative flex h-8 cursor-pointer select-none items-center gap-1 rounded-full px-3 text-xs font-medium outline-none transition-colors",
                    isWorkspaceRoute || openMenu === "workspace"
                      ? "font-semibold text-zinc-50 dark:text-zinc-950"
                      : "text-zinc-400 hover:text-zinc-200 dark:text-zinc-600 dark:hover:text-zinc-900",
                  )}
                >
                  {isWorkspaceRoute && (
                    <motion.span
                      layoutId="notch-active-pill"
                      className="absolute inset-0 rounded-full bg-zinc-800 dark:bg-zinc-300"
                      transition={{ type: "spring", stiffness: 400, damping: 30 }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1">
                    <span>Workspace</span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 transition-transform duration-200",
                        openMenu === "workspace" && "rotate-180",
                      )}
                    />
                  </span>
                </button>

                <AnimatePresence>
                  {openMenu === "workspace" && (
                    <motion.div
                      {...DROPDOWN_MOTION}
                      className="absolute left-1/2 top-[calc(100%+12px)] z-[110] w-72 -translate-x-1/2 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/95 p-2 text-zinc-50 shadow-2xl backdrop-blur-2xl dark:border-zinc-300 dark:bg-zinc-100/95 dark:text-zinc-950"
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
                                  ? "bg-zinc-800 text-white dark:bg-zinc-300 dark:text-zinc-950"
                                  : "hover:bg-zinc-900 dark:hover:bg-zinc-200/70",
                              )}
                            >
                              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold">{tool.label}</p>
                                <p className="truncate text-[11px] text-zinc-400 dark:text-zinc-600">
                                  {tool.subtitle}
                                </p>
                              </div>
                            </Link>
                          );
                        })}
                      </div>

                      <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-zinc-800 pt-2 dark:border-zinc-300">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            openTodoDrawer();
                          }}
                          className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-zinc-900 dark:hover:bg-zinc-200/70"
                        >
                          <span className="flex items-center gap-1.5">
                            <CheckSquare className="h-3.5 w-3.5" />
                            Tasks
                          </span>
                          {activeTodoCount > 0 && (
                            <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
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
                          className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors hover:bg-zinc-900 dark:hover:bg-zinc-200/70"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-amber-400 dark:text-amber-600" />
                          <span>Copilot</span>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              {LANDING_SECTIONS.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === "/" && landingSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollToLandingSection(item.id, item.targetId)}
                    className={cn(
                      "relative flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-full px-3 text-xs font-medium outline-none transition-colors",
                      isActive
                        ? "font-semibold text-zinc-50 dark:text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200 dark:text-zinc-600 dark:hover:text-zinc-900",
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="notch-active-pill"
                        className="absolute inset-0 rounded-full bg-zinc-800 dark:bg-zinc-300"
                        transition={{ type: "spring", stiffness: 400, damping: 30 }}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      <Icon className="size-3.5 shrink-0" />
                      <span className="leading-none">{item.label}</span>
                    </span>
                  </button>
                );
              })}

              <Link
                href="/demo"
                aria-current={pathname === "/demo" ? "page" : undefined}
                className={cn(
                  "relative flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-full px-3 text-xs font-medium outline-none transition-colors",
                  pathname === "/demo"
                    ? "font-semibold text-zinc-50 dark:text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-200 dark:text-zinc-600 dark:hover:text-zinc-900",
                )}
              >
                {pathname === "/demo" && (
                  <motion.span
                    layoutId="notch-active-pill"
                    className="absolute inset-0 rounded-full bg-zinc-800 dark:bg-zinc-300"
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Play className="size-3.5 shrink-0" />
                  <span className="leading-none">Demo</span>
                </span>
              </Link>
            </div>
          )}
        </LayoutGroup>
      </header>

      {/* 3. Desktop Right Actions Notch */}
      <aside
        aria-label="User actions notch"
        className="fixed right-0 top-0 z-[90] hidden h-11 select-none items-center rounded-bl-[24px] bg-zinc-950 px-4 text-zinc-50 transition-colors duration-200 dark:bg-zinc-200 dark:text-zinc-950 xl:flex"
      >
        <NotchLeftWing position="top" />
        <NotchCornerRightWing position="top" />
        {rightControls}
      </aside>

      {/* 4. Compact & Mobile Centered Notch Island (< 1280px) */}
      <div className="fixed left-1/2 top-0 z-[90] flex w-max max-w-[94vw] -translate-x-1/2 select-none flex-col rounded-b-[24px] bg-zinc-950 px-4 text-zinc-50 transition-colors duration-200 dark:bg-zinc-200 dark:text-zinc-950 xl:hidden">
        <NotchLeftWing position="top" />
        <NotchRightWing position="top" />

        <div className="flex h-10 items-center justify-between gap-3 sm:gap-5">
          <Link href={showWorkspaceNav ? "/dashboard" : "/"} className="flex shrink-0 items-center">
            <Image
              src="/polaris-monochrome.png"
              alt="Polaris"
              width={86}
              height={24}
              priority
              className="h-4.5 w-auto object-contain invert dark:invert-0"
            />
          </Link>

          <button
            type="button"
            data-agent-target="nav-menu-btn"
            aria-expanded={openMenu === "mobile"}
            aria-haspopup="listbox"
            aria-label="Toggle navigation menu"
            onClick={() => toggleMenu("mobile")}
            className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-zinc-50 outline-none transition-colors hover:bg-zinc-800/70 dark:text-zinc-950 dark:hover:bg-zinc-300/70 sm:text-sm"
          >
            {showWorkspaceNav ? (
              <>
                <activeRouteItem.icon className="size-3.5 shrink-0 text-zinc-400 dark:text-zinc-600" />
                <span className="leading-none">{activeRouteItem.label}</span>
              </>
            ) : (
              <>
                <Compass className="size-3.5 shrink-0 text-zinc-400 dark:text-zinc-600" />
                <span className="leading-none">
                  {pathname === "/demo"
                    ? "Demo"
                    : LANDING_SECTIONS.find((s) => s.id === landingSection)?.label || "Overview"}
                </span>
              </>
            )}
            <ChevronDown
              className={cn(
                "size-3.5 text-zinc-400 transition-transform duration-200 dark:text-zinc-600",
                openMenu === "mobile" && "rotate-180",
              )}
            />
          </button>

          {rightControls}
        </div>

        {/* Expandable Notch Dropdown Drawer (from NotchNav pattern) */}
        <div
          role="listbox"
          aria-label="Navigation options"
          className={cn(
            "grid w-full transition-[grid-template-rows,opacity] duration-200 ease-out",
            openMenu === "mobile"
              ? "grid-rows-[1fr] opacity-100"
              : "pointer-events-none grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="overflow-hidden">
            {showWorkspaceNav ? (
              <div className="flex flex-col gap-0.5 pb-3 pt-1.5">
                <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                  {allNavItems.map((item) => {
                    const Icon = item.icon;
                    const selected = pathname === item.href;
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        role="option"
                        aria-selected={selected}
                        onClick={() => setOpenMenu(null)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors",
                          selected
                            ? "bg-zinc-800 font-semibold text-zinc-50 dark:bg-zinc-300 dark:text-zinc-950"
                            : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 dark:text-zinc-600 dark:hover:bg-zinc-300/60 dark:hover:text-zinc-950",
                        )}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Icon className="size-3.5 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {selected && <Check className="size-3 shrink-0" />}
                      </Link>
                    );
                  })}
                </div>

                <div className="mt-1.5 flex items-center gap-1.5 border-t border-zinc-800 pt-2 dark:border-zinc-300">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      openTodoDrawer();
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 dark:bg-zinc-300/70 dark:text-zinc-900"
                  >
                    <CheckSquare className="size-3.5" />
                    <span>Tasks ({activeTodoCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      openCopilotModal();
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 dark:bg-zinc-300/70 dark:text-zinc-900"
                  >
                    <Sparkles className="size-3.5 text-amber-400 dark:text-amber-600" />
                    <span>Copilot</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 pb-3 pt-1.5">
                <div className="grid grid-cols-2 gap-1">
                  {LANDING_SECTIONS.map((item) => {
                    const Icon = item.icon;
                    const selected = pathname === "/" && landingSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => scrollToLandingSection(item.id, item.targetId)}
                        className={cn(
                          "flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors",
                          selected
                            ? "bg-zinc-800 font-semibold text-zinc-50 dark:bg-zinc-300 dark:text-zinc-950"
                            : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 dark:text-zinc-600 dark:hover:bg-zinc-300/60 dark:hover:text-zinc-950",
                        )}
                      >
                        <Icon className="size-3.5 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                  <Link
                    href="/demo"
                    onClick={() => setOpenMenu(null)}
                    className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100 dark:text-zinc-600 dark:hover:bg-zinc-300/60 dark:hover:text-zinc-950"
                  >
                    <Play className="size-3.5 shrink-0" />
                    <span>Live Demo</span>
                  </Link>
                </div>

                <div className="flex items-center gap-1.5 border-t border-zinc-800 pt-2 dark:border-zinc-300">
                  <Link
                    href="/login"
                    onClick={() => setOpenMenu(null)}
                    className="flex flex-1 items-center justify-center rounded-xl bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 dark:bg-zinc-300/70 dark:text-zinc-900"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/login?mode=signup"
                    onClick={() => setOpenMenu(null)}
                    className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50"
                  >
                    <span>Get started</span>
                    <ArrowUpRight className="size-3" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
