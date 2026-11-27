"use client";

import { usePathname } from "next/navigation";

import { TodoDrawer } from "@/components/todo-drawer";
import { AgentCopilot } from "@/components/agent-copilot";
import { UsernameOnboardingDialog } from "@/components/username-onboarding-dialog";

export function AppShellOverlays() {
  const pathname = usePathname();
  const isAdminRoute = pathname?.startsWith("/admin");

  if (isAdminRoute) {
    return <UsernameOnboardingDialog />;
  }

  return (
    <>
      <TodoDrawer />
      <AgentCopilot />
      <UsernameOnboardingDialog />
    </>
  );
}
