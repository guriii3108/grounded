"use client";

import React from "react";
import { cn } from "../../lib/utils";
import { PipelineConfig } from "../../lib/types";

interface ConfigTagsProps {
  config: PipelineConfig;
  className?: string;
  size?: "sm" | "md";
}

export function ConfigTags({ config, className, size = "sm" }: ConfigTagsProps) {
  const modelShortName = config.chat_model.split("/").pop() || config.chat_model;
  const embedShortName = config.embedding_model.split("/").pop() || config.embedding_model;

  return (
    <div
      className={cn(
        "inline-flex flex-wrap items-center gap-1.5 font-mono-numbers",
        size === "sm" ? "text-[11px]" : "text-xs",
        className
      )}
    >
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sunk border border-hair text-ink font-medium">
        {modelShortName}
      </span>
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-card border border-hair text-mute">
        <span>{config.retrieval_mode}</span>
        <span className="text-faint">·</span>
        <span>k={config.top_k}</span>
        <span className="text-faint hidden sm:inline">·</span>
        <span className="hidden sm:inline">{config.chunk_size}/{config.chunk_overlap}</span>
      </span>
      <span className="hidden md:inline-flex items-center px-2.5 py-0.5 rounded-full bg-card border border-hair text-faint">
        {embedShortName}
      </span>
    </div>
  );
}
