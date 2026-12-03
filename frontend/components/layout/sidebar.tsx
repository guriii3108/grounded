"use client";

import React, { useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useApp } from "../../lib/store/app-context";
import {
  FolderKanban,
  CheckCircle,
  GitCompare,
  Settings,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  FileText,
} from "lucide-react";
import { cn } from "../../lib/utils";

/** Horizon mark matching the marketing landing page. */
function GroundedLogo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-ink" aria-hidden="true">
        <path d="M2.5 18.5h19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none" />
        <path d="M6.5 18.5a5.5 5.5 0 0 1 11 0z" fill="currentColor" />
      </svg>
      {!collapsed && (
        <span className="font-serif-display text-[22px] leading-none tracking-[-0.02em] text-ink truncate">
          Grounded
        </span>
      )}
    </span>
  );
}

const emptySubscribe = () => () => {};

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { collections, sidebarCollapsed, setSidebarCollapsed, backendConnected, isHydrating } =
    useApp();
  const [collectionsExpanded, setCollectionsExpanded] = useState(true);
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const showConnected = isMounted && backendConnected;
  const showHydrating = !isMounted || isHydrating;

  const navItems = [
    {
      label: "Collections",
      href: "/collections",
      icon: FolderKanban,
      match: pathname.startsWith("/collections"),
    },
    {
      label: "Evaluations",
      href: "/evals",
      icon: CheckCircle,
      match: pathname.startsWith("/evals"),
    },
    {
      label: "Compare",
      href: "/compare",
      icon: GitCompare,
      match: pathname.startsWith("/compare"),
    },
    {
      label: "Settings",
      href: "/settings",
      icon: Settings,
      match: pathname.startsWith("/settings"),
    },
  ];

  return (
    <aside
      className={cn(
        "relative flex flex-col h-screen border-r border-hair bg-sunk/45 select-none transition-all duration-200 shrink-0",
        sidebarCollapsed ? "w-15" : "w-60"
      )}
    >
      {/* ── Brand Header ─────────────────────────────────────────── */}
      <div className="flex items-center justify-between h-14 px-3.5 border-b border-hair">
        {!sidebarCollapsed ? (
          <button
            type="button"
            onClick={() => router.push("/")}
            className="flex items-center gap-2 cursor-pointer min-w-0 text-left hover:opacity-80 transition-opacity"
            title="Grounded home"
          >
            <GroundedLogo />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mx-auto cursor-pointer hover:opacity-80 transition-opacity"
            title="Grounded"
          >
            <GroundedLogo collapsed />
          </button>
        )}

        {!sidebarCollapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            title="Collapse sidebar ([)"
            aria-label="Collapse sidebar"
            className="p-1.5 rounded-full text-faint hover:text-ink hover:bg-sunk transition-colors cursor-pointer shrink-0"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {sidebarCollapsed && (
        <div className="px-2 pt-2 flex justify-center">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            title="Expand sidebar ([)"
            aria-label="Expand sidebar"
            className="p-1.5 rounded-full text-faint hover:text-ink hover:bg-sunk transition-colors cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ── Nav ──────────────────────────────────────────────────── */}
      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-2.5 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.href}>
              <button
                type="button"
                onClick={() => router.push(item.href)}
                className={cn(
                  "w-full flex items-center gap-2.5 px-3 py-2 rounded-full text-[13px] transition-all cursor-pointer text-left",
                  item.match
                    ? "bg-card text-ink font-medium shadow-soft border border-hair"
                    : "text-mute hover:text-ink hover:bg-card/60 border border-transparent",
                  sidebarCollapsed && "justify-center px-0"
                )}
                title={sidebarCollapsed ? item.label : undefined}
              >
                <Icon
                  className={cn(
                    "w-4 h-4 shrink-0 transition-colors",
                    item.match ? "text-ink" : "text-faint"
                  )}
                />
                {!sidebarCollapsed && <span className="flex-1 truncate">{item.label}</span>}
                {item.match && !sidebarCollapsed && (
                  <span className="w-1.5 h-1.5 rounded-full bg-ink shrink-0" />
                )}
              </button>

              {/* Recent collections quick jump */}
              {!sidebarCollapsed && item.href === "/collections" && collections.length > 0 && (
                <div className="mt-2 mb-2 pl-3 pr-1 space-y-0.5">
                  <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-faint">
                    <span>Recent</span>
                    <button
                      type="button"
                      onClick={() => setCollectionsExpanded((p) => !p)}
                      aria-label={collectionsExpanded ? "Collapse recent collections" : "Expand recent collections"}
                      className="p-0.5 hover:text-ink cursor-pointer transition-colors"
                    >
                      {collectionsExpanded ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronRight className="w-3 h-3" />
                      )}
                    </button>
                  </div>

                  {collectionsExpanded &&
                    collections.slice(0, 4).map((col) => {
                      const isCurrent = pathname.includes(`/collections/${col.id}`);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => router.push(`/collections/${col.id}`)}
                          className={cn(
                            "w-full flex items-center gap-2 px-2.5 py-1.5 rounded-full text-xs truncate text-left transition-colors cursor-pointer",
                            isCurrent
                              ? "text-ink font-medium bg-card border border-hair"
                              : "text-mute hover:text-ink hover:bg-card/50 border border-transparent"
                          )}
                        >
                          <FileText className="w-3 h-3 shrink-0 text-faint" />
                          <span className="truncate">{col.name}</span>
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* ── Footer ───────────────────────────────────────────────── */}
      {!sidebarCollapsed && (
        <div className="px-4 py-3 border-t border-hair">
          <div className="flex items-center gap-2 text-xs">
            <span
              className={cn(
                "size-1.5 rounded-full shrink-0",
                showConnected
                  ? "bg-pos"
                  : showHydrating
                  ? "bg-faint animate-pulse"
                  : "bg-[var(--warning)]"
              )}
            />
            <span className="text-mute text-[11px] truncate">
              {showConnected
                ? "Workspace ready"
                : showHydrating
                ? "Connecting API…"
                : "Demo mode (API offline)"}
            </span>
            <span className="font-mono-numbers text-[10px] ml-auto px-2 py-0.5 rounded-full border border-hair bg-card text-faint shrink-0">
              {showConnected ? "live api" : "mock"}
            </span>
          </div>
        </div>
      )}
    </aside>
  );
}
