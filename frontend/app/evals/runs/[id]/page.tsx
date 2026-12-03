"use client";

import React, { useState, Suspense } from "react";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../../../lib/store/app-context";
import { MetricValue } from "../../../../components/ui/metric-value";
import { StatusPill } from "../../../../components/ui/status-pill";
import { Portal } from "../../../../components/ui/portal";
import { Mascot } from "../../../../components/ui/mascot";
import { ConfigTags } from "../../../../components/domain/config-tags";
import { ChunkView } from "../../../../components/domain/chunk-view";
import { EvalResult } from "../../../../lib/types";
import { formatDuration, formatCost } from "../../../../lib/format";
import {
  ArrowLeft,
  ArrowRight,
  GitCompare,
  Sparkles,
  CheckCircle2,
  XCircle,
  Filter,
  X,
  Search,
} from "lucide-react";
import { cn } from "../../../../lib/utils";

const ease = [0.22, 1, 0.36, 1] as const;

type FilterMode = "all" | "failed-retrieval" | "low-faithfulness" | "slowest";

function RunDetailContent() {
  const params = useParams();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const runId = params.id as string;
  const { evalRuns, cancelEvalRun } = useApp();

  const run = evalRuns.find((r) => r.id === runId);

  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [selectedResult, setSelectedResult] = useState<EvalResult | null>(null);

  if (!run) {
    return (
      <div className="pt-20 px-6 text-center max-w-md mx-auto">
        <p className="font-serif-display text-3xl text-ink">Evaluation run not found</p>
        <p className="text-xs text-mute mt-2">
          The benchmark run you requested does not exist or may have been removed.
        </p>
        <button
          type="button"
          onClick={() => router.push("/evals")}
          className="mt-6 inline-flex h-10 items-center gap-2 px-5 rounded-full border border-hair-strong bg-card hover:bg-sunk text-xs font-medium text-ink transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to evaluations</span>
        </button>
      </div>
    );
  }

  // Filter logic
  const filteredResults = run.results.filter((res) => {
    if (filterMode === "failed-retrieval") return !res.retrievedHit;
    if (filterMode === "low-faithfulness") return res.faithfulness < 0.8;
    if (filterMode === "slowest") return res.latencyMs > 1500;
    return true;
  });

  const missedCount = run.results.filter((r) => !r.retrievedHit).length;
  const lowFaithfulnessCount = run.results.filter((r) => r.faithfulness < 0.8).length;
  const slowestCount = run.results.filter((r) => r.latencyMs > 1500).length;

  const filterOptions: {
    id: FilterMode;
    label: string;
    count?: number;
    dot?: string;
  }[] = [
    { id: "all", label: "All questions", count: run.results.length },
    { id: "failed-retrieval", label: "Missed retrieval", count: missedCount, dot: "bg-neg" },
    { id: "low-faithfulness", label: "Low faithfulness (<80%)", count: lowFaithfulnessCount, dot: "bg-[var(--warning)]" },
    { id: "slowest", label: "Slowest (>1.5s)", count: slowestCount },
  ];

  const faithfulnessTone = (score: number) => {
    if (score >= 0.85) return "text-pos";
    if (score >= 0.7) return "text-[var(--warning)]";
    return "text-neg";
  };

  return (
    <div className="pt-8 pb-20 px-5 sm:px-10 max-w-6xl mx-auto space-y-8">
      {/* ── Editorial Header ─────────────────────────────────────── */}
      <motion.header
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className="space-y-4 pb-6 border-b border-hair"
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => router.push("/evals")}
            className="inline-flex items-center gap-1.5 text-xs text-mute hover:text-ink transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Evaluations</span>
          </button>
          <span className="text-faint">/</span>
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono-numbers bg-sunk text-mute border border-hair">
            {run.id}
          </span>
          <StatusPill status={run.status} progressPercent={run.progressPercent} />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div className="space-y-3">
            <h1 className="font-serif-display text-4xl sm:text-5xl font-normal tracking-[-0.025em] text-ink leading-[1.02]">
              {run.name}
            </h1>

            <div className="flex items-center gap-2.5 flex-wrap text-xs text-mute">
              <span>
                Test set: <strong className="font-medium text-ink">{run.testSetName}</strong>
              </span>
              <span className="text-faint">·</span>
              <span>
                Judge: <span className="font-mono-numbers text-ink">{run.judgeModel}</span>
              </span>
              <span className="text-faint hidden sm:inline">·</span>
              <ConfigTags config={run.config} />
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {(run.status === "running" || run.status === "queued") && (
              <button
                type="button"
                onClick={() => void cancelEvalRun(run.id)}
                className="inline-flex h-10 items-center gap-2 px-4 rounded-full border border-neg/30 bg-card hover:bg-[var(--negative-subtle)] text-neg text-xs font-medium transition-colors cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Cancel run</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => router.push(`/compare?a=${run.id}`)}
              className="inline-flex h-10 items-center gap-2 px-5 rounded-full bg-ink text-paper text-xs font-medium transition-opacity hover:opacity-90 cursor-pointer"
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>Compare with…</span>
            </button>
          </div>
        </div>
      </motion.header>

      {/* ── Mascot Status Banner ────────────────────────────────── */}
      {run.status === "running" && (
        <div className="rounded-[22px] border border-hair bg-card shadow-soft p-5 flex items-center gap-4">
          <Mascot name="owl" pose="judge" size={56} />
          <div>
            <h2 className="font-medium text-sm text-ink">Evaluation benchmark in progress</h2>
            <p className="text-xs text-mute mt-0.5 leading-relaxed">
              Evaluating test cases against ground-truth anchors and computing automated rubric metrics.
            </p>
          </div>
        </div>
      )}

      {run.status === "completed" && (
        <div className="rounded-[22px] border border-pos/25 bg-card shadow-soft p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Mascot name="retriever" pose="celebrate" size={56} />
            <div>
              <h2 className="font-medium text-sm text-ink">Evaluation completed successfully</h2>
              <p className="text-xs text-mute mt-0.5 leading-relaxed">
                All {run.results.length} questions scored by{" "}
                <span className="font-mono-numbers text-ink">{run.judgeModel}</span>. Faithfulness reached{" "}
                <span className="font-mono-numbers font-medium text-pos">
                  {(run.faithfulness * 100).toFixed(0)}%
                </span>
                .
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ── Single-Surface 6-Metric Strip ───────────────────────── */}
      <section
        aria-label="Run metrics"
        className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-hair">
          <div className="p-5">
            <MetricValue
              label="Recall@k"
              value={`${(run.recallAtK * 100).toFixed(0)}%`}
              tooltip="Proportion of test cases where the ground-truth chunk was successfully retrieved in the top-k."
              subtitle="Deterministic recall"
            />
          </div>
          <div className="p-5">
            <MetricValue
              label="MRR"
              value={run.mrr.toFixed(2)}
              tooltip="Mean Reciprocal Rank of the first relevant chunk in the retrieved candidates."
              subtitle="Rank quality"
            />
          </div>
          <div className="p-5">
            <MetricValue
              label="Faithfulness"
              value={`${(run.faithfulness * 100).toFixed(0)}%`}
              tooltip="LLM-as-judge score assessing whether every generated claim is strictly derived from retrieved context."
              subtitle="Groundedness"
            />
          </div>
          <div className="p-5">
            <MetricValue
              label="Relevance"
              value={`${(run.answerRelevance * 100).toFixed(0)}%`}
              tooltip="Semantic relevance of the generated answer to the original test question."
              subtitle="Answer utility"
            />
          </div>
          <div className="p-5">
            <MetricValue
              label="p95 Latency"
              value={formatDuration(run.p95LatencyMs)}
              tooltip="95th percentile end-to-end response latency across all evaluated queries."
              subtitle="System speed"
            />
          </div>
          <div className="p-5">
            <MetricValue
              label="Token Cost"
              value={formatCost(run.tokenCostUsd)}
              tooltip="Total inference cost incurred for embedding, generation, and judge tokens."
              subtitle="Evaluation spend"
            />
          </div>
        </div>
      </section>

      {/* ── Diagnostic Insight Strip ────────────────────────────── */}
      <div className="rounded-[18px] border border-hair bg-sunk/55 px-5 py-3.5 flex items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <Sparkles className="w-4 h-4 text-ink shrink-0" />
          <p className="text-mute leading-relaxed">
            <strong className="font-medium text-ink">Diagnostic insight:</strong>{" "}
            85% of low-faithfulness questions had their ground-truth chunk retrieved; failures are primarily caused by generation synthesis rather than retrieval recall.
          </p>
        </div>
        <span className="text-[11px] font-mono-numbers text-faint shrink-0 hidden sm:inline">
          Rule-based telemetry
        </span>
      </div>

      {/* ── Filter Pills Toolbar ────────────────────────────────── */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-1.5 text-xs flex-wrap">
          <span className="text-faint inline-flex items-center gap-1.5 mr-1.5 text-[11px]">
            <Filter className="w-3.5 h-3.5" />
            <span>Filter</span>
          </span>
          {filterOptions.map((opt) => {
            const active = filterMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 px-3.5 rounded-full text-xs transition-all cursor-pointer",
                  active
                    ? "bg-ink text-paper font-medium shadow-xs"
                    : "border border-hair bg-card hover:bg-sunk text-mute hover:text-ink"
                )}
              >
                {opt.dot && (
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      active ? "bg-paper" : opt.dot
                    )}
                  />
                )}
                <span>{opt.label}</span>
                {opt.count !== undefined && (
                  <span
                    className={cn(
                      "font-mono-numbers text-[11px]",
                      active ? "text-paper/75" : "text-faint"
                    )}
                  >
                    {opt.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Results Table ───────────────────────────────────────── */}
      <section className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-sunk/45 border-b border-hair text-[11px] font-medium text-mute">
              <tr className="h-10">
                <th className="py-2.5 px-6 font-medium">Question</th>
                <th className="py-2.5 px-4 font-medium text-center w-32">Retrieval hit</th>
                <th className="py-2.5 px-4 font-medium text-right w-28">Faithfulness</th>
                <th className="py-2.5 px-4 font-medium text-right w-28">Relevance</th>
                <th className="py-2.5 px-4 font-medium text-right w-28">Latency</th>
                <th className="py-2.5 px-6 text-right font-medium w-28">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hair">
              {filteredResults.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-6 text-center text-xs text-mute">
                    No questions match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredResults.map((res) => (
                  <tr
                    key={res.id}
                    onClick={() => setSelectedResult(res)}
                    className="hover:bg-sunk/40 transition-colors cursor-pointer group"
                  >
                    <td className="py-4 px-6 font-medium text-[13px] text-ink">
                      <span className="line-clamp-1 group-hover:underline underline-offset-4 decoration-hair-strong">
                        {res.question}
                      </span>
                    </td>

                    <td className="py-4 px-4 text-center">
                      {res.retrievedHit ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--positive-subtle)] text-pos font-mono-numbers text-[11px] font-medium">
                          <CheckCircle2 className="w-3 h-3" /> Hit
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--negative-subtle)] text-neg font-mono-numbers text-[11px] font-medium">
                          <XCircle className="w-3 h-3" /> Miss
                        </span>
                      )}
                    </td>

                    <td className="py-4 px-4 text-right font-mono-numbers font-semibold tabular-nums">
                      <span className={faithfulnessTone(res.faithfulness)}>
                        {(res.faithfulness * 100).toFixed(0)}%
                      </span>
                    </td>

                    <td className="py-4 px-4 text-right font-mono-numbers text-ink tabular-nums">
                      {(res.relevance * 100).toFixed(0)}%
                    </td>

                    <td className="py-4 px-4 text-right font-mono-numbers text-mute tabular-nums">
                      {formatDuration(res.latencyMs)}
                    </td>

                    <td className="py-4 px-6 text-right">
                      <span className="inline-flex h-8 items-center gap-1 px-3 rounded-full border border-hair bg-card group-hover:border-hair-strong group-hover:bg-sunk text-[11px] font-medium text-ink transition-colors">
                        <span>Inspect</span>
                        <ArrowRight className="w-3 h-3 text-faint group-hover:text-ink group-hover:translate-x-0.5 transition-all" />
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Floating Editorial Side Sheet: Per-Question Inspect ─── */}
      <Portal>
        <AnimatePresence>
          {selectedResult && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="inspect-question-title"
              className="fixed inset-0 z-50 flex justify-end p-2.5 sm:p-4"
            >
              <motion.div
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]"
                onClick={() => setSelectedResult(null)}
              />

              <motion.aside
                initial={reduceMotion ? false : { x: 48, opacity: 0, scale: 0.985 }}
                animate={{ x: 0, opacity: 1, scale: 1 }}
                exit={reduceMotion ? undefined : { x: 36, opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.24, ease }}
                className="relative w-full max-w-2xl h-full rounded-[28px] bg-card border border-hair-strong shadow-lift z-10 flex flex-col overflow-hidden"
              >
                {/* Header */}
                <div className="px-7 pt-6 pb-5 border-b border-hair flex items-start justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="grid size-11 place-items-center rounded-[14px] bg-ink text-paper shadow-soft shrink-0">
                      <Search className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h2
                        id="inspect-question-title"
                        className="font-serif-display text-3xl font-normal tracking-[-0.02em] text-ink leading-none"
                      >
                        Question inspection
                      </h2>
                      <div className="flex items-center gap-2 mt-2 flex-wrap text-[11px] font-mono-numbers text-mute">
                        {selectedResult.retrievedHit ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--positive-subtle)] text-pos font-medium">
                            <CheckCircle2 className="w-3 h-3" /> Retrieval hit
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--negative-subtle)] text-neg font-medium">
                            <XCircle className="w-3 h-3" /> Retrieval miss
                          </span>
                        )}
                        <span className="text-faint">·</span>
                        <span>{formatDuration(selectedResult.latencyMs)}</span>
                        <span className="text-faint">·</span>
                        <span>{selectedResult.retrievedChunks.length} chunks</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedResult(null)}
                    aria-label="Close inspection sheet"
                    className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Body */}
                <div className="px-7 py-6 flex-1 overflow-y-auto space-y-5 text-xs">
                  {/* Question & Ground Truth */}
                  <div className="p-5 rounded-[18px] bg-sunk/60 border border-hair space-y-3">
                    <div>
                      <span className="text-[11px] text-mute block mb-1">Test question</span>
                      <p className="font-medium text-sm text-ink leading-snug">
                        {selectedResult.question}
                      </p>
                    </div>
                    <div className="pt-3 border-t border-hair">
                      <span className="text-[11px] text-mute block mb-1">
                        Ground truth reference
                      </span>
                      <p className="text-xs text-mute leading-relaxed">
                        {selectedResult.expectedAnswer}
                      </p>
                    </div>
                  </div>

                  {/* Pipeline Generated Answer */}
                  <div className="p-5 rounded-[18px] bg-card border border-hair space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-ink">
                        Pipeline generated answer
                      </span>
                      <span className="font-mono-numbers text-[11px] text-faint">
                        {formatDuration(selectedResult.latencyMs)}
                      </span>
                    </div>
                    <p className="text-[13px] leading-relaxed text-ink">
                      {selectedResult.generatedAnswer}
                    </p>
                  </div>

                  {/* LLM-as-Judge Evaluation */}
                  <div className="p-5 rounded-[18px] bg-sunk/60 border border-hair space-y-3">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <span className="text-[11px] text-mute">
                        Judge evaluation ·{" "}
                        <span className="font-mono-numbers text-ink">{run.judgeModel}</span>
                      </span>
                      <div className="flex items-center gap-2 font-mono-numbers text-[11px]">
                        <span className="px-2.5 py-0.5 rounded-full bg-card border border-hair text-mute">
                          Faithfulness{" "}
                          <strong className={faithfulnessTone(selectedResult.faithfulness)}>
                            {(selectedResult.faithfulness * 100).toFixed(0)}%
                          </strong>
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-card border border-hair text-mute">
                          Relevance{" "}
                          <strong className="text-ink">
                            {(selectedResult.relevance * 100).toFixed(0)}%
                          </strong>
                        </span>
                      </div>
                    </div>
                    <p className="text-xs leading-relaxed text-mute">
                      {selectedResult.judgeReasoning}
                    </p>
                  </div>

                  {/* Retrieved Chunks */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-ink">
                        Retrieved chunks in context
                      </span>
                      <span className="text-[11px] font-mono-numbers text-faint">
                        {selectedResult.retrievedChunks.length} candidates
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {selectedResult.retrievedChunks.map((chunk, i) => (
                        <ChunkView key={chunk.id} chunk={chunk} citationIndex={i + 1} />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="px-7 py-4 border-t border-hair bg-sunk/40 flex justify-end shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedResult(null)}
                    className="inline-flex h-9 items-center px-5 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity"
                  >
                    Close inspection
                  </button>
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>
      </Portal>
    </div>
  );
}

export default function RunDetailPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-mute">Loading evaluation run…</div>}>
      <RunDetailContent />
    </Suspense>
  );
}
