"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../lib/store/app-context";
import { EmptyState } from "../../components/domain/empty-state";
import { Mascot } from "../../components/ui/mascot";
import { Select } from "../../components/ui/select";
import { formatRelativeTime } from "../../lib/format";
import { buildProviderModels } from "../../lib/models";
import { Collection } from "../../lib/types";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Database,
  FolderKanban,
  LayoutGrid,
  List,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "../../lib/utils";

type StatusFilter = "all" | "ready" | "indexing" | "attention";
type SortKey = "name" | "documentsCount" | "chunksCount" | "lastIndexedAt";
type SortDirection = "ascending" | "descending";

interface CollectionHealth {
  ready: number;
  indexing: number;
  failed: number;
  status: "ready" | "indexing" | "attention";
  label: string;
}

function getCollectionHealth(col: Collection): CollectionHealth {
  let ready = 0;
  let indexing = 0;
  let failed = 0;

  for (const doc of col.documents) {
    if (doc.status === "ready") ready += 1;
    else if (doc.status === "processing" || doc.status === "queued") indexing += 1;
    else if (doc.status === "failed") failed += 1;
  }

  if (failed > 0) {
    return {
      ready,
      indexing,
      failed,
      status: "attention",
      label: `${failed} failed`,
    };
  }
  if (indexing > 0) {
    return {
      ready,
      indexing,
      failed,
      status: "indexing",
      label: `${indexing} indexing`,
    };
  }
  return {
    ready,
    indexing,
    failed,
    status: "ready",
    label: col.documentsCount === 0 ? "Empty" : "All ready",
  };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export default function CollectionsPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { collections, providers, modelRoles, addCollection, loadSampleDataset } = useApp();

  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("lastIndexedAt");
  const [sortDirection, setSortDirection] = useState<SortDirection>("descending");
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // New collection form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [embeddingModel, setEmbeddingModel] = useState("local/grounded-local-384");

  const dialogRef = useRef<HTMLDialogElement>(null);

  // Sync native <dialog> modal open/close state with accessibility & light-dismiss fallback
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isCreateOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isCreateOpen && dialog.open) {
      dialog.close();
    }
  }, [isCreateOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => setIsCreateOpen(false);
    dialog.addEventListener("close", handleClose);

    // Fallback light-dismiss for browsers without native closedby="any" (e.g. Safari)
    let cleanupOutside: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      cleanupOutside = () => {
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupOutside?.();
    };
  }, []);

  // Derived workspace totals & health counts
  const workspaceStats = useMemo(() => {
    let totalDocs = 0;
    let totalChunks = 0;
    let totalIndexes = 0;
    let readyCount = 0;
    let indexingCount = 0;
    let attentionCount = 0;
    const models = new Set<string>();

    const healthMap = new Map<string, CollectionHealth>();

    for (const col of collections) {
      totalDocs += col.documentsCount;
      totalChunks += col.chunksCount;
      totalIndexes += col.indexes.length;
      models.add(col.activeEmbeddingModel.split("/").pop() || col.activeEmbeddingModel);

      const h = getCollectionHealth(col);
      healthMap.set(col.id, h);
      if (h.status === "attention") attentionCount += 1;
      else if (h.status === "indexing") indexingCount += 1;
      else readyCount += 1;
    }

    return {
      totalDocs,
      totalChunks,
      totalIndexes,
      readyCount,
      indexingCount,
      attentionCount,
      uniqueModels: Array.from(models),
      healthMap,
    };
  }, [collections]);

  // Collect available embedding models (always includes zero-key built-in local embedder)
  const embeddingModels = useMemo(() => {
    const providerModels = buildProviderModels(providers)
      .filter((m) => m.capabilities.includes("embedding"))
      .map((m) => ({
        id: m.id,
        label: `${m.providerName} · ${m.modelName}`,
      }));
    return [
      ...providerModels,
      {
        id: "local/grounded-local-384",
        label: "Builtin Local · grounded-local-384 (384d, zero-key)",
      },
    ];
  }, [providers]);

  const activeEmbeddingSelection = embeddingModels.some((m) => m.id === embeddingModel)
    ? embeddingModel
    : embeddingModels.some((m) => m.id === modelRoles.embedding)
    ? modelRoles.embedding
    : embeddingModels[0]?.id || "local/grounded-local-384";

  // Filter & sort collections
  const visibleCollections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = collections.filter((col) => {
      const health = workspaceStats.healthMap.get(col.id);
      if (statusFilter !== "all" && health?.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        col.name.toLowerCase().includes(q) ||
        col.description.toLowerCase().includes(q) ||
        col.activeEmbeddingModel.toLowerCase().includes(q)
      );
    });

    const factor = sortDirection === "ascending" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === "name") {
        return factor * collator.compare(a.name, b.name);
      }
      if (sortKey === "documentsCount") {
        return factor * (a.documentsCount - b.documentsCount);
      }
      if (sortKey === "chunksCount") {
        return factor * (a.chunksCount - b.chunksCount);
      }
      return (
        factor *
        (new Date(a.lastIndexedAt).getTime() - new Date(b.lastIndexedAt).getTime())
      );
    });
  }, [collections, searchQuery, statusFilter, sortKey, sortDirection, workspaceStats.healthMap]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection((prev) => (prev === "ascending" ? "descending" : "ascending"));
    } else {
      setSortKey(key);
      setSortDirection(key === "name" ? "ascending" : "descending");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const newCol = await addCollection(name.trim(), description.trim(), activeEmbeddingSelection);
    setIsCreateOpen(false);
    setName("");
    setDescription("");
    router.push(`/collections/${newCol.id}`);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-faint opacity-60 group-hover:opacity-100 transition-opacity" aria-hidden="true" />;
    }
    return sortDirection === "ascending" ? (
      <ArrowUp className="w-3 h-3 text-ink" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3 h-3 text-ink" aria-hidden="true" />
    );
  };

  const statusFilters: { id: StatusFilter; label: string; count: number; dot?: string }[] = [
    { id: "all", label: "All", count: collections.length },
    { id: "ready", label: "Ready", count: workspaceStats.readyCount, dot: "bg-pos" },
    { id: "indexing", label: "Indexing", count: workspaceStats.indexingCount, dot: "bg-[var(--warning)]" },
    { id: "attention", label: "Needs attention", count: workspaceStats.attentionCount, dot: "bg-neg" },
  ];

  return (
    <div className="pt-10 pb-20 px-5 sm:px-10 max-w-6xl mx-auto space-y-8">
      {/* ── Editorial Page Header ───────────────────────────────── */}
      <motion.header
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 pb-6 border-b border-hair"
      >
        <div>
          <p className="flex items-center gap-2 text-xs text-mute">
            <span className="size-1.5 rounded-full bg-pos" />
            <span>Knowledge corpora</span>
          </p>
          <h1 className="mt-2 font-serif-display text-4xl sm:text-5xl font-normal tracking-[-0.025em] text-ink leading-none">
            Collections
          </h1>
          <p className="text-sm text-mute mt-3 max-w-xl leading-relaxed">
            Organize document corpora, inspect ingestion health, and bind immutable embedding indexes.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="inline-flex h-10 items-center gap-2 px-5 rounded-full bg-ink text-paper text-xs font-medium transition-opacity hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New collection</span>
          </button>
        </div>
      </motion.header>

      {/* ── Single-Surface Corpus Summary Strip ─────────────────── */}
      {collections.length > 0 && (
        <motion.section
          aria-label="Workspace summary"
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.04, ease: "easeOut" }}
          className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden"
        >
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-hair">
            <div className="px-6 py-5 border-r lg:border-r-0 border-hair">
              <p className="text-xs text-mute">Collections</p>
              <p className="mt-1.5 text-3xl text-ink font-mono-numbers tracking-tight">
                {collections.length}
              </p>
              <p className="mt-1 text-[11px] text-faint">
                {workspaceStats.readyCount} healthy
                {workspaceStats.attentionCount > 0 ? ` · ${workspaceStats.attentionCount} need check` : ""}
              </p>
            </div>

            <div className="px-6 py-5">
              <p className="text-xs text-mute">Documents</p>
              <p className="mt-1.5 text-3xl text-ink font-mono-numbers tracking-tight">
                {workspaceStats.totalDocs}
              </p>
              <p className="mt-1 text-[11px] text-faint">
                {workspaceStats.indexingCount > 0
                  ? `${workspaceStats.indexingCount} actively indexing`
                  : "Parsed and chunked"}
              </p>
            </div>

            <div className="px-6 py-5 border-r lg:border-r-0 border-hair">
              <p className="text-xs text-mute">Indexed chunks</p>
              <p className="mt-1.5 text-3xl text-ink font-mono-numbers tracking-tight">
                {workspaceStats.totalChunks.toLocaleString()}
              </p>
              <p className="mt-1 text-[11px] text-faint">
                Across {workspaceStats.totalIndexes} immutable {workspaceStats.totalIndexes === 1 ? "index" : "indexes"}
              </p>
            </div>

            <div className="px-6 py-5">
              <p className="text-xs text-mute">Primary embedding</p>
              <p className="mt-2 text-sm text-ink font-mono-numbers truncate">
                {workspaceStats.uniqueModels[0] ?? "—"}
              </p>
              <p className="mt-2 text-[11px] text-faint">
                {workspaceStats.uniqueModels.length} active {workspaceStats.uniqueModels.length === 1 ? "model" : "models"}
              </p>
            </div>
          </div>
        </motion.section>
      )}

      {/* ── Filter, Search & View Controls ──────────────────────── */}
      {collections.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Status Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by collection status">
            {statusFilters.map((f) => {
              const active = statusFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 px-3 rounded-full text-xs transition-colors cursor-pointer border",
                    active
                      ? "bg-ink text-paper border-ink font-medium"
                      : "bg-card text-mute border-hair hover:border-hair-strong hover:text-ink"
                  )}
                >
                  {f.dot && (
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        active ? "bg-paper" : f.dot
                      )}
                    />
                  )}
                  <span>{f.label}</span>
                  <span
                    className={cn(
                      "font-mono-numbers text-[11px]",
                      active ? "text-paper/75" : "text-faint"
                    )}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search + View Toggle */}
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
              <input
                type="search"
                aria-label="Filter collections"
                placeholder="Filter by name or model…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-9 pl-9 pr-8 rounded-full border border-hair bg-card text-xs text-ink placeholder:text-faint outline-none focus:border-hair-strong transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-faint hover:text-ink cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-0.5 p-1 rounded-full border border-hair bg-sunk">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                aria-label="Table view"
                aria-pressed={viewMode === "table"}
                className={cn(
                  "p-1.5 rounded-full text-xs transition-colors cursor-pointer",
                  viewMode === "table"
                    ? "bg-card text-ink shadow-soft"
                    : "text-faint hover:text-ink"
                )}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
                className={cn(
                  "p-1.5 rounded-full text-xs transition-colors cursor-pointer",
                  viewMode === "grid"
                    ? "bg-card text-ink shadow-soft"
                    : "text-faint hover:text-ink"
                )}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Content Area ────────────────────────────────────────── */}
      {collections.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          mascot="mochi"
          pose="document"
          title="No collections yet"
          description="Create your first collection to ingest documents, or load the sample SEC 10-K dataset to explore the full pipeline right away."
          action={{
            label: "Create collection",
            onClick: () => setIsCreateOpen(true),
          }}
          secondaryAction={{
            label: "Load sample dataset",
            onClick: loadSampleDataset,
          }}
        />
      ) : visibleCollections.length === 0 ? (
        <div className="rounded-[22px] border border-hair bg-card shadow-soft p-12 text-center flex flex-col items-center">
          <Mascot name="mochi" pose="confused" size={84} className="mb-3" />
          <h2 className="font-serif-display text-2xl text-ink font-normal tracking-[-0.015em]">
            No matching collections
          </h2>
          <p className="text-xs text-mute mt-1.5 max-w-sm">
            Nothing matched your current search or status filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setStatusFilter("all");
            }}
            className="mt-5 inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-xs font-medium text-ink transition-colors cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : viewMode === "table" ? (
        /* ── Table View ────────────────────────────────────────── */
        <motion.div
          key="table-view"
          initial={reduceMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden"
        >
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="collections-table-caption"
            className="overflow-x-auto outline-none"
          >
            <table className="w-full min-w-[720px] text-left border-collapse">
              <caption id="collections-table-caption" className="sr-only">
                Knowledge collections and indexing status
              </caption>
              <thead>
                <tr className="border-b border-hair bg-sunk/40 text-xs text-mute">
                  <th
                    scope="col"
                    aria-sort={sortKey === "name" ? sortDirection : undefined}
                    className="font-medium p-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleSort("name")}
                      className="group flex w-full items-center gap-1.5 px-6 py-3.5 text-left font-medium hover:text-ink transition-colors cursor-pointer"
                    >
                      <span>Collection</span>
                      {renderSortIcon("name")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === "documentsCount" ? sortDirection : undefined}
                    className="font-medium p-0 text-right"
                  >
                    <button
                      type="button"
                      onClick={() => handleSort("documentsCount")}
                      className="group flex w-full items-center justify-end gap-1.5 px-4 py-3.5 font-medium hover:text-ink transition-colors cursor-pointer"
                    >
                      <span>Documents</span>
                      {renderSortIcon("documentsCount")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === "chunksCount" ? sortDirection : undefined}
                    className="font-medium p-0 text-right"
                  >
                    <button
                      type="button"
                      onClick={() => handleSort("chunksCount")}
                      className="group flex w-full items-center justify-end gap-1.5 px-4 py-3.5 font-medium hover:text-ink transition-colors cursor-pointer"
                    >
                      <span>Chunks</span>
                      {renderSortIcon("chunksCount")}
                    </button>
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-xs font-medium text-mute">
                    Active index
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === "lastIndexedAt" ? sortDirection : undefined}
                    className="font-medium p-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleSort("lastIndexedAt")}
                      className="group flex w-full items-center gap-1.5 px-4 py-3.5 text-left font-medium hover:text-ink transition-colors cursor-pointer"
                    >
                      <span>Last indexed</span>
                      {renderSortIcon("lastIndexedAt")}
                    </button>
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-right text-xs font-medium text-mute">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hair">
                {visibleCollections.map((col, idx) => {
                  const health = workspaceStats.healthMap.get(col.id) ?? getCollectionHealth(col);
                  return (
                    <motion.tr
                      key={col.id}
                      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.16,
                        delay: Math.min(idx, 5) * 0.03,
                        ease: "easeOut",
                      }}
                      onClick={() => router.push(`/collections/${col.id}`)}
                      className="group hover:bg-sunk/50 transition-colors cursor-pointer"
                    >
                      <td className="py-4 px-6 max-w-sm">
                        <div className="flex items-center gap-2.5">
                          <span
                            title={health.label}
                            className={cn(
                              "size-2 shrink-0 rounded-full",
                              health.status === "attention"
                                ? "bg-neg"
                                : health.status === "indexing"
                                ? "bg-[var(--warning)] animate-pulse"
                                : "bg-pos"
                            )}
                          />
                          <span className="font-medium text-sm text-ink truncate">
                            {col.name}
                          </span>
                        </div>
                        <p className="text-xs text-mute truncate mt-1 pl-[18px]">
                          {col.description}
                        </p>
                      </td>

                      <td className="py-4 px-4 text-right align-middle">
                        <span className="font-mono-numbers text-sm text-ink">
                          {col.documentsCount}
                        </span>
                        <span
                          className={cn(
                            "block text-[11px] mt-0.5",
                            health.status === "attention"
                              ? "text-neg"
                              : health.status === "indexing"
                              ? "text-[var(--warning)]"
                              : "text-faint"
                          )}
                        >
                          {health.label}
                        </span>
                      </td>

                      <td className="py-4 px-4 text-right align-middle">
                        <span className="font-mono-numbers text-sm text-ink">
                          {col.chunksCount.toLocaleString()}
                        </span>
                        <span className="block text-[11px] text-faint mt-0.5">
                          {col.indexes.length} {col.indexes.length === 1 ? "index" : "indexes"}
                        </span>
                      </td>

                      <td className="py-4 px-4 align-middle">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono-numbers bg-sunk/80 text-ink border border-hair">
                          <Database className="w-3 h-3 text-mute shrink-0" />
                          <span className="truncate max-w-[170px]">
                            {col.activeEmbeddingModel.split("/").pop()}
                          </span>
                        </span>
                      </td>

                      <td className="py-4 px-4 align-middle text-xs text-mute font-mono-numbers whitespace-nowrap">
                        {formatRelativeTime(col.lastIndexedAt)}
                      </td>

                      <td className="py-4 px-6 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              router.push(`/collections/${col.id}/chat`);
                            }}
                            className="inline-flex h-8 items-center gap-1.5 px-3 rounded-full border border-hair bg-card hover:border-hair-strong hover:bg-sunk text-xs text-ink transition-colors cursor-pointer"
                            title={`Ask ${col.name}`}
                          >
                            <MessageSquare className="w-3 h-3 text-mute" />
                            <span>Ask</span>
                          </button>
                          <span className="inline-flex items-center gap-1 text-xs text-mute group-hover:text-ink transition-colors pl-1">
                            <span className="hidden sm:inline">Open</span>
                            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </motion.div>
      ) : (
        /* ── Grid View ─────────────────────────────────────────── */
        <motion.div
          key="grid-view"
          initial={reduceMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
        >
          {visibleCollections.map((col, idx) => {
            const health = workspaceStats.healthMap.get(col.id) ?? getCollectionHealth(col);
            return (
              <motion.article
                key={col.id}
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.16,
                  delay: Math.min(idx, 5) * 0.04,
                  ease: "easeOut",
                }}
                onClick={() => router.push(`/collections/${col.id}`)}
                className="group rounded-[22px] border border-hair bg-card shadow-soft p-6 card-hover cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-mute">
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          health.status === "attention"
                            ? "bg-neg"
                            : health.status === "indexing"
                            ? "bg-[var(--warning)] animate-pulse"
                            : "bg-pos"
                        )}
                      />
                      <span
                        className={cn(
                          health.status === "attention"
                            ? "text-neg"
                            : health.status === "indexing"
                            ? "text-[var(--warning)]"
                            : "text-mute"
                        )}
                      >
                        {health.label}
                      </span>
                    </span>
                    <span className="text-[11px] text-faint font-mono-numbers">
                      {formatRelativeTime(col.lastIndexedAt)}
                    </span>
                  </div>

                  <h2 className="mt-4 font-serif-display text-2xl font-normal tracking-[-0.015em] text-ink leading-snug">
                    {col.name}
                  </h2>
                  <p className="text-xs text-mute mt-2 line-clamp-2 leading-relaxed">
                    {col.description}
                  </p>

                  <div className="mt-4">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono-numbers bg-sunk/80 text-mute border border-hair">
                      <Database className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[200px]">
                        {col.activeEmbeddingModel.split("/").pop()}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-hair flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono-numbers text-xs text-mute">
                    <span>{col.documentsCount} docs</span>
                    <span className="text-faint">·</span>
                    <span>{col.chunksCount.toLocaleString()} chunks</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        router.push(`/collections/${col.id}/chat`);
                      }}
                      className="inline-flex h-7 items-center gap-1 px-2.5 rounded-full border border-hair bg-sunk/60 hover:bg-sunk text-[11px] text-ink transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-3 h-3 text-mute" />
                      <span>Ask</span>
                    </button>
                    <ArrowRight className="w-3.5 h-3.5 text-faint group-hover:text-ink group-hover:translate-x-0.5 transition-all" />
                  </div>
                </div>
              </motion.article>
            );
          })}
        </motion.div>
      )}

      {/* ── Accessible Native Create Collection Dialog ──────────── */}
      <dialog
        ref={dialogRef}
        {...({ closedby: "any" } as Record<string, string>)}
        aria-labelledby="create-collection-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-[24px] border border-hair-strong bg-card p-6 sm:p-7 text-ink shadow-lift"
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-hair">
          <div className="flex items-center gap-3">
            <Mascot name="mochi" pose="document" size={44} />
            <div>
              <h1
                id="create-collection-title"
                className="font-serif-display text-2xl font-normal tracking-[-0.015em] text-ink leading-tight"
              >
                New collection
              </h1>
              <p className="text-xs text-mute mt-0.5">
                Bind an embedding index for a set of documents.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsCreateOpen(false)}
            aria-label="Close dialog"
            className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="mt-5 space-y-4">
          <div>
            <label htmlFor="collection-name" className="block text-xs font-medium text-ink mb-1.5">
              Collection name
            </label>
            <input
              id="collection-name"
              type="text"
              required
              autoFocus
              placeholder="e.g. SEC 10-K Filings 2025"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink placeholder:text-faint outline-none focus:border-ink transition-colors"
            />
          </div>

          <div>
            <label htmlFor="collection-desc" className="block text-xs font-medium text-ink mb-1.5">
              Description
            </label>
            <textarea
              id="collection-desc"
              rows={2}
              placeholder="What documents or domain belong here?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink placeholder:text-faint outline-none focus:border-ink resize-none transition-colors"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label htmlFor="collection-embed" className="block text-xs font-medium text-ink">
                Embedding model
              </label>
              <button
                type="button"
                onClick={() => {
                  setIsCreateOpen(false);
                  router.push("/settings?tab=embeddings");
                }}
                className="text-[11px] font-medium text-mute hover:text-ink hover:underline underline-offset-4 cursor-pointer transition-colors"
              >
                Add / configure models →
              </button>
            </div>
            <Select
              id="collection-embed"
              mono
              value={activeEmbeddingSelection}
              onChange={setEmbeddingModel}
              options={embeddingModels.map((m) => ({
                value: m.id,
                label: m.label,
              }))}
            />
            <p className="flex items-center gap-1.5 text-[11px] text-faint mt-2">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>Chunking and dimensions bind to an immutable index.</span>
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-hair">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink text-xs font-medium cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex h-9 items-center px-5 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer transition-opacity hover:opacity-90"
            >
              Create collection
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
