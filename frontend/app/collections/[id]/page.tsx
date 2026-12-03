"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../../lib/store/app-context";
import { StatusPill } from "../../../components/ui/status-pill";
import { Mascot } from "../../../components/ui/mascot";
import { Portal } from "../../../components/ui/portal";
import { Select } from "../../../components/ui/select";
import { buildProviderModels } from "../../../lib/models";
import { formatRelativeTime } from "../../../lib/format";
import {
  AlertTriangle,
  ArrowLeft,
  Database,
  FileText,
  Info,
  MessageSquare,
  RotateCcw,
  Settings as SettingsIcon,
  UploadCloud,
  X,
} from "lucide-react";
import { cn } from "../../../lib/utils";
import { DocumentItem } from "../../../lib/types";

function CollectionDetailContent() {
  const params = useParams();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const {
    collections,
    providers,
    addDocument,
    retryDocument,
    deleteCollection,
    createCollectionIndex,
  } = useApp();

  const collectionId = params.id as string;
  const collection = collections.find((c) => c.id === collectionId);

  const [activeTab, setActiveTab] = useState<"documents" | "indexes" | "settings">("documents");
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFailedDoc, setSelectedFailedDoc] = useState<DocumentItem | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isCreatingIndex, setIsCreatingIndex] = useState(false);
  const [newIndexModel, setNewIndexModel] = useState("local/grounded-local-384");
  const [newIndexChunkSize, setNewIndexChunkSize] = useState(512);
  const [newIndexOverlap, setNewIndexOverlap] = useState(64);

  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (deleteConfirmOpen && !dialog.open) dialog.showModal();
    else if (!deleteConfirmOpen && dialog.open) dialog.close();
  }, [deleteConfirmOpen]);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    const onClose = () => setDeleteConfirmOpen(false);
    dialog.addEventListener("close", onClose);
    return () => dialog.removeEventListener("close", onClose);
  }, []);

  const embeddingOptions = useMemo(() => {
    const providerModels = buildProviderModels(providers)
      .filter((m) => m.capabilities.includes("embedding"))
      .map((m) => ({
        value: m.id,
        label: `${m.providerName} · ${m.modelName}`,
      }));
    return [
      ...providerModels,
      {
        value: "local/grounded-local-384",
        label: "Builtin Local · grounded-local-384 (384d, zero-key)",
      },
    ];
  }, [providers]);

  const docStats = useMemo(() => {
    if (!collection) return { ready: 0, processing: 0, failed: 0 };
    let ready = 0;
    let processing = 0;
    let failed = 0;
    for (const d of collection.documents) {
      if (d.status === "ready") ready += 1;
      else if (d.status === "processing" || d.status === "queued") processing += 1;
      else if (d.status === "failed") failed += 1;
    }
    return { ready, processing, failed };
  }, [collection]);

  if (!collection) {
    return (
      <div className="pt-20 pb-24 px-6 max-w-lg mx-auto text-center flex flex-col items-center">
        <Mascot name="mochi" pose="confused" size={88} className="mb-4" />
        <h1 className="font-serif-display text-3xl text-ink tracking-[-0.02em]">
          Collection not found
        </h1>
        <p className="text-sm text-mute mt-2">
          The requested collection does not exist or was removed from this workspace.
        </p>
        <button
          type="button"
          onClick={() => router.push("/collections")}
          className="mt-6 inline-flex h-10 items-center gap-2 px-5 rounded-full border border-hair-strong bg-card hover:bg-sunk text-xs font-medium text-ink transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to collections</span>
        </button>
      </div>
    );
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      Array.from(e.target.files).forEach((file) => {
        addDocument(collection.id, file);
      });
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files) {
      Array.from(e.dataTransfer.files).forEach((file) => {
        addDocument(collection.id, file);
      });
    }
  };

  const handleDeleteCollection = async () => {
    await deleteCollection(collection.id);
    setDeleteConfirmOpen(false);
    router.push("/collections");
  };

  const tabs: { id: "documents" | "indexes" | "settings"; label: string; count?: number; icon: typeof FileText }[] = [
    { id: "documents", label: "Documents", count: collection.documents.length, icon: FileText },
    { id: "indexes", label: "Indexes", count: collection.indexes.length, icon: Database },
    { id: "settings", label: "Settings", icon: SettingsIcon },
  ];

  return (
    <div className="pt-8 pb-20 px-5 sm:px-10 max-w-6xl mx-auto space-y-8">
      {/* ── Editorial Header ─────────────────────────────────────── */}
      <motion.header
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className="space-y-4 pb-6 border-b border-hair"
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => router.push("/collections")}
            className="inline-flex items-center gap-1.5 text-xs text-mute hover:text-ink transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Collections</span>
          </button>
          <span className="text-faint">/</span>
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono-numbers bg-sunk text-mute border border-hair">
            {collection.id}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div>
            <h1 className="font-serif-display text-4xl sm:text-5xl font-normal tracking-[-0.025em] text-ink leading-[1.02]">
              {collection.name}
            </h1>
            <p className="text-sm text-mute mt-3 max-w-2xl leading-relaxed">
              {collection.description}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => router.push(`/collections/${collection.id}/chat`)}
              className="inline-flex h-10 items-center gap-2 px-5 rounded-full bg-ink text-paper text-xs font-medium transition-opacity hover:opacity-90 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Open Grounded Chat</span>
            </button>
          </div>
        </div>
      </motion.header>

      {/* ── Single-Surface Corpus Summary Strip ─────────────────── */}
      <section
        aria-label="Collection summary"
        className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-hair">
          <div className="px-6 py-4 border-r lg:border-r-0 border-hair">
            <p className="text-xs text-mute">Documents</p>
            <p className="mt-1 text-2xl text-ink font-mono-numbers">{collection.documentsCount}</p>
            <p className="mt-1 text-[11px] text-faint">
              {docStats.ready} ready
              {docStats.processing > 0 ? ` · ${docStats.processing} indexing` : ""}
              {docStats.failed > 0 ? ` · ${docStats.failed} failed` : ""}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-mute">Indexed chunks</p>
            <p className="mt-1 text-2xl text-ink font-mono-numbers">
              {collection.chunksCount.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-faint">
              Across {collection.indexes.length} immutable {collection.indexes.length === 1 ? "index" : "indexes"}
            </p>
          </div>
          <div className="px-6 py-4 border-r lg:border-r-0 border-hair">
            <p className="text-xs text-mute">Active embedding</p>
            <p className="mt-1.5 text-xs text-ink font-mono-numbers truncate">
              {collection.activeEmbeddingModel}
            </p>
            <p className="mt-1.5 text-[11px] text-faint">Bound vector space</p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-mute">Last indexed</p>
            <p className="mt-1 text-lg text-ink font-mono-numbers">
              {formatRelativeTime(collection.lastIndexedAt)}
            </p>
            <p className="mt-1 text-[11px] text-faint">Hybrid pgvector + FTS</p>
          </div>
        </div>
      </section>

      {/* ── Editorial Pill Tabs ─────────────────────────────────── */}
      <div className="flex items-center gap-2 border-b border-hair pb-3" role="tablist" aria-label="Collection sections">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex h-9 items-center gap-2 px-4 rounded-full text-xs transition-colors cursor-pointer border",
                isActive
                  ? "bg-ink text-paper border-ink font-medium"
                  : "bg-card text-mute border-hair hover:border-hair-strong hover:text-ink"
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={cn(
                    "font-mono-numbers text-[11px]",
                    isActive ? "text-paper/75" : "text-faint"
                  )}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ── Tab: Documents ──────────────────────────────────────── */}
      {activeTab === "documents" && (
        <div className="space-y-6">
          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={cn(
              "relative flex flex-col items-center justify-center p-8 rounded-[22px] border border-dashed transition-all",
              isDragging
                ? "border-ink bg-sunk"
                : "border-hair-strong bg-sunk/35 hover:bg-sunk/65"
            )}
          >
            <input
              type="file"
              multiple
              accept=".pdf,.docx,.md,.txt"
              onChange={handleFileUpload}
              aria-label="Upload documents to collection"
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
            <div className="grid size-11 place-items-center rounded-full border border-hair bg-card shadow-soft mb-3 text-ink">
              <UploadCloud className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-ink text-center">
              Drop files here to ingest, or <span className="underline underline-offset-4">browse files</span>
            </p>
            <p className="text-xs text-mute mt-1.5 text-center max-w-md">
              Chunking and embedding run asynchronously in the background worker.
            </p>
            <div className="flex items-center gap-1.5 mt-4 font-mono-numbers text-[10px] text-faint">
              {["PDF", "DOCX", "MD", "TXT"].map((ext) => (
                <span key={ext} className="px-2 py-0.5 rounded-full border border-hair bg-card">
                  {ext}
                </span>
              ))}
            </div>
          </div>

          {/* Documents Table */}
          <div className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden">
            <div tabIndex={0} role="region" aria-label="Collection documents" className="overflow-x-auto outline-none">
              <table className="w-full min-w-[680px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-hair bg-sunk/40 text-xs text-mute">
                    <th scope="col" className="py-3.5 px-6 font-medium">Document</th>
                    <th scope="col" className="py-3.5 px-4 font-medium">Type</th>
                    <th scope="col" className="py-3.5 px-4 font-medium text-right">Size</th>
                    <th scope="col" className="py-3.5 px-4 font-medium text-right">Pages</th>
                    <th scope="col" className="py-3.5 px-4 font-medium text-right">Chunks</th>
                    <th scope="col" className="py-3.5 px-4 font-medium">Status</th>
                    <th scope="col" className="py-3.5 px-6 font-medium text-right">Added</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hair">
                  {collection.documents.map((doc) => (
                    <tr
                      key={doc.id}
                      className={cn(
                        "transition-colors hover:bg-sunk/45",
                        doc.status === "failed" && "bg-[var(--negative-subtle)]/40"
                      )}
                    >
                      <td className="py-3.5 px-6">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText className="w-4 h-4 text-faint shrink-0" />
                          <div className="min-w-0">
                            <span className="font-medium text-xs sm:text-[13px] text-ink truncate block max-w-xs">
                              {doc.name}
                            </span>
                            {doc.status === "processing" && doc.progressPercent !== undefined && (
                              <div className="mt-1.5 h-1 w-32 overflow-hidden rounded-full bg-sunk">
                                <div
                                  className="h-full rounded-full bg-ink transition-all duration-300"
                                  style={{ width: `${doc.progressPercent}%` }}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-mono-numbers bg-sunk text-mute border border-hair">
                          {doc.type}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-numbers text-xs text-mute">
                        {(doc.sizeBytes / 1024).toFixed(0)} KB
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-numbers text-xs text-mute">
                        {doc.pages}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-numbers text-xs font-medium text-ink">
                        {doc.chunksCount > 0 ? doc.chunksCount.toLocaleString() : "—"}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusPill
                          status={doc.status}
                          progressPercent={doc.progressPercent}
                          onClick={
                            doc.status === "failed"
                              ? () => setSelectedFailedDoc(doc)
                              : undefined
                          }
                        />
                      </td>
                      <td className="py-3.5 px-6 text-right font-mono-numbers text-xs text-mute whitespace-nowrap">
                        {formatRelativeTime(doc.addedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: Indexes ────────────────────────────────────────── */}
      {activeTab === "indexes" && (
        <div className="space-y-6">
          <div className="rounded-[18px] border border-hair bg-sunk/50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="flex items-start gap-3">
              <Info className="w-4 h-4 text-ink shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium text-ink">Indexes are immutable</p>
                <p className="text-mute leading-relaxed">
                  Chunk sizes, overlaps, and embedding models define the vector space. Any change creates a new index so A/B evaluation comparisons remain apples-to-apples.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsCreatingIndex((prev) => !prev)}
              className="inline-flex h-9 items-center px-4 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity shrink-0 self-start sm:self-auto"
            >
              {isCreatingIndex ? "Cancel" : "Bind new index"}
            </button>
          </div>

          {isCreatingIndex && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await createCollectionIndex(collection.id, {
                  name: `${newIndexModel.split("/").pop()} ${newIndexChunkSize}/${newIndexOverlap}`,
                  chunkSize: newIndexChunkSize,
                  chunkOverlap: newIndexOverlap,
                  embeddingModel: newIndexModel,
                  setAsDefault: true,
                });
                setIsCreatingIndex(false);
              }}
              className="rounded-[22px] border border-hair-strong bg-card shadow-soft p-6 grid grid-cols-1 sm:grid-cols-4 gap-4 items-end text-xs"
            >
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="new-index-embed" className="block font-medium text-ink">
                    Embedding model
                  </label>
                  <button
                    type="button"
                    onClick={() => router.push("/settings?tab=embeddings")}
                    className="text-[11px] font-medium text-mute hover:text-ink hover:underline underline-offset-4 cursor-pointer transition-colors"
                  >
                    Add / configure models →
                  </button>
                </div>
                <Select
                  id="new-index-embed"
                  mono
                  value={newIndexModel}
                  onChange={setNewIndexModel}
                  options={embeddingOptions}
                />
              </div>
              <div>
                <label htmlFor="new-index-size" className="block font-medium text-ink mb-1.5">
                  Chunk size
                </label>
                <input
                  id="new-index-size"
                  type="number"
                  min={64}
                  max={4096}
                  value={newIndexChunkSize}
                  onChange={(e) => setNewIndexChunkSize(parseInt(e.target.value, 10) || 512)}
                  className="w-full h-10 px-3 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink font-mono-numbers outline-none focus:border-ink"
                />
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label htmlFor="new-index-overlap" className="block font-medium text-ink mb-1.5">
                    Overlap
                  </label>
                  <input
                    id="new-index-overlap"
                    type="number"
                    min={0}
                    max={1024}
                    value={newIndexOverlap}
                    onChange={(e) => setNewIndexOverlap(parseInt(e.target.value, 10) || 0)}
                    className="w-full h-10 px-3 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink font-mono-numbers outline-none focus:border-ink"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex h-10 items-center px-4 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity shrink-0"
                >
                  Create & activate
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {collection.indexes.map((idx) => (
              <div
                key={idx.id}
                className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden"
              >
                <div className="flex items-center justify-between px-6 py-4 border-b border-hair">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Database className="w-4 h-4 text-mute shrink-0" />
                    <span className="font-medium text-sm text-ink truncate">{idx.name}</span>
                  </div>
                  {idx.isDefault && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--positive-subtle)] text-pos shrink-0">
                      <span className="size-1.5 rounded-full bg-pos" />
                      Active
                    </span>
                  )}
                </div>

                {/* Single-surface hairline 2x2 grid (no cards-inside-cards) */}
                <div className="grid grid-cols-2 divide-y divide-hair">
                  <div className="px-6 py-4 border-r border-hair">
                    <span className="text-[11px] text-mute block">Embedding model</span>
                    <span className="text-xs text-ink font-mono-numbers truncate block mt-1">
                      {idx.embeddingModel}
                    </span>
                  </div>
                  <div className="px-6 py-4">
                    <span className="text-[11px] text-mute block">Vector dimension</span>
                    <span className="text-xs text-ink font-mono-numbers block mt-1">
                      {idx.dimension} dims
                    </span>
                  </div>
                  <div className="px-6 py-4 border-r border-hair">
                    <span className="text-[11px] text-mute block">Chunking</span>
                    <span className="text-xs text-ink font-mono-numbers block mt-1">
                      {idx.chunkSize} / {idx.chunkOverlap} tokens
                    </span>
                  </div>
                  <div className="px-6 py-4">
                    <span className="text-[11px] text-mute block">Indexed chunks</span>
                    <span className="text-xs text-ink font-mono-numbers block mt-1">
                      {idx.chunkCount.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Tab: Settings ───────────────────────────────────────── */}
      {activeTab === "settings" && (
        <div className="max-w-xl space-y-6">
          <div className="rounded-[22px] border border-hair bg-card shadow-soft p-6 space-y-4">
            <div>
              <h2 className="font-serif-display text-2xl font-normal text-ink">
                Collection properties
              </h2>
              <p className="text-xs text-mute mt-1">
                Metadata describing this knowledge base.
              </p>
            </div>
            <div>
              <label htmlFor="detail-col-name" className="block text-xs font-medium text-ink mb-1.5">
                Name
              </label>
              <input
                id="detail-col-name"
                type="text"
                defaultValue={collection.name}
                className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink outline-none focus:border-ink transition-colors"
              />
            </div>
            <div>
              <label htmlFor="detail-col-desc" className="block text-xs font-medium text-ink mb-1.5">
                Description
              </label>
              <textarea
                id="detail-col-desc"
                rows={3}
                defaultValue={collection.description}
                className="w-full px-3.5 py-2.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink resize-none outline-none focus:border-ink transition-colors"
              />
            </div>
          </div>

          <div className="rounded-[22px] border border-neg/30 bg-[var(--negative-subtle)]/40 p-6 space-y-3">
            <h2 className="font-serif-display text-2xl font-normal text-neg">
              Danger zone
            </h2>
            <p className="text-xs text-mute leading-relaxed">
              Deleting this collection will permanently purge {collection.documents.length} documents and{" "}
              {collection.chunksCount.toLocaleString()} vector chunks.
            </p>
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(true)}
              className="inline-flex h-9 items-center px-4 rounded-full bg-neg text-white text-xs font-medium cursor-pointer transition-opacity hover:opacity-90"
            >
              Delete collection
            </button>
          </div>
        </div>
      )}

      {/* ── Failed Document Drawer (Sheet) ──────────────────────── */}
      {selectedFailedDoc && (
        <Portal>
          <div className="fixed inset-0 z-50 flex justify-end p-2.5 sm:p-4 animate-in fade-in duration-150">
            <div
              className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]"
              onClick={() => setSelectedFailedDoc(null)}
            />

            <div className="relative w-full max-w-md rounded-[24px] bg-card border border-hair-strong shadow-lift h-full flex flex-col z-10 text-xs overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-hair">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-neg" />
                <span className="font-medium text-sm text-ink">
                  Ingestion failure
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFailedDoc(null)}
                aria-label="Close drawer"
                className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 flex-1 overflow-y-auto space-y-5">
              <div>
                <span className="text-[11px] text-mute block">Document</span>
                <p className="font-mono-numbers text-xs text-ink mt-1">
                  {selectedFailedDoc.name}
                </p>
              </div>

              <div>
                <span className="text-[11px] text-mute block">Error summary</span>
                <p className="font-mono-numbers text-xs text-neg font-medium mt-1">
                  {selectedFailedDoc.errorMessage?.split("\n")[0] || "Ingestion worker error"}
                </p>
              </div>

              <div>
                <span className="text-[11px] text-mute block">Worker traceback</span>
                <pre className="p-4 rounded-[14px] bg-sunk border border-hair text-[11px] font-mono-numbers text-neg whitespace-pre-wrap leading-relaxed mt-1.5 overflow-x-auto">
                  {selectedFailedDoc.errorMessage || "Unknown ingestion exception."}
                </pre>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-hair bg-sunk/50 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedFailedDoc(null)}
                className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink font-medium cursor-pointer transition-colors"
              >
                Close
              </button>
              {selectedFailedDoc.errorMessage?.includes("No configured provider found matching") && (
                <button
                  type="button"
                  onClick={async () => {
                    await createCollectionIndex(collection.id, {
                      name: "grounded-local-384 512/64",
                      chunkSize: 512,
                      chunkOverlap: 64,
                      embeddingModel: "local/grounded-local-384",
                      setAsDefault: true,
                    });
                    await retryDocument(collection.id, selectedFailedDoc.id);
                    setSelectedFailedDoc(null);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink font-medium cursor-pointer transition-colors"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Use Builtin Local &amp; retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void retryDocument(collection.id, selectedFailedDoc.id);
                  setSelectedFailedDoc(null);
                }}
                className="inline-flex h-9 items-center gap-1.5 px-4 rounded-full bg-ink text-paper font-medium cursor-pointer hover:opacity-90 transition-opacity"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry ingestion</span>
              </button>
            </div>
          </div>
        </div>
        </Portal>
      )}

      {/* ── Accessible Native Delete Confirmation Dialog ────────── */}
      <dialog
        ref={deleteDialogRef}
        {...({ closedby: "any" } as Record<string, string>)}
        aria-labelledby="delete-collection-title"
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-[24px] border border-hair-strong bg-card p-6 text-ink shadow-lift space-y-4"
      >
        <h1 id="delete-collection-title" className="font-serif-display text-2xl font-normal text-ink">
          Delete collection?
        </h1>
        <p className="text-xs text-mute leading-relaxed">
          Are you sure you want to delete <strong className="text-ink font-medium">{collection.name}</strong>? This removes {collection.documents.length} documents and {collection.chunksCount.toLocaleString()} vector chunks.
        </p>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            autoFocus
            onClick={() => setDeleteConfirmOpen(false)}
            className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink text-xs font-medium cursor-pointer transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDeleteCollection}
            className="inline-flex h-9 items-center px-4 rounded-full bg-neg text-white text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity"
          >
            Delete forever
          </button>
        </div>
      </dialog>
    </div>
  );
}

export default function CollectionDetailPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-mute">Loading collection…</div>}>
      <CollectionDetailContent />
    </Suspense>
  );
}
