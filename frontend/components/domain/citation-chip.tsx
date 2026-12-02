"use client";

import React, { useState } from "react";
import { cn } from "../../lib/utils";
import { FileText, ArrowUpRight } from "lucide-react";
import { RetrievedChunk } from "../../lib/types";

interface CitationChipProps {
  index: number;
  chunk?: RetrievedChunk;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}

export function CitationChip({
  index,
  chunk,
  active = false,
  onClick,
  className,
}: CitationChipProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <span
      className="relative inline-block mx-0.5 align-baseline"
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      <button
        type="button"
        onClick={onClick}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        className={cn(
          "inline-flex h-[22px] min-w-[22px] -translate-y-px items-center justify-center rounded-md px-1.5 align-middle text-[11px] font-medium font-mono-numbers transition-all duration-150 cursor-pointer border",
          active
            ? "bg-ink text-paper border-ink shadow-xs"
            : "bg-sunk text-ink border-hair-strong hover:bg-hl hover:text-[#0a0a0a] hover:border-[#0a0a0a]/20",
          className
        )}
        aria-label={`Citation ${index}${chunk ? `: ${chunk.docName} page ${chunk.page}` : ""}`}
      >
        {index}
      </button>

      {/* Editorial floating evidence popover */}
      {isOpen && chunk && (
        <span
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-80 max-w-[calc(100vw-2.5rem)] rounded-[16px] border border-hair-strong bg-card p-3.5 shadow-lift z-50 text-left block animate-in fade-in duration-100"
        >
          <span className="flex items-center gap-2 pb-2 mb-2 border-b border-hair text-xs font-medium text-ink">
            <span className="grid size-5 shrink-0 place-items-center rounded-md bg-ink text-paper text-[10px] font-mono-numbers">
              {index}
            </span>
            <FileText className="w-3.5 h-3.5 text-mute shrink-0" />
            <span className="truncate flex-1">{chunk.docName}</span>
            <span className="font-mono-numbers text-[11px] text-mute shrink-0">
              p. {chunk.page}
            </span>
          </span>

          <span className="block border-l-2 border-hl pl-2.5 text-xs leading-relaxed text-ink/90 line-clamp-3">
            &ldquo;{chunk.text}&rdquo;
          </span>

          <span className="flex items-center justify-between mt-2.5 pt-2 border-t border-hair text-[11px] text-mute font-mono-numbers">
            <span>Match {(chunk.score * 100).toFixed(0)}% · {chunk.retrievalType}</span>
            <span className="inline-flex items-center gap-0.5 text-ink font-sans font-medium">
              Highlight <ArrowUpRight className="w-3 h-3" />
            </span>
          </span>
        </span>
      )}
    </span>
  );
}
