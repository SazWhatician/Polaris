"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { uploadDocument, type DocumentResponse } from "@/lib/api/documents";
import { Button } from "@/components/ui/button";

const ACCEPTED = "application/pdf,image/jpeg,image/png,image/webp";
const MAX_BYTES = 500 * 1024 * 1024; // 500 MiB limit

interface Props {
  onUploaded?: (doc: DocumentResponse) => void;
  onUploadComplete?: () => void;
}

export function UploadCard({ onUploaded, onUploadComplete }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const onPick = () => inputRef.current?.click();

  const onFile = async (file: File) => {
    if (file.size > MAX_BYTES) {
      toast.error("File too large", { description: "Limit is 500 MiB." });
      return;
    }
    setBusy(true);
    setProgress(0);
    try {
      const doc = await uploadDocument(file, (pct) => setProgress(Math.round(pct)));
      toast.success("Document uploaded for indexing", { description: file.name });
      if (onUploaded) onUploaded(doc);
      if (onUploadComplete) onUploadComplete();
    } catch (e) {
      toast.error("Upload failed", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      setProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void onFile(file);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      className={`rounded-2xl border border-dashed border-border bg-card/90 p-5 transition-colors sm:p-6 ${
        dragOver ? "border-foreground/50 bg-muted/50" : "hover:border-foreground/25"
      }`}
    >
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center sm:gap-6">
        <div className="flex items-start gap-3.5 text-left sm:items-center">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
            <Upload className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground sm:text-base">
              Upload course materials
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Drag and drop PDFs, slides, or note scans up to 500 MiB.
            </p>
          </div>
        </div>

        <div className="flex w-full items-center gap-3 sm:w-auto">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
            }}
          />

          <Button
            data-agent-target="upload-trigger"
            onClick={onPick}
            disabled={busy}
            className="w-full gap-2 rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90 sm:w-auto"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{busy ? `Uploading ${progress ?? 0}%` : "Select Document"}</span>
          </Button>
        </div>
      </div>

      {busy && progress !== null && (
        <div className="mt-4 space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Uploading and indexing file</span>
            <span className="font-mono font-medium tabular-nums text-foreground">{progress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-foreground transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
