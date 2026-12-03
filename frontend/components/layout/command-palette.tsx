"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../lib/store/app-context";
import { Mascot } from "../ui/mascot";
import {
  CheckCircle,
  CornerDownLeft,
  Cpu,
  FileText,
  FolderKanban,
  GitCompare,
  Layers,
  ListChecks,
  MessageSquare,
  Moon,
  PanelLeft,
  RotateCcw,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { cn } from "../../lib/utils";

type PaletteScope = "all" | "collections" | "documents" | "evals" | "models";

const SCOPES: { id: PaletteScope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "collections", label: "Collections" },
  { id: "documents", label: "Documents" },
  { id: "evals", label: "Evals" },
  { id: "models", label: "Models" },
];

export function CommandPalette() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    collections,
    evalRuns,
    testSets,
    providers,
    theme,
    toggleTheme,
    setSidebarCollapsed,
    loadSampleDataset,
  } = useApp();

  const [scope, setScope] = useState<PaletteScope>("all");
  const [search, setSearch] = useState("");
  const gChordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gChordActiveRef = useRef(false);

  // Wire global two-key navigation chords (G then C / E / P / S)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);

      if (inInput || e.metaKey || e.ctrlKey || e.altKey || commandPaletteOpen) return;

      const key = e.key.toLowerCase();
      if (gChordActiveRef.current) {
        gChordActiveRef.current = false;
        if (gChordTimerRef.current) clearTimeout(gChordTimerRef.current);

        if (key === "c") {
          e.preventDefault();
          router.push("/collections");
        } else if (key === "e") {
          e.preventDefault();
          router.push("/evals");
        } else if (key === "p") {
          e.preventDefault();
          router.push("/compare");
        } else if (key === "s") {
          e.preventDefault();
          router.push("/settings");
        }
        return;
      }

      if (key === "g") {
        gChordActiveRef.current = true;
        if (gChordTimerRef.current) clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = setTimeout(() => {
          gChordActiveRef.current = false;
        }, 900);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (gChordTimerRef.current) clearTimeout(gChordTimerRef.current);
    };
  }, [commandPaletteOpen, router]);

  // Flatten all documents across collections for instant file search
  const allDocuments = useMemo(
    () =>
      collections.flatMap((col) =>
        col.documents.map((doc) => ({
          id: doc.id,
          name: doc.name,
          type: doc.type,
          status: doc.status,
          pages: doc.pages,
          collectionId: col.id,
          collectionName: col.name,
        }))
      ),
    [collections]
  );

  // Flatten all models across configured providers
  const allModels = useMemo(
    () =>
      providers.flatMap((p) =>
        p.models.map((m) => ({
          id: `${p.id}-${m.id}`,
          modelId: m.id,
          name: m.name,
          providerName: p.name,
          providerStatus: p.status,
          capabilities: m.capabilities,
        }))
      ),
    [providers]
  );

  const closePalette = () => {
    setCommandPaletteOpen(false);
    setSearch("");
    setScope("all");
  };

  const navigate = (path: string) => {
    closePalette();
    router.push(path);
  };

  const cycleScope = (dir: 1 | -1) => {
    const idx = SCOPES.findIndex((s) => s.id === scope);
    const nextIdx = (idx + dir + SCOPES.length) % SCOPES.length;
    setScope(SCOPES[nextIdx].id);
  };

  const showGroup = (group: PaletteScope) => scope === "all" || scope === group;
  const ease = [0.16, 1, 0.3, 1] as const;

  const itemClass =
    "group flex items-center justify-between gap-3 px-3 py-2.5 rounded-[12px] text-xs text-ink data-[selected=true]:bg-sunk cursor-pointer transition-colors";

  const headingClass =
    "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-faint";

  return (
    <AnimatePresence>
      {commandPaletteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Workspace command palette"
          className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4"
        >
          <motion.div
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]"
            onClick={closePalette}
          />

          <motion.div
            initial={reduceMotion ? false : { opacity: 0, scale: 0.98, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.16, ease }}
            className="relative w-full max-w-2xl bg-card border border-hair-strong rounded-[24px] shadow-lift overflow-hidden z-10 text-sm"
          >
            <Command
              className="w-full"
              onKeyDown={(e) => {
                if (e.key === "Tab") {
                  e.preventDefault();
                  cycleScope(e.shiftKey ? -1 : 1);
                }
              }}
            >
              {/* Search Input Row */}
              <div className="flex items-center gap-3 px-5 border-b border-hair">
                <Search className="w-4 h-4 text-mute shrink-0" />
                <Command.Input
                  autoFocus
                  value={search}
                  onValueChange={setSearch}
                  placeholder="Search collections, files, eval runs, models or actions…"
                  className="w-full py-4 bg-transparent text-sm text-ink placeholder:text-faint outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear query"
                    className="grid size-6 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer transition-colors shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={closePalette}
                  className="px-2 py-0.5 rounded-full border border-hair bg-sunk/70 text-[10px] text-mute hover:text-ink font-mono-numbers shrink-0 cursor-pointer transition-colors"
                >
                  ESC
                </button>
              </div>

              {/* Scope Filter Bar */}
              <div className="px-4 py-2.5 border-b border-hair bg-sunk/35 flex items-center justify-between gap-2 overflow-x-auto">
                <div className="flex items-center gap-1" role="tablist" aria-label="Search scope">
                  {SCOPES.map((s) => {
                    const active = scope === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setScope(s.id)}
                        className={cn(
                          "relative px-3 py-1 rounded-full text-[11px] transition-colors cursor-pointer z-10 whitespace-nowrap",
                          active ? "text-paper font-medium" : "text-mute hover:text-ink"
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="cmdk-scope-pill"
                            transition={reduceMotion ? { duration: 0 } : { duration: 0.18, ease }}
                            className="absolute inset-0 rounded-full bg-ink -z-10"
                          />
                        )}
                        {s.label}
                      </button>
                    );
                  })}
                </div>
                <span className="hidden sm:inline text-[10px] font-mono-numbers text-faint shrink-0">
                  Tab to switch
                </span>
              </div>

              {/* Results List */}
              <Command.List className="max-h-[380px] overflow-y-auto p-2.5 space-y-1">
                <Command.Empty className="py-10 px-4 flex flex-col items-center text-center">
                  <Mascot name="mochi" pose="confused" size={56} className="mb-2.5" />
                  <p className="font-serif-display text-xl text-ink font-normal">
                    Nothing matched &ldquo;{search}&rdquo;
                  </p>
                  <p className="text-xs text-mute mt-1">
                    Try another keyword or reset the search scope.
                  </p>
                  {(scope !== "all" || search) && (
                    <button
                      type="button"
                      onClick={() => {
                        setScope("all");
                        setSearch("");
                      }}
                      className="mt-4 px-3.5 py-1.5 rounded-full border border-hair-strong bg-card hover:bg-sunk text-xs font-medium text-ink cursor-pointer transition-colors"
                    >
                      Reset filters
                    </button>
                  )}
                </Command.Empty>

                {/* Navigation (All scope) */}
                {showGroup("all") && (
                  <Command.Group heading="Jump to" className={headingClass}>
                    {[
                      { label: "Collections", href: "/collections", icon: FolderKanban, kbd: "G C" },
                      { label: "Evaluations", href: "/evals", icon: CheckCircle, kbd: "G E" },
                      { label: "Compare runs", href: "/compare", icon: GitCompare, kbd: "G P" },
                      { label: "Settings & Providers", href: "/settings", icon: Settings, kbd: "G S" },
                    ].map((item) => (
                      <Command.Item
                        key={item.href}
                        value={`jump ${item.label}`}
                        onSelect={() => navigate(item.href)}
                        className={itemClass}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute group-data-[selected=true]:text-ink shrink-0">
                            <item.icon className="w-3.5 h-3.5" />
                          </span>
                          <span className="font-medium truncate">{item.label}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="hidden group-data-[selected=true]:inline-flex items-center gap-1 text-[10px] text-mute font-mono-numbers">
                            <CornerDownLeft className="w-3 h-3" /> Open
                          </span>
                          <span className="font-mono-numbers text-[10px] text-faint px-2 py-0.5 rounded-full border border-hair bg-card">
                            {item.kbd}
                          </span>
                        </div>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                {/* Collections + Direct Chat launch */}
                {showGroup("collections") && collections.length > 0 && (
                  <Command.Group heading="Collections & Grounded Chat" className={headingClass}>
                    {collections.map((col) => {
                      const hasFailed = col.documents.some((d) => d.status === "failed");
                      const isIndexing = col.documents.some(
                        (d) => d.status === "processing" || d.status === "queued"
                      );
                      return (
                        <React.Fragment key={col.id}>
                          <Command.Item
                            value={`collection ${col.name} ${col.activeEmbeddingModel}`}
                            onSelect={() => navigate(`/collections/${col.id}`)}
                            className={itemClass}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair shrink-0">
                                <span
                                  className={cn(
                                    "size-2 rounded-full",
                                    hasFailed
                                      ? "bg-neg"
                                      : isIndexing
                                      ? "bg-[var(--warning)] animate-pulse"
                                      : "bg-pos"
                                  )}
                                />
                              </span>
                              <div className="min-w-0">
                                <span className="font-medium text-ink truncate block">{col.name}</span>
                                <span className="text-[11px] font-mono-numbers text-faint truncate block">
                                  {col.activeEmbeddingModel.split("/").pop()}
                                </span>
                              </div>
                            </div>
                            <span className="font-mono-numbers text-[11px] text-mute shrink-0">
                              {col.documentsCount} docs · {col.chunksCount.toLocaleString()} chunks
                            </span>
                          </Command.Item>

                          <Command.Item
                            value={`ask chat ${col.name}`}
                            onSelect={() => navigate(`/collections/${col.id}/chat`)}
                            className={itemClass}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute group-data-[selected=true]:text-ink shrink-0">
                                <MessageSquare className="w-3.5 h-3.5" />
                              </span>
                              <span className="truncate">
                                Ask <span className="font-medium text-ink">{col.name}</span>
                              </span>
                            </div>
                            <span className="font-mono-numbers text-[10px] text-faint px-2 py-0.5 rounded-full border border-hair bg-card shrink-0">
                              Chat
                            </span>
                          </Command.Item>
                        </React.Fragment>
                      );
                    })}
                  </Command.Group>
                )}

                {/* Documents across collections */}
                {showGroup("documents") && allDocuments.length > 0 && (
                  <Command.Group heading="Documents" className={headingClass}>
                    {allDocuments.map((doc) => (
                      <Command.Item
                        key={doc.id}
                        value={`document ${doc.name} ${doc.type} ${doc.collectionName}`}
                        onSelect={() => navigate(`/collections/${doc.collectionId}`)}
                        className={itemClass}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute shrink-0">
                            <FileText className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <span className="font-medium text-ink truncate block">{doc.name}</span>
                            <span className="text-[11px] text-faint truncate block">
                              in {doc.collectionName} · {doc.pages}p
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={cn(
                              "size-1.5 rounded-full",
                              doc.status === "ready"
                                ? "bg-pos"
                                : doc.status === "failed"
                                ? "bg-neg"
                                : "bg-[var(--warning)]"
                            )}
                          />
                          <span className="font-mono-numbers text-[10px] text-mute px-2 py-0.5 rounded-full border border-hair bg-card uppercase">
                            {doc.type}
                          </span>
                        </div>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                {/* Eval Runs & Test Sets */}
                {showGroup("evals") && (evalRuns.length > 0 || testSets.length > 0) && (
                  <Command.Group heading="Evaluations & Test sets" className={headingClass}>
                    {evalRuns.map((run) => (
                      <Command.Item
                        key={run.id}
                        value={`eval run ${run.name} ${run.config.chat_model}`}
                        onSelect={() => navigate(`/evals/runs/${run.id}`)}
                        className={itemClass}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute shrink-0">
                            <Layers className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <span className="font-medium text-ink truncate block">{run.name}</span>
                            <span className="text-[11px] font-mono-numbers text-faint truncate block">
                              {run.config.chat_model} · {run.config.retrieval_mode}
                            </span>
                          </div>
                        </div>
                        <span
                          className={cn(
                            "font-mono-numbers text-[11px] px-2 py-0.5 rounded-full border shrink-0",
                            run.faithfulness
                              ? "text-pos border-pos/25 bg-[var(--positive-subtle)]"
                              : "text-mute border-hair bg-card"
                          )}
                        >
                          {run.faithfulness ? `${Math.round(run.faithfulness * 100)}% faith` : run.status}
                        </span>
                      </Command.Item>
                    ))}

                    {testSets.map((ts) => (
                      <Command.Item
                        key={ts.id}
                        value={`test set ${ts.name}`}
                        onSelect={() => navigate(`/evals/test-sets/${ts.id}`)}
                        className={itemClass}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute shrink-0">
                            <ListChecks className="w-3.5 h-3.5" />
                          </span>
                          <span className="font-medium truncate">{ts.name}</span>
                        </div>
                        <span className="font-mono-numbers text-[11px] text-mute shrink-0">
                          {ts.caseCount} cases
                        </span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                {/* Configured Models */}
                {showGroup("models") && allModels.length > 0 && (
                  <Command.Group heading="Configured models" className={headingClass}>
                    {allModels.map((m) => (
                      <Command.Item
                        key={m.id}
                        value={`model ${m.name} ${m.modelId} ${m.providerName} ${m.capabilities.join(" ")}`}
                        onSelect={() => navigate("/settings")}
                        className={itemClass}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute shrink-0">
                            <Cpu className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <span className="font-medium text-ink truncate block">{m.name}</span>
                            <span className="text-[11px] text-faint truncate block">
                              {m.providerName}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {m.capabilities.map((cap) => (
                            <span
                              key={cap}
                              className="font-mono-numbers text-[10px] text-mute px-2 py-0.5 rounded-full border border-hair bg-card"
                            >
                              {cap}
                            </span>
                          ))}
                        </div>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                {/* Workspace Actions */}
                {showGroup("all") && (
                  <Command.Group heading="Workspace actions" className={headingClass}>
                    <Command.Item
                      value="action toggle theme light dark mode"
                      onSelect={() => {
                        toggleTheme();
                        closePalette();
                      }}
                      className={itemClass}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute shrink-0">
                          {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                        </span>
                        <span className="font-medium">
                          Switch to {theme === "dark" ? "light" : "dark"} theme
                        </span>
                      </div>
                    </Command.Item>

                    <Command.Item
                      value="action toggle collapse expand sidebar"
                      onSelect={() => {
                        setSidebarCollapsed((prev) => !prev);
                        closePalette();
                      }}
                      className={itemClass}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute shrink-0">
                          <PanelLeft className="w-3.5 h-3.5" />
                        </span>
                        <span className="font-medium">Toggle sidebar</span>
                      </div>
                      <span className="font-mono-numbers text-[10px] text-faint px-2 py-0.5 rounded-full border border-hair bg-card">
                        [
                      </span>
                    </Command.Item>

                    <Command.Item
                      value="action reload sample sec 10k dataset reset"
                      onSelect={() => {
                        loadSampleDataset();
                        navigate("/collections");
                      }}
                      className={itemClass}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-7 place-items-center rounded-lg bg-sunk border border-hair text-mute shrink-0">
                          <RotateCcw className="w-3.5 h-3.5" />
                        </span>
                        <span className="font-medium">Restore sample SEC 10-K dataset</span>
                      </div>
                    </Command.Item>
                  </Command.Group>
                )}
              </Command.List>

              {/* Editorial Footer */}
              <div className="flex items-center justify-between px-4 py-2.5 border-t border-hair bg-sunk/50 text-[11px] text-faint">
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    <kbd className="px-1.5 py-0.5 rounded bg-card border border-hair font-mono-numbers text-mute">
                      ↑↓
                    </kbd>{" "}
                    Navigate
                  </span>
                  <span>
                    <kbd className="px-1.5 py-0.5 rounded bg-card border border-hair font-mono-numbers text-mute">
                      ↵
                    </kbd>{" "}
                    Open
                  </span>
                  <span className="hidden sm:inline">
                    <kbd className="px-1.5 py-0.5 rounded bg-card border border-hair font-mono-numbers text-mute">
                      Tab
                    </kbd>{" "}
                    Scope
                  </span>
                </div>
                <span className="font-serif-display text-sm text-mute">Grounded</span>
              </div>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
