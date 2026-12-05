"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Mail,
  Lock,
  Clock,
  ArrowRight,
  UserPlus,
  LogIn,
  Eye,
  EyeOff,
  AtSign,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";

import { checkUsernameAvailability } from "@/lib/api/auth";
import { useAuth } from "@/lib/auth-context";
import { ThemeToggle } from "@/components/theme-toggle";

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    "Server Google OAuth is not configured yet (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server). Use Email sign-in or Demo Mode meanwhile.",
  invalid_oauth_state: "Security state mismatch during Google sign-in. Please try again.",
  token_exchange_failed: "Could not complete Google authentication. Please try again.",
  account_suspended: "Your account has been suspended by an administrator.",
  backend_auth_failed: "Unable to verify session with the Polaris backend.",
  username_taken:
    "That community username is already taken. Choose another handle or sign in directly.",
};

function LoginContent() {
  const { user, loading, signIn, signInWithEmail, signUpWithEmail, signInAsDemo } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryMode = searchParams.get("mode");
  const oauthError = searchParams.get("oauth_error");
  const expiredFlag = searchParams.get("expired");

  const [mode, setMode] = useState<"login" | "signup">(queryMode === "signup" ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [alias, setAlias] = useState("");
  const [username, setUsername] = useState("");
  const [usernameStatus, setUsernameStatus] = useState<
    "idle" | "checking" | "available" | "unavailable"
  >("idle");
  const [usernameReason, setUsernameReason] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);

  const cleanUsername = username.trim().replace(/^@/, "").toLowerCase();
  const isUsernameFormatValid = /^[a-z0-9_]{3,24}$/.test(cleanUsername);

  useEffect(() => {
    if (mode !== "signup" || !cleanUsername) {
      setUsernameStatus("idle");
      setUsernameReason(null);
      return;
    }
    if (!isUsernameFormatValid) {
      setUsernameStatus("unavailable");
      setUsernameReason("Use 3–24 chars: lowercase letters, numbers, or _.");
      return;
    }

    let cancelled = false;
    setUsernameStatus("checking");
    const timer = window.setTimeout(async () => {
      try {
        const res = await checkUsernameAvailability(cleanUsername);
        if (cancelled) return;
        setUsernameStatus(res.available ? "available" : "unavailable");
        setUsernameReason(res.reason);
      } catch {
        if (!cancelled) {
          setUsernameStatus("idle");
          setUsernameReason(null);
        }
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cleanUsername, isUsernameFormatValid, mode]);

  useEffect(() => {
    if (queryMode === "signup" || queryMode === "login") {
      setMode(queryMode);
    }
  }, [queryMode]);

  useEffect(() => {
    if (oauthError) {
      toast.error(OAUTH_ERROR_MESSAGES[oauthError] || `Sign-in failed (${oauthError})`);
    }
    if (expiredFlag === "demo") {
      toast.info("Your 15-minute demo session has ended. Sign in to save your work.");
    }
  }, [oauthError, expiredFlag]);

  useEffect(() => {
    router.prefetch("/dashboard");
    if (user && !loading) {
      router.replace("/dashboard");
    }
  }, [user, loading, router]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    video.play().catch(() => {});
  }, []);

  const handleGoogleSignIn = async () => {
    if (mode === "signup" && cleanUsername && !isUsernameFormatValid) {
      toast.error("Username must be 3–24 chars using lowercase letters, numbers, or _.");
      return;
    }
    if (mode === "signup" && usernameStatus === "unavailable") {
      toast.error(usernameReason || "Please choose an available username.");
      return;
    }
    setIsSubmitting(true);
    try {
      await signIn(mode === "signup" && isUsernameFormatValid ? cleanUsername : undefined);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoSignIn = async () => {
    setIsSubmitting(true);
    try {
      await signInAsDemo();
      router.replace("/dashboard");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error("Please fill in both email and password");
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === "signup") {
        if (!isUsernameFormatValid) {
          toast.error("Choose a community username (3–24 lowercase letters, numbers, or _).");
          setIsSubmitting(false);
          return;
        }
        if (usernameStatus === "unavailable") {
          toast.error(usernameReason || "That username is already taken.");
          setIsSubmitting(false);
          return;
        }
        await signUpWithEmail(email, password, {
          displayName: alias.trim() || undefined,
          username: cleanUsername,
        });
      } else {
        await signInWithEmail(email, password);
      }
      router.replace("/dashboard");
    } catch {
      // toast handled in AuthContext
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Left Video Showcase */}
      <div className="relative hidden select-none flex-col justify-between overflow-hidden bg-black p-8 lg:flex lg:w-7/12 xl:p-12">
        <video
          ref={videoRef}
          autoPlay
          loop
          muted
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        >
          <source src="/login-video.mp4" type="video/mp4" />
        </video>

        <div className="relative z-20 flex items-center justify-between">
          <Link href="/" className="group flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-black/40 shadow-2xl backdrop-blur-md transition-transform group-hover:scale-105">
              <Image
                src="/polaris-standalone.png"
                alt="Polaris Logo"
                width={32}
                height={32}
                className="object-contain"
              />
            </div>
            <div className="flex flex-col">
              <span className="text-xl font-black tracking-wider text-white drop-shadow-md">
                POLARIS
              </span>
              <span className="text-[11px] font-medium text-white/75">Study workspace</span>
            </div>
          </Link>
        </div>

        <div />
      </div>

      {/* Right Column: Login & Sign-up Form */}
      <div className="relative z-20 flex w-full flex-col justify-between overflow-y-auto bg-background p-6 sm:p-12 lg:w-5/12">
        <div className="flex w-full items-center justify-between">
          <Link href="/" className="flex items-center gap-2 lg:hidden">
            <Image
              src="/polaris-standalone.png"
              alt="Logo"
              width={28}
              height={28}
              className="object-contain"
            />
            <span className="text-base font-bold tracking-wider">POLARIS</span>
          </Link>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>

        <div className="mx-auto my-auto w-full max-w-md space-y-6 py-8">
          <div className="space-y-1.5 text-center lg:text-left">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {mode === "login" ? "Sign in to Polaris" : "Create your account"}
            </h1>
            <p className="text-xs text-muted-foreground sm:text-sm">
              {mode === "login"
                ? "Access your notes, syllabus tracker, and community circles."
                : "Set up your account and choose a community handle."}
            </p>
          </div>

          {oauthError && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {OAUTH_ERROR_MESSAGES[oauthError] || `Authentication error: ${oauthError}`}
            </div>
          )}

          {expiredFlag === "demo" && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-500">
              Your 15-minute demo preview expired. Create a free account or sign in to continue.
            </div>
          )}

          {/* Mode Switcher */}
          <div className="flex items-center rounded-xl border border-border/40 bg-muted/60 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMode("login")}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 transition-all duration-200 ${
                mode === "login"
                  ? "border border-border/50 bg-background font-bold text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Log In</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("signup")}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 transition-all duration-200 ${
                mode === "signup"
                  ? "border border-border/50 bg-background font-bold text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Sign Up</span>
            </button>
          </div>

          {/* Google OAuth (Server-side code exchange) & 15-min Demo */}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleGoogleSignIn}
              className="flex h-11 w-full items-center justify-center gap-3 rounded-xl border border-border/60 bg-card px-4 text-xs font-bold text-foreground shadow-sm transition-all duration-200 hover:bg-muted/60 disabled:opacity-50"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleDemoSignIn}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 text-xs font-bold text-primary shadow-sm transition-all duration-200 hover:bg-primary/20 disabled:opacity-50"
            >
              <Clock className="h-4 w-4 text-primary" />
              <span>Try 15-Minute Demo Mode</span>
            </button>
          </div>

          <div className="relative my-3 flex items-center justify-center">
            <div className="w-full border-t border-border/60" />
            <span className="absolute bg-background px-3 text-[11px] font-medium text-muted-foreground">
              Or continue with email
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === "signup" && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Full Name</label>
                  <input
                    type="text"
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    placeholder="Alex Vance"
                    className="h-10 w-full rounded-xl border border-border/60 bg-muted/30 px-3.5 text-xs text-foreground outline-none transition-all focus:border-primary/50 focus:ring-2 focus:ring-primary/40"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">
                    Community Username <span className="text-destructive">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <AtSign className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      type="text"
                      value={username}
                      onChange={(e) =>
                        setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))
                      }
                      placeholder="alex_vance"
                      minLength={3}
                      maxLength={24}
                      required={mode === "signup"}
                      className="h-10 w-full rounded-xl border border-border/60 bg-muted/30 pl-8 pr-8 font-mono text-xs text-foreground outline-none transition-all focus:border-primary/50 focus:ring-2 focus:ring-primary/40"
                    />
                    {usernameStatus === "available" && (
                      <CheckCircle2 className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-emerald-500" />
                    )}
                    {usernameStatus === "unavailable" && (
                      <AlertCircle className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-destructive" />
                    )}
                  </div>
                  {usernameStatus === "available" && (
                    <p className="text-[11px] font-medium text-emerald-500">
                      @{cleanUsername} is available
                    </p>
                  )}
                  {usernameStatus === "unavailable" && usernameReason && (
                    <p className="text-[11px] font-medium text-destructive">{usernameReason}</p>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Email Address</label>
              <div className="relative flex items-center">
                <Mail className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted-foreground" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  required
                  className="h-10 w-full rounded-xl border border-border/60 bg-muted/30 pl-10 pr-4 text-xs text-foreground outline-none transition-all focus:border-primary/50 focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Password</label>
              <div className="relative flex items-center">
                <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted-foreground" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  minLength={mode === "signup" ? 8 : 1}
                  required
                  className="h-10 w-full rounded-xl border border-border/60 bg-muted/30 pl-10 pr-10 text-xs text-foreground outline-none transition-all focus:border-primary/50 focus:ring-2 focus:ring-primary/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-xs font-bold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 active:scale-[0.99] sm:text-sm"
            >
              <span>{mode === "login" ? "Sign In" : "Create Account"}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <p className="text-center text-xs text-muted-foreground">
            {mode === "login" ? "New to Polaris?" : "Already have an account?"}{" "}
            <button
              type="button"
              onClick={() => setMode(mode === "login" ? "signup" : "login")}
              className="ml-1 font-bold text-primary hover:underline"
            >
              {mode === "login" ? "Sign Up" : "Log In"}
            </button>
          </p>
        </div>

        <div className="border-t border-border/40 pt-4 text-center text-[11px] text-muted-foreground">
          Polaris Academic Workspace
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-xs text-muted-foreground">
          Loading sign-in...
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
