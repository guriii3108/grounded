"use client";

import React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useApp } from "../../lib/store/app-context";
import { JobIndicator } from "./job-indicator";
import { Search, Sun, Moon, ChevronRight } from "lucide-react";

export function Topbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme, setCommandPaletteOpen, collections, testSets, evalRuns } = useApp();

  const pathSegments = pathname.split("/").filter(Boolean);

  const getBreadcrumbs = () => {
    if (pathSegments.length === 0) return [{ label: "Home", href: "/" }];

    const crumbs: { label: string; href: string }[] = [];
    let currentPath = "";

    pathSegments.forEach((seg, idx) => {
      currentPath += `/${seg}`;

      if (seg === "collections") {
        crumbs.push({ label: "Collections", href: "/collections" });
      } else if (pathSegments[idx - 1] === "collections") {
        const col = collections.find((c) => c.id === seg);
        crumbs.push({ label: col ? col.name : seg, href: currentPath });
      } else if (seg === "chat") {
        crumbs.push({ label: "Grounded Chat", href: currentPath });
      } else if (seg === "evals") {
        crumbs.push({ label: "Evaluations", href: "/evals" });
      } else if (seg === "runs" && pathSegments[idx + 1]) {
        const runId = pathSegments[idx + 1];
        const run = evalRuns.find((r) => r.id === runId);
        crumbs.push({ label: "Runs", href: "/evals" });
        crumbs.push({ label: run ? run.name : runId, href: currentPath + `/${runId}` });
      } else if (seg === "test-sets") {
        crumbs.push({ label: "Test sets", href: "/evals" });
      } else if (pathSegments[idx - 1] === "test-sets") {
        const ts = testSets.find((t) => t.id === seg);
        crumbs.push({ label: ts ? ts.name : seg, href: currentPath });
      } else if (seg === "compare") {
        crumbs.push({ label: "Compare", href: "/compare" });
      } else if (seg === "settings") {
        crumbs.push({ label: "Settings", href: "/settings" });
      }
    });

    return crumbs;
  };

  const breadcrumbs = getBreadcrumbs();

  return (
    <header className="h-14 px-5 sm:px-8 border-b border-hair bg-paper/85 backdrop-blur-xl flex items-center justify-between gap-4 shrink-0 sticky top-0 z-20">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-mute min-w-0">
        {breadcrumbs.map((crumb, idx) => (
          <React.Fragment key={`${idx}-${crumb.href}`}>
            {idx > 0 && <ChevronRight className="w-3 h-3 text-faint shrink-0" />}
            {idx === breadcrumbs.length - 1 ? (
              <span className="font-medium text-ink truncate max-w-xs">{crumb.label}</span>
            ) : (
              <button
                type="button"
                onClick={() => router.push(crumb.href)}
                className="hover:text-ink truncate transition-colors cursor-pointer"
              >
                {crumb.label}
              </button>
            )}
          </React.Fragment>
        ))}
      </nav>

      {/* Modern Command Bar Trigger (Desktop) */}
      <div className="flex-1 max-w-md hidden md:flex items-center justify-center">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open command palette (⌘K)"
          className="group w-full h-9 flex items-center justify-between gap-3 pl-3.5 pr-1.5 rounded-full border border-hair bg-sunk/65 hover:bg-card hover:border-hair-strong hover:shadow-soft text-xs transition-all cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Search className="w-3.5 h-3.5 text-faint group-hover:text-ink transition-colors shrink-0" />
            <span className="text-mute group-hover:text-ink truncate transition-colors">
              Jump to collections, docs, evals…
            </span>
          </span>
          <span className="flex items-center gap-0.5 shrink-0">
            <kbd className="grid h-6 min-w-[22px] place-items-center px-1.5 rounded-full border border-hair bg-card font-mono-numbers text-[10px] text-mute group-hover:text-ink group-hover:border-hair-strong transition-colors">
              ⌘
            </kbd>
            <kbd className="grid h-6 min-w-[22px] place-items-center px-1.5 rounded-full border border-hair bg-card font-mono-numbers text-[10px] text-mute group-hover:text-ink group-hover:border-hair-strong transition-colors">
              K
            </kbd>
          </span>
        </button>
      </div>

      {/* Right: mobile search + job indicator + theme toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open command palette"
          className="grid md:hidden size-9 place-items-center rounded-full border border-hair bg-card hover:bg-sunk text-mute hover:text-ink transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4" />
        </button>

        <JobIndicator />

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          className="grid size-9 place-items-center rounded-full border border-hair bg-card hover:bg-sunk text-mute hover:text-ink transition-colors cursor-pointer"
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
}
