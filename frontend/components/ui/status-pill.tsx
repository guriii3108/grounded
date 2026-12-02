"use client";

import React from "react";
import { cn } from "../../lib/utils";
import { Loader2 } from "lucide-react";

export type StatusVariant =
  | "queued"
  | "processing"
  | "running"
  | "ready"
  | "failed"
  | "completed"
  | "cancelled"
  | "connected"
  | "error"
  | "untested";

interface StatusPillProps {
  status: StatusVariant;
  progressPercent?: number;
  label?: string;
  className?: string;
  onClick?: () => void;
}

export function StatusPill({
  status,
  progressPercent,
  label,
  className,
  onClick,
}: StatusPillProps) {
  const isClickable = !!onClick;

  const config: Record<
    StatusVariant,
    { text: string; dot: string; spin?: boolean; tone?: string }
  > = {
    queued: {
      text: label || "Queued",
      dot: "bg-faint",
    },
    processing: {
      text: label || (progressPercent !== undefined ? `Processing ${progressPercent}%` : "Processing"),
      dot: "bg-[var(--warning)] animate-pulse",
      spin: true,
      tone: "text-ink",
    },
    running: {
      text: label || (progressPercent !== undefined ? `Running ${progressPercent}%` : "Running"),
      dot: "bg-[var(--warning)] animate-pulse",
      spin: true,
      tone: "text-ink",
    },
    ready: {
      text: label || "Ready",
      dot: "bg-pos",
    },
    completed: {
      text: label || "Completed",
      dot: "bg-pos",
    },
    failed: {
      text: label || "Failed",
      dot: "bg-neg",
      tone: "text-neg",
    },
    cancelled: {
      text: label || "Cancelled",
      dot: "bg-faint",
    },
    connected: {
      text: label || "Connected",
      dot: "bg-pos",
    },
    error: {
      text: label || "Error",
      dot: "bg-neg",
      tone: "text-neg",
    },
    untested: {
      text: label || "Untested",
      dot: "bg-[var(--warning)]",
    },
  };

  const c = config[status] ?? {
    text: status,
    dot: "bg-faint",
  };

  const content = (
    <>
      {c.spin ? (
        <Loader2 className="w-3 h-3 animate-spin shrink-0 text-ink" />
      ) : (
        <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", c.dot)} />
      )}
      <span>{c.text}</span>
      {isClickable && (
        <span className="text-[11px] underline decoration-neg/50 underline-offset-2 ml-0.5">
          Inspect
        </span>
      )}
    </>
  );

  if (isClickable) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono-numbers border border-neg/25 bg-[var(--negative-subtle)] hover:border-neg/50 transition-colors cursor-pointer",
          c.tone ?? "text-mute",
          className
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-mono-numbers transition-colors",
        c.tone ?? "text-mute",
        className
      )}
    >
      {content}
    </span>
  );
}
