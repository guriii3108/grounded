"use client";

import React, { useState, useMemo, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../lib/store/app-context";
import { ConfigDiff } from "../../components/domain/config-diff";
import { DeltaBar } from "../../components/ui/delta-bar";
import { Portal } from "../../components/ui/portal";
import { Select } from "../../components/ui/select";
import { formatDuration, formatCost } from "../../lib/format";
import { EvalResult } from "../../lib/types";
import {
  Copy,
  Check,
  AlertTriangle,
  X,
  ArrowRight,
  ArrowLeftRight,
  GitCompare,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { cn } from "../../lib/utils";

const ease = [0.22, 1, 0.36, 1] as const;

type FilterType = "all" | "regressions" | "improvements";

function CompareContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reduceMotion = useReducedMotion();
  const { evalRuns } = useApp();

  const runAId = searchParams.get("a") || evalRuns[0]?.id || "";
  const runBId = searchParams.get("b") || evalRuns[1]?.id || "";

  const runA = evalRuns.find((r) => r.id === runAId) || evalRuns[0];
  const runB = evalRuns.find((r) => r.id === runBId) || evalRuns[1];

  const [filterChangedOnly, setFilterChangedOnly] = useState(false);
  const [filterType, setFilterType] = useState<FilterType>("all");
  const [selectedPair, setSelectedPair] = useState<{ resA: EvalResult; resB: EvalResult } | null>(null);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);

  // Match results between runA and runB by questionId or question text
  const pairedResults = useMemo(() => {
    if (!runA || !runB) return [];

    const pairs: {
      questionId: string;
      question: string;
      resA: EvalResult;
      resB: EvalResult;
      deltaFaithfulness: number;
      deltaRelevance: number;
      deltaLatencyMs: number;
    }[] = [];

    runA.results.forEach((resA) => {
      const resB = runB.results.find(
        (b) => b.questionId === resA.questionId || b.question === resA.question
      );
      if (resB) {
        const deltaFaith = resB.faithfulness - resA.faithfulness;
        const deltaRel = resB.relevance - resA.relevance;
        const deltaLat = resB.latencyMs - resA.latencyMs;
        pairs.push({
          questionId: resA.questionId,
          question: resA.question,
          resA,
          resB,
          deltaFaithfulness: deltaFaith,
          deltaRelevance: deltaRel,
          deltaLatencyMs: deltaLat,
        });
      }
    });

    return pairs.sort((a, b) => a.deltaFaithfulness - b.deltaFaithfulness);
  }, [runA, runB]);

  // Apply filters
  const filteredPairs = useMemo(() => {
    return pairedResults.filter((pair) => {
      if (filterChangedOnly && Math.abs(pair.deltaFaithfulness) < 0.01) {
        return false;
      }
      if (filterType === "regressions" && pair.deltaFaithfulness >= -0.01) {
        return false;
      }
      if (filterType === "improvements" && pair.deltaFaithfulness <= 0.01) {
        return false;
      }
      return true;
    });
  }, [pairedResults, filterChangedOnly, filterType]);

  const counts = useMemo(() => {
    const regressions = pairedResults.filter((p) => p.deltaFaithfulness < -0.01).length;
    const improvements = pairedResults.filter((p) => p.deltaFaithfulness > 0.01).length;
    return {
      all: pairedResults.length,
      regressions,
      improvements,
    };
  }, [pairedResults]);

  // Aggregate deltas
  const deltaRecall = runB && runA ? runB.recallAtK - runA.recallAtK : 0;
  const deltaFaith = runB && runA ? runB.faithfulness - runA.faithfulness : 0;
  const deltaLatency = runB && runA ? runB.p95LatencyMs - runA.p95LatencyMs : 0;
  const deltaCost = runB && runA ? runB.tokenCostUsd - runA.tokenCostUsd : 0;
  const deltaMRR = runB && runA ? runB.mrr - runA.mrr : 0;

  const differentTestSets = runA?.testSetId !== runB?.testSetId;
  const differentJudges = runA?.judgeModel !== runB?.judgeModel;

  const runOptions = useMemo(
    () =>
      evalRuns.map((r) => ({
        value: r.id,
        label: r.name,
        hint: `${r.testSetName} · ${r.config.retrieval_mode}`,
      })),
    [evalRuns]
  );

  const copyMarkdownSummary = () => {
    if (!runA || !runB) return;
    const md = `### Grounded A/B Pipeline Evaluation
| Metric | Run A (${runA.config.chat_model.split("/")[1]}) | Run B (${runB.config.chat_model.split("/")[1]}) | Delta |
| :--- | :--- | :--- | :--- |
| **Recall@k** | ${(runA.recallAtK * 100).toFixed(0)}% | ${(runB.recallAtK * 100).toFixed(0)}% | ${deltaRecall >= 0 ? "+" : ""}${(deltaRecall * 100).toFixed(0)}% |
| **Faithfulness** | ${(runA.faithfulness * 100).toFixed(0)}% | ${(runB.faithfulness * 100).toFixed(0)}% | ${deltaFaith >= 0 ? "+" : ""}${(deltaFaith * 100).toFixed(0)}% |
| **p95 Latency** | ${formatDuration(runA.p95LatencyMs)} | ${formatDuration(runB.p95LatencyMs)} | ${deltaLatency <= 0 ? "faster" : "slower"} (${formatDuration(Math.abs(deltaLatency))}) |
| **Token Cost** | ${formatCost(runA.tokenCostUsd)} | ${formatCost(runB.tokenCostUsd)} | ${formatCost(deltaCost)} |
`;
    navigator.clipboard.writeText(md);
    setCopiedMarkdown(true);
    setTimeout(() => setCopiedMarkdown(false), 2500);
  };

  const handleSelectRunA = (id: string) => {
    router.push(`/compare?a=${id}&b=${runB?.id || runBId}`);
  };

  const handleSelectRunB = (id: string) => {
    router.push(`/compare?a=${runA?.id || runAId}&b=${id}`);
  };

  const handleSwapRuns = () => {
    if (!runA || !runB) return;
    router.push(`/compare?a=${runB.id}&b=${runA.id}`);
  };

  if (!runA || !runB) {
    return (
      <div className="pt-20 px-6 text-center max-w-md mx-auto">
        <p className="font-serif-display text-3xl text-ink">Not enough runs to compare</p>
        <p className="text-xs text-mute mt-2">
          Create at least two evaluation runs to compare pipeline metrics side by side.
        </p>
      </div>
    );
  }

  const filterButtons: { id: FilterType; label: string; count: number; dot?: string }[] = [
    { id: "all", label: "All paired", count: counts.all },
    { id: "regressions", label: "Regressions (A > B)", count: counts.regressions, dot: "bg-neg" },
    { id: "improvements", label: "Improvements (B > A)", count: counts.improvements, dot: "bg-pos" },
  ];

  return (
    <div className="pt-10 pb-20 px-5 sm:px-10 max-w-6xl mx-auto space-y-8">
      {/* ── Editorial Page Header ───────────────────────────────── */}
      <motion.header
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className="flex flex-col gap-6 pb-6 border-b border-hair"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div>
            <p className="flex items-center gap-2 text-xs text-mute">
              <span className="size-1.5 rounded-full bg-pos" />
              <span>Side-by-side benchmark · {pairedResults.length} paired questions</span>
            </p>
            <h1 className="mt-2 font-serif-display text-4xl sm:text-5xl font-normal tracking-[-0.025em] text-ink leading-none">
              Compare runs
            </h1>
            <p className="text-sm text-mute mt-3 max-w-xl leading-relaxed">
              Compare two experimental runs side-by-side to verify quality gains, latency shifts, and regressions.
            </p>
          </div>

          <button
            type="button"
            onClick={copyMarkdownSummary}
            className="inline-flex h-10 items-center gap-2 px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-xs font-medium text-ink transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
          >
            {copiedMarkdown ? (
              <Check className="w-3.5 h-3.5 text-pos" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-mute" />
            )}
            <span>{copiedMarkdown ? "Copied markdown" : "Copy markdown summary"}</span>
          </button>
        </div>

        {/* Modern Run Selector Strip */}
        <div className="flex flex-wrap items-center gap-2.5">
          <Select
            ariaLabel="Select Run A"
            variant="pill"
            prefix="A"
            mono
            value={runA.id}
            onChange={handleSelectRunA}
            options={runOptions}
            className="max-w-full sm:max-w-[270px]"
          />

          <button
            type="button"
            onClick={handleSwapRuns}
            title="Swap Run A and Run B"
            aria-label="Swap Run A and Run B"
            className="grid size-9 place-items-center rounded-full border border-hair bg-card hover:border-hair-strong hover:bg-sunk text-faint hover:text-ink transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>

          <Select
            ariaLabel="Select Run B"
            variant="pill"
            prefix="B"
            mono
            value={runB.id}
            onChange={handleSelectRunB}
            options={runOptions}
            className="max-w-full sm:max-w-[270px]"
          />
        </div>
      </motion.header>

      {/* Warning when test sets or judges differ */}
      {(differentTestSets || differentJudges) && (
        <div className="rounded-[18px] border border-[var(--warning)]/30 bg-[var(--warning-subtle)] px-5 py-3.5 text-xs text-ink flex items-center gap-3">
          <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0" />
          <span>
            {differentTestSets
              ? "Warning: Run A and Run B evaluated different benchmark test sets. Scores are not strictly comparable."
              : "Notice: Evaluated using different LLM judges. Relative score calibration may differ."}
          </span>
        </div>
      )}

      {/* 1. Config Diff (preserved compact inline diff inside clean card) */}
      <section
        aria-label="Configuration differences"
        className="rounded-[22px] border border-hair bg-card shadow-soft px-6 py-5"
      >
        <ConfigDiff configA={runA.config} configB={runB.config} />
      </section>

      {/* 2. Aggregate Metric Deltas: preserved 5-column strip with clean editorial frame */}
      <section
        aria-label="Aggregate metric deltas"
        className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden"
      >
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-hair">
          {/* Recall */}
          <div className="p-5 space-y-1">
            <span className="text-xs text-mute block">Recall@k</span>
            <div className="flex items-baseline gap-2 font-mono-numbers">
              <span className="text-xs text-faint">
                {(runA.recallAtK * 100).toFixed(0)}%
              </span>
              <span className="text-xs text-faint">→</span>
              <span className="text-2xl font-semibold text-ink tabular-nums">
                {(runB.recallAtK * 100).toFixed(0)}%
              </span>
            </div>
            <span
              className={cn(
                "text-xs font-mono-numbers block tabular-nums font-medium",
                deltaRecall >= 0 ? "text-pos" : "text-neg"
              )}
            >
              {deltaRecall >= 0 ? "+" : ""}
              {(deltaRecall * 100).toFixed(0)}% delta
            </span>
          </div>

          {/* Faithfulness */}
          <div className="p-5 space-y-1">
            <span className="text-xs text-mute block">Faithfulness</span>
            <div className="flex items-baseline gap-2 font-mono-numbers">
              <span className="text-xs text-faint">
                {(runA.faithfulness * 100).toFixed(0)}%
              </span>
              <span className="text-xs text-faint">→</span>
              <span className="text-2xl font-semibold text-ink tabular-nums">
                {(runB.faithfulness * 100).toFixed(0)}%
              </span>
            </div>
            <span
              className={cn(
                "text-xs font-mono-numbers block tabular-nums font-medium",
                deltaFaith >= 0 ? "text-pos" : "text-neg"
              )}
            >
              {deltaFaith >= 0 ? "+" : ""}
              {(deltaFaith * 100).toFixed(0)}% delta
            </span>
          </div>

          {/* p95 Latency */}
          <div className="p-5 space-y-1">
            <span className="text-xs text-mute block">p95 Latency</span>
            <div className="flex items-baseline gap-2 font-mono-numbers">
              <span className="text-xs text-faint">
                {formatDuration(runA.p95LatencyMs)}
              </span>
              <span className="text-xs text-faint">→</span>
              <span className="text-2xl font-semibold text-ink tabular-nums">
                {formatDuration(runB.p95LatencyMs)}
              </span>
            </div>
            <span
              className={cn(
                "text-xs font-mono-numbers block tabular-nums font-medium",
                deltaLatency <= 0 ? "text-pos" : "text-neg"
              )}
            >
              {deltaLatency <= 0 ? "faster" : "slower"} ({formatDuration(Math.abs(deltaLatency))})
            </span>
          </div>

          {/* Token Cost */}
          <div className="p-5 space-y-1">
            <span className="text-xs text-mute block">Token Cost</span>
            <div className="flex items-baseline gap-2 font-mono-numbers">
              <span className="text-xs text-faint">
                {formatCost(runA.tokenCostUsd)}
              </span>
              <span className="text-xs text-faint">→</span>
              <span className="text-2xl font-semibold text-ink tabular-nums">
                {formatCost(runB.tokenCostUsd)}
              </span>
            </div>
            <span
              className={cn(
                "text-xs font-mono-numbers block tabular-nums font-medium",
                deltaCost <= 0 ? "text-pos" : "text-neg"
              )}
            >
              {deltaCost <= 0 ? "saving" : "increase"} ({formatCost(Math.abs(deltaCost))})
            </span>
          </div>

          {/* MRR */}
          <div className="p-5 space-y-1 col-span-2 sm:col-span-1">
            <span className="text-xs text-mute block">MRR Rank Quality</span>
            <div className="flex items-baseline gap-2 font-mono-numbers">
              <span className="text-xs text-faint">
                {runA.mrr.toFixed(2)}
              </span>
              <span className="text-xs text-faint">→</span>
              <span className="text-2xl font-semibold text-ink tabular-nums">
                {runB.mrr.toFixed(2)}
              </span>
            </div>
            <span
              className={cn(
                "text-xs font-mono-numbers block tabular-nums font-medium",
                deltaMRR >= 0 ? "text-pos" : "text-neg"
              )}
            >
              {deltaMRR >= 0 ? "+" : ""}
              {deltaMRR.toFixed(2)} delta
            </span>
          </div>
        </div>
      </section>

      {/* 3. Filter Toolbar & Regression Focus */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          {filterButtons.map((btn) => {
            const active = filterType === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilterType(btn.id)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 px-3.5 rounded-full text-xs transition-all cursor-pointer",
                  active
                    ? "bg-ink text-paper font-medium shadow-xs"
                    : "border border-hair bg-card hover:bg-sunk text-mute hover:text-ink"
                )}
              >
                {btn.dot && (
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      active ? "bg-paper" : btn.dot
                    )}
                  />
                )}
                <span>{btn.label}</span>
                <span
                  className={cn(
                    "font-mono-numbers text-[11px]",
                    active ? "text-paper/75" : "text-faint"
                  )}
                >
                  {btn.count}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            aria-pressed={filterChangedOnly}
            onClick={() => setFilterChangedOnly((prev) => !prev)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 px-3.5 rounded-full text-xs transition-all cursor-pointer",
              filterChangedOnly
                ? "bg-ink text-paper font-medium shadow-xs"
                : "border border-hair bg-card hover:bg-sunk text-mute hover:text-ink"
            )}
          >
            <span
              className={cn(
                "grid size-3.5 place-items-center rounded-full border",
                filterChangedOnly
                  ? "border-paper/40 bg-paper/15"
                  : "border-hair-strong"
              )}
            >
              {filterChangedOnly && <Check className="w-2.5 h-2.5" />}
            </span>
            <span>Only changed</span>
          </button>
        </div>

        <span className="text-[11px] text-faint font-mono-numbers">
          Showing {filteredPairs.length} · largest regression first
        </span>
      </div>

      {/* 4. Per-Question High-Density Table with Diverging Delta Bars */}
      <section className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-sunk/45 border-b border-hair text-[11px] font-medium text-mute">
              <tr className="h-10">
                <th className="py-2.5 px-6 font-medium">Question benchmark</th>
                <th className="py-2.5 px-4 font-medium text-right w-24">Run A</th>
                <th className="py-2.5 px-4 font-medium text-right w-24">Run B</th>
                <th className="py-2.5 px-4 font-medium text-center w-36">Faithfulness Δ</th>
                <th className="py-2.5 px-4 font-medium text-center w-32">Diverging bar</th>
                <th className="py-2.5 px-6 text-right font-medium w-28">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hair">
              {filteredPairs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-6 text-center text-xs text-mute">
                    No paired questions match the current filter.
                  </td>
                </tr>
              ) : (
                filteredPairs.map((pair) => {
                  const delta = pair.deltaFaithfulness;
                  const isRegression = delta < -0.01;
                  const isImprovement = delta > 0.01;

                  return (
                    <tr
                      key={pair.questionId}
                      onClick={() => setSelectedPair({ resA: pair.resA, resB: pair.resB })}
                      className={cn(
                        "hover:bg-sunk/40 transition-colors cursor-pointer group",
                        isRegression && "bg-[var(--negative-subtle)]/40 hover:bg-[var(--negative-subtle)]/65"
                      )}
                    >
                      <td className="py-4 px-6 font-medium text-[13px] text-ink">
                        <p className="line-clamp-1 group-hover:underline underline-offset-4 decoration-hair-strong">
                          {pair.question}
                        </p>
                      </td>

                      <td className="py-4 px-4 text-right font-mono-numbers text-mute tabular-nums">
                        {(pair.resA.faithfulness * 100).toFixed(0)}%
                      </td>

                      <td className="py-4 px-4 text-right font-mono-numbers font-semibold text-ink tabular-nums">
                        {(pair.resB.faithfulness * 100).toFixed(0)}%
                      </td>

                      <td className="py-4 px-4 text-center font-mono-numbers font-semibold tabular-nums">
                        <span
                          className={
                            isImprovement
                              ? "text-pos"
                              : isRegression
                              ? "text-neg"
                              : "text-faint font-normal"
                          }
                        >
                          {delta > 0 ? "+" : ""}
                          {(delta * 100).toFixed(0)}%
                        </span>
                      </td>

                      <td className="py-4 px-4 text-center">
                        <div className="flex justify-center">
                          <DeltaBar delta={delta} maxScale={0.5} />
                        </div>
                      </td>

                      <td className="py-4 px-6 text-right">
                        <span className="inline-flex h-8 items-center gap-1 px-3 rounded-full border border-hair bg-card group-hover:border-hair-strong group-hover:bg-sunk text-[11px] font-medium text-ink transition-colors">
                          <span>Diff</span>
                          <ArrowRight className="w-3 h-3 text-faint group-hover:text-ink group-hover:translate-x-0.5 transition-all" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Floating Editorial Side Sheet: Side-by-Side Diff ─────── */}
      <Portal>
        <AnimatePresence>
          {selectedPair && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="compare-diff-title"
              className="fixed inset-0 z-50 flex justify-end p-2.5 sm:p-4"
            >
              <motion.div
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]"
                onClick={() => setSelectedPair(null)}
              />

              <motion.aside
                initial={reduceMotion ? false : { x: 48, opacity: 0, scale: 0.985 }}
                animate={{ x: 0, opacity: 1, scale: 1 }}
                exit={reduceMotion ? undefined : { x: 36, opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.24, ease }}
                className="relative w-full max-w-4xl h-full rounded-[28px] bg-card border border-hair-strong shadow-lift z-10 flex flex-col overflow-hidden"
              >
                {/* Header */}
                <div className="px-7 pt-6 pb-5 border-b border-hair flex items-start justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="grid size-11 place-items-center rounded-[14px] bg-ink text-paper shadow-soft shrink-0">
                      <GitCompare className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h2
                        id="compare-diff-title"
                        className="font-serif-display text-3xl font-normal tracking-[-0.02em] text-ink leading-none"
                      >
                        Side-by-side diff
                      </h2>
                      <p className="text-xs text-mute mt-1.5 line-clamp-1">
                        {selectedPair.resA.question}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedPair(null)}
                    aria-label="Close diff sheet"
                    className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Comparison Grid */}
                <div className="flex-1 overflow-y-auto p-6 sm:p-7 grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
                  {/* Column: Run A */}
                  <div className="p-5 rounded-[20px] border border-hair bg-sunk/55 space-y-4 flex flex-col">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-hair">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex h-5 px-2 items-center rounded-full bg-card border border-hair font-mono-numbers text-[10px] text-mute shrink-0">
                          A
                        </span>
                        <span className="font-medium text-sm text-ink truncate">
                          {runA.name}
                        </span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-card border border-hair font-mono-numbers text-[11px] font-semibold text-pos shrink-0">
                        F: {(selectedPair.resA.faithfulness * 100).toFixed(0)}%
                      </span>
                    </div>

                    <div>
                      <span className="text-[11px] text-mute font-medium block mb-1.5">
                        Generated answer
                      </span>
                      <p className="text-[13px] leading-relaxed text-ink bg-card p-4 rounded-[14px] border border-hair">
                        {selectedPair.resA.generatedAnswer}
                      </p>
                    </div>

                    <div>
                      <span className="text-[11px] text-mute font-medium block mb-1.5">
                        Judge reasoning
                      </span>
                      <p className="text-xs leading-relaxed text-mute">
                        &ldquo;{selectedPair.resA.judgeReasoning}&rdquo;
                      </p>
                    </div>

                    <div className="mt-auto pt-3 border-t border-hair flex items-center justify-between text-[11px] font-mono-numbers text-mute">
                      {selectedPair.resA.retrievedHit ? (
                        <span className="inline-flex items-center gap-1 text-pos">
                          <CheckCircle2 className="w-3 h-3" /> Retrieval hit
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-neg">
                          <XCircle className="w-3 h-3" /> Retrieval miss
                        </span>
                      )}
                      <span>{formatDuration(selectedPair.resA.latencyMs)}</span>
                    </div>
                  </div>

                  {/* Column: Run B */}
                  <div className="p-5 rounded-[20px] border border-hair bg-sunk/55 space-y-4 flex flex-col">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-hair">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex h-5 px-2 items-center rounded-full bg-ink text-paper font-mono-numbers text-[10px] shrink-0">
                          B
                        </span>
                        <span className="font-medium text-sm text-ink truncate">
                          {runB.name}
                        </span>
                      </div>
                      <span
                        className={cn(
                          "px-2.5 py-0.5 rounded-full bg-card border border-hair font-mono-numbers text-[11px] font-semibold shrink-0",
                          selectedPair.resB.faithfulness >= selectedPair.resA.faithfulness
                            ? "text-pos"
                            : "text-neg"
                        )}
                      >
                        F: {(selectedPair.resB.faithfulness * 100).toFixed(0)}%
                      </span>
                    </div>

                    <div>
                      <span className="text-[11px] text-mute font-medium block mb-1.5">
                        Generated answer
                      </span>
                      <p className="text-[13px] leading-relaxed text-ink bg-card p-4 rounded-[14px] border border-hair">
                        {selectedPair.resB.generatedAnswer}
                      </p>
                    </div>

                    <div>
                      <span className="text-[11px] text-mute font-medium block mb-1.5">
                        Judge reasoning
                      </span>
                      <p className="text-xs leading-relaxed text-mute">
                        &ldquo;{selectedPair.resB.judgeReasoning}&rdquo;
                      </p>
                    </div>

                    <div className="mt-auto pt-3 border-t border-hair flex items-center justify-between text-[11px] font-mono-numbers text-mute">
                      {selectedPair.resB.retrievedHit ? (
                        <span className="inline-flex items-center gap-1 text-pos">
                          <CheckCircle2 className="w-3 h-3" /> Retrieval hit
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-neg">
                          <XCircle className="w-3 h-3" /> Retrieval miss
                        </span>
                      )}
                      <span>{formatDuration(selectedPair.resB.latencyMs)}</span>
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="px-7 py-4 border-t border-hair bg-sunk/40 flex justify-end shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedPair(null)}
                    className="inline-flex h-9 items-center px-5 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity"
                  >
                    Close diff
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

export default function ComparePage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-mute">Loading comparison…</div>}>
      <CompareContent />
    </Suspense>
  );
}
