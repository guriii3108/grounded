"use client";

import React from "react";
import { cn } from "../../lib/utils";
import { Mascot, MascotName, MascotPose } from "../ui/mascot";
import { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon?: LucideIcon;
  mascot?: MascotName;
  pose?: MascotPose;
  title: string;
  description: string;
  action?: {
    label: string;
    onClick: () => void;
    icon?: LucideIcon;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
}

export function EmptyState({
  icon: Icon,
  mascot,
  pose = "idle",
  title,
  description,
  action,
  secondaryAction,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center px-6 py-12 sm:p-14 border border-hair rounded-[22px] bg-card shadow-soft max-w-xl mx-auto my-8",
        className
      )}
    >
      {mascot ? (
        <div className="mb-4">
          <Mascot name={mascot} pose={pose} size={96} />
        </div>
      ) : Icon ? (
        <div className="w-12 h-12 rounded-full bg-sunk border border-hair flex items-center justify-center mb-4 text-mute">
          <Icon className="w-5 h-5" />
        </div>
      ) : null}

      <h3 className="font-serif-display text-3xl text-ink mb-2 tracking-[-0.02em] font-normal">
        {title}
      </h3>
      <p className="text-sm text-mute leading-relaxed max-w-sm mb-7">{description}</p>

      {(action || secondaryAction) && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              className="inline-flex h-10 items-center gap-2 px-5 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer transition-opacity hover:opacity-90"
            >
              {action.icon && <action.icon className="w-3.5 h-3.5" />}
              <span>{action.label}</span>
            </button>
          )}

          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className="inline-flex h-10 items-center px-5 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink text-xs font-medium cursor-pointer transition-colors"
            >
              {secondaryAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
