"use client";

import React, { useEffect, useRef } from "react";
import { cn } from "../../lib/utils";
import { FileText, CheckCircle2 } from "lucide-react";
import { RetrievedChunk } from "../../lib/types";

interface ChunkViewProps {
  chunk: RetrievedChunk;
  citationIndex?: number;
  highlighted?: boolean;
  onSelect?: () => void;
  variant?: "card" | "list";
  className?: string;
}

export function ChunkView({
  chunk,
  citationIndex,
  highlighted = false,
  onSelect,
  variant = "card",
  className,
}: ChunkViewProps) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (highlighted && ref.current) {
      ref.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [highlighted]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={onSelect}
      className={cn(
        "group relative w-full text-left transition-colors cursor-pointer block",
        variant === "list"
          ? cn("px-5 py-4", highlighted ? "bg-card" : "bg-transparent hover:bg-card/70")
          : cn(
              "p-4 rounded-[16px] border",
              highlighted
                ? "bg-card border-ink/40 shadow-soft"
                : "bg-card border-hair hover:border-hair-strong"
            ),
        className
      )}
    >
      {/* Left edge active accent indicator matching landing demo */}
      {highlighted && variant === "list" && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-ink" />
      )}

      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          {citationIndex !== undefined ? (
            <span
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-md text-[11px] font-medium font-mono-numbers transition-colors",
                highlighted
                  ? "bg-ink text-paper"
                  : "bg-sunk text-ink border border-hair"
              )}
            >
              {citationIndex}
            </span>
          ) : (
            <FileText className="w-3.5 h-3.5 text-faint shrink-0" />
          )}
          <span className="font-medium text-xs text-ink truncate">
            {chunk.docName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-mono-numbers text-mute">
          <span>p. {chunk.page}</span>
          <span className="text-faint">·</span>
          <span className={highlighted ? "text-ink font-medium" : ""}>
            {(chunk.score * 100).toFixed(0)}%
          </span>
        </div>
      </div>

      <p
        className={cn(
          "text-[13px] leading-relaxed transition-colors",
          highlighted ? "text-ink" : "text-mute"
        )}
      >
        {highlighted ? (
          <mark className="rounded bg-hl px-1 py-0.5 text-[#0a0a0a] box-decoration-clone">
            {chunk.text}
          </mark>
        ) : (
          chunk.text
        )}
      </p>

      <div className="flex items-center justify-between mt-2.5 text-[11px] text-faint font-mono-numbers">
        <span className="truncate">{chunk.id}</span>
        <div className="flex items-center gap-2 shrink-0">
          {chunk.isGroundTruth && (
            <span className="inline-flex items-center gap-1 text-pos font-sans font-medium">
              <CheckCircle2 className="w-3 h-3" />
              Ground truth
            </span>
          )}
          <span className="capitalize">{chunk.retrievalType}</span>
        </div>
      </div>
    </button>
  );
}
