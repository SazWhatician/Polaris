"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

export interface NotificationOptions {
  duration?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

export interface ErrorNotificationOptions extends NotificationOptions {
  error?: unknown;
  retry?: () => void;
}

export interface PolarisNotification {
  id: string;
  type: "success" | "error" | "info";
  title: string;
  description?: string;
  createdAt: number;
  read: boolean;
}

const STORAGE_KEY = "polaris_notifications_v1";
const UPDATE_EVENT = "polaris:notifications-updated";
const MAX_NOTIFICATIONS = 30;

function readStoredNotifications(): PolarisNotification[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredNotifications(items: PolarisNotification[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: items }));
  } catch {
    // Non-blocking fallback when storage is unavailable
  }
}

function pushNotification(
  type: PolarisNotification["type"],
  title: string,
  description?: string,
): void {
  if (typeof window === "undefined") return;
  const entry: PolarisNotification = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    title,
    description,
    createdAt: Date.now(),
    read: false,
  };
  const next = [entry, ...readStoredNotifications()].slice(0, MAX_NOTIFICATIONS);
  writeStoredNotifications(next);
}

/**
 * React hook subscribed to Polaris in-app notification feed updates.
 */
export function useNotifications() {
  const [items, setItems] = useState<PolarisNotification[]>([]);

  useEffect(() => {
    setItems(readStoredNotifications());
    const sync = () => setItems(readStoredNotifications());
    window.addEventListener(UPDATE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(UPDATE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const markAsRead = useCallback((id: string) => {
    const next = readStoredNotifications().map((n) => (n.id === id ? { ...n, read: true } : n));
    writeStoredNotifications(next);
  }, []);

  const markAllRead = useCallback(() => {
    const next = readStoredNotifications().map((n) => ({ ...n, read: true }));
    writeStoredNotifications(next);
  }, []);

  const clearAll = useCallback(() => {
    writeStoredNotifications([]);
  }, []);

  return {
    items,
    unreadCount: items.filter((n) => !n.read).length,
    markAsRead,
    markAllRead,
    clearAll,
  };
}

/**
 * Extracts a human-readable message from an unknown error object.
 */
export function extractErrorMessage(
  error: unknown,
  fallback = "An unexpected error occurred.",
): string {
  if (!error) return fallback;
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    if (typeof record.message === "string") return record.message;
    if (typeof record.error === "string") return record.error;
    if (typeof record.detail === "string") return record.detail;
  }
  return fallback;
}

/**
 * Dispatches a formatted success notification and records it in the panel feed.
 */
export function notifySuccess(title: string, description?: string, options?: NotificationOptions) {
  pushNotification("success", title, description);
  return toast.success(title, {
    description,
    duration: options?.duration ?? 4000,
    action: options?.action
      ? {
          label: options.action.label,
          onClick: options.action.onClick,
        }
      : undefined,
  });
}

/**
 * Dispatches a formatted error notification with friendly recovery tips.
 */
export function notifyError(
  title: string,
  descriptionOrError?: string | unknown,
  options?: ErrorNotificationOptions,
) {
  let description: string | undefined;

  if (typeof descriptionOrError === "string") {
    description = descriptionOrError;
  } else if (descriptionOrError) {
    description = extractErrorMessage(descriptionOrError);
  } else if (options?.error) {
    description = extractErrorMessage(options.error);
  }

  pushNotification("error", title, description);
  return toast.error(title, {
    description,
    duration: options?.duration ?? 6000,
    action: options?.retry
      ? {
          label: "Try Again",
          onClick: options.retry,
        }
      : options?.action
        ? {
            label: options.action.label,
            onClick: options.action.onClick,
          }
        : undefined,
  });
}

/**
 * Dispatches an informational notification and records it in the panel feed.
 */
export function notifyInfo(title: string, description?: string, options?: NotificationOptions) {
  pushNotification("info", title, description);
  return toast.info(title, {
    description,
    duration: options?.duration ?? 4500,
    action: options?.action
      ? {
          label: options.action.label,
          onClick: options.action.onClick,
        }
      : undefined,
  });
}
