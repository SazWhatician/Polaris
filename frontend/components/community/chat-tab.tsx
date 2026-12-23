"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, MessageSquareText, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  deleteChatMessage,
  listChatMessages,
  sendChatMessage,
  type CommunityChatMessage,
} from "@/lib/api/community";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

interface ChatTabProps {
  channelId: string;
  channelName: string;
  isCircleAdmin?: boolean;
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function ChatTab({ channelId, channelName, isCircleAdmin = false }: ChatTabProps) {
  const { user } = useAuth();
  const isDemo = Boolean(user?.is_demo ?? user?.isDemo);

  const [messages, setMessages] = useState<CommunityChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeChannelRef = useRef(channelId);
  activeChannelRef.current = channelId;

  const loadMessages = useCallback(
    async (quiet = false) => {
      const targetChannel = channelId;
      if (!quiet) setLoading(true);
      try {
        const items = await listChatMessages(targetChannel, 80);
        if (activeChannelRef.current === targetChannel) {
          setMessages(items);
        }
      } catch (err) {
        if (!quiet && activeChannelRef.current === targetChannel) {
          toast.error(err instanceof Error ? err.message : "Failed to load chat messages.");
        }
      } finally {
        if (!quiet && activeChannelRef.current === targetChannel) {
          setLoading(false);
        }
      }
    },
    [channelId],
  );

  useEffect(() => {
    setMessages([]);
    void loadMessages(false);
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadMessages(true);
      }
    }, 10_000);
    return () => clearInterval(timer);
  }, [loadMessages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, channelId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || isDemo) return;
    setSending(true);
    try {
      const created = await sendChatMessage(channelId, text);
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setDraft("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (msgId: string) => {
    const prev = messages;
    setMessages((cur) => cur.filter((m) => m.id !== msgId));
    try {
      await deleteChatMessage(msgId, channelId);
    } catch (err) {
      setMessages(prev);
      toast.error(err instanceof Error ? err.message : "Could not delete message.");
    }
  };

  return (
    <section className="flex h-[540px] flex-col overflow-hidden rounded-xl border border-border/75 bg-card/35">
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 truncate text-sm font-semibold text-foreground">
            <MessageSquareText className="h-4 w-4 text-primary" />
            <span className="truncate">{channelName}</span>
          </h2>
          <p className="font-mono text-[10px] text-muted-foreground">
            Persistent lounge · refreshes every 10s
          </p>
        </div>
        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
          {messages.length} messages
        </span>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading chat history...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <p className="font-medium text-foreground/80">No messages in {channelName} yet</p>
            <p>Start a quick study check-in or drop a question for peers.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = user?.uid === msg.author_id;
            const canDelete = isMine || isCircleAdmin || user?.role === "admin";
            return (
              <div
                key={msg.id}
                className={cn(
                  "group flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5",
                  isMine
                    ? "border-primary/25 bg-primary/[0.06]"
                    : "border-border/50 bg-background/55",
                )}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {msg.author_display_name}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      @{msg.author_username}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground/80">
                      {formatMessageTime(msg.created_at)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/90">
                    {msg.body}
                  </p>
                </div>

                {canDelete && (
                  <button
                    type="button"
                    title="Delete message"
                    onClick={() => void handleDelete(msg.id)}
                    className="shrink-0 rounded-md p-1 text-muted-foreground/70 opacity-100 transition-colors hover:bg-destructive/10 hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-border/60 bg-background/40 p-3">
        {isDemo ? (
          <div className="flex items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
            <span>Sign in with a full Polaris account to send messages.</span>
            <Link href="/login" className="font-semibold text-primary hover:underline">
              Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSend(e)} className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={1500}
              placeholder={`Message ${channelName}...`}
              className="h-9 min-w-0 flex-1 rounded-lg border border-border/80 bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!draft.trim() || sending}
              className="h-9 gap-1.5 rounded-lg px-3.5 text-xs font-semibold"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Send</span>
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}
