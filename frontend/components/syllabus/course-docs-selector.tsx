"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, FileText } from "lucide-react";

import type { DocumentResponse } from "@/lib/api/documents";
import { cn } from "@/lib/utils";

export type DocumentSummary = Pick<DocumentResponse, "id" | "filename" | "status" | "page_count"> &
  Partial<DocumentResponse>;

interface CourseDocsSelectorProps {
  documents: DocumentSummary[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}

export function CourseDocsSelector({
  documents,
  selectedIds,
  onChange,
}: CourseDocsSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const readyDocs = documents.filter(
    (d) =>
      d.status === "indexed" ||
      d.status === "ocr_complete" ||
      String(d.status).toLowerCase() === "ready",
  );

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (evt: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(evt.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const toggleDoc = (docId: string) => {
    if (selectedIds.includes(docId)) {
      onChange(selectedIds.filter((id) => id !== docId));
    } else {
      onChange([...selectedIds, docId]);
    }
  };

  const label =
    selectedIds.length === 0 ? "All Ready Docs" : `${selectedIds.length} Course Docs`;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-agent-target="course-docs-select"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex h-8 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors",
          selectedIds.length > 0
            ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
            : "border-border/80 bg-muted/50 text-foreground hover:bg-muted",
        )}
      >
        <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span>{label}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-2xl border border-border/80 bg-card p-2 shadow-2xl">
          <div className="flex items-center justify-between border-b border-border/60 px-2 pb-2 pt-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Scope Scan to Notes
            </span>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="font-mono text-[10px] font-bold text-primary hover:underline"
              >
                Reset (All)
              </button>
            )}
          </div>

          <div className="mt-1.5 max-h-60 space-y-1 overflow-y-auto pr-0.5">
            {readyDocs.length === 0 ? (
              <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                No indexed study documents yet.
              </div>
            ) : (
              readyDocs.map((doc) => {
                const checked = selectedIds.includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => toggleDoc(doc.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                      checked
                        ? "bg-primary/10 text-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-foreground">{doc.filename}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {doc.page_count ? `${doc.page_count} pages` : doc.status}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/80 bg-background",
                      )}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
