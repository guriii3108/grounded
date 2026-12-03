"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../lib/store/app-context";
import { StatusPill } from "../../components/ui/status-pill";
import { Portal } from "../../components/ui/portal";
import { formatRelativeTime } from "../../lib/format";
import {
  Layers,
  Plus,
  Play,
  ArrowRight,
  X,
  FileCheck2,
  GitCompare,
  Sparkles,
} from "lucide-react";
import { cn } from "../../lib/utils";

const ease = [0.22, 1, 0.36, 1] as const;

export default function EvalsPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { evalRuns, testSets, collections, configs, createEvalRun } = useApp();

  const [activeTab, setActiveTab] = useState<"runs" | "test-sets">("runs");
  const [isNewRunOpen, setIsNewRunOpen] = useState(false);

  // New Eval Run Form
  const [collectionId, setCollectionId] = useState(collections[0]?.id || "");
  const [testSetId, setTestSetId] = useState(testSets[0]?.id || "");
  const [configId, setConfigId] = useState(configs[0]?.id || "");
  const [judgeModel, setJudgeModel] = useState("anthropic/claude-3-7-sonnet");

  const stats = useMemo(() => {
    const completed = evalRuns.filter((r) => r.status === "completed");
    const running = evalRuns.filter((r) => r.status === "running").length;
    const avgFaithfulness =
      completed.length > 0
        ? Math.round(
            (completed.reduce((sum, r) => sum + r.faithfulness, 0) / completed.length) * 100
          )
        : 0;
    const avgRecall =
      completed.length > 0
        ? Math.round(
            (completed.reduce((sum, r) => sum + r.recallAtK, 0) / completed.length) * 100
          )
        : 0;
    const totalCases = testSets.reduce((sum, ts) => sum + ts.cases.length, 0);

    return {
      completedCount: completed.length,
      runningCount: running,
      avgFaithfulness,
      avgRecall,
      totalCases,
    };
  }, [evalRuns, testSets]);

  const handleStartRun = (e: React.FormEvent) => {
    e.preventDefault();
    const run = createEvalRun({
      collectionId,
      testSetId,
      configId,
      judgeModel,
    });
    setIsNewRunOpen(false);
    router.push(`/evals/runs/${run.id}`);
  };

  const selectedTestSet = testSets.find((t) => t.id === testSetId);
  const estimatedQuestions = selectedTestSet?.cases.length || 10;
  const estimatedCost = (estimatedQuestions * 0.015).toFixed(2);
  const estimatedDuration = `${Math.round(estimatedQuestions * 2.5)}s`;

  const scoreTone = (value: number) => {
    if (value >= 0.85) return "text-pos";
    if (value >= 0.7) return "text-[var(--warning)]";
    return "text-neg";
  };

  const tabs = [
    { id: "runs" as const, label: "Evaluation runs", count: evalRuns.length, icon: Layers },
    { id: "test-sets" as const, label: "Test sets", count: testSets.length, icon: FileCheck2 },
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
            <span
              className={cn(
                "size-1.5 rounded-full",
                stats.runningCount > 0 ? "bg-[var(--warning)] animate-pulse" : "bg-pos"
              )}
            />
            <span>
              Automated benchmarking · {stats.completedCount} completed
              {stats.runningCount > 0 ? ` · ${stats.runningCount} running` : ""}
            </span>
          </p>
          <h1 className="mt-2 font-serif-display text-4xl sm:text-5xl font-normal tracking-[-0.025em] text-ink leading-none">
            Evaluations
          </h1>
          <p className="text-sm text-mute mt-3 max-w-xl leading-relaxed">
            Benchmark retrieval recall, faithfulness, latency, and token spend against standardized ground-truth test sets.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsNewRunOpen(true)}
            className="inline-flex h-10 items-center gap-2 px-5 rounded-full bg-ink text-paper text-xs font-medium transition-opacity hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New eval run</span>
          </button>
        </div>
      </motion.header>

      {/* ── Single-Surface Benchmark Summary Strip ──────────────── */}
      <motion.section
        aria-label="Evaluation summary"
        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, delay: 0.04, ease: "easeOut" }}
        className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hair">
          <div className="px-6 py-5">
            <span className="text-xs text-mute">Total runs</span>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono-numbers text-2xl font-semibold tracking-tight text-ink tabular-nums">
                {evalRuns.length}
              </span>
              <span className="text-[11px] text-faint font-mono-numbers">
                {stats.completedCount} scored
              </span>
            </div>
          </div>

          <div className="px-6 py-5">
            <span className="text-xs text-mute">Avg faithfulness</span>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono-numbers text-2xl font-semibold tracking-tight text-pos tabular-nums">
                {stats.completedCount > 0 ? `${stats.avgFaithfulness}%` : "—"}
              </span>
              <span className="text-[11px] text-faint">groundedness</span>
            </div>
          </div>

          <div className="px-6 py-5">
            <span className="text-xs text-mute">Avg recall@k</span>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono-numbers text-2xl font-semibold tracking-tight text-ink tabular-nums">
                {stats.completedCount > 0 ? `${stats.avgRecall}%` : "—"}
              </span>
              <span className="text-[11px] text-faint">retrieval hit</span>
            </div>
          </div>

          <div className="px-6 py-5">
            <span className="text-xs text-mute">Benchmark suite</span>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono-numbers text-2xl font-semibold tracking-tight text-ink tabular-nums">
                {testSets.length}
              </span>
              <span className="text-[11px] text-faint font-mono-numbers">
                {stats.totalCases} questions
              </span>
            </div>
          </div>
        </div>
      </motion.section>

      {/* ── Animated Segmented Pill Tabs ────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Evaluation sections"
          className="inline-flex items-center p-1 rounded-full border border-hair bg-sunk/70"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "relative inline-flex h-9 items-center gap-2 px-4 rounded-full text-xs transition-colors cursor-pointer z-10",
                  active ? "text-paper font-medium" : "text-mute hover:text-ink"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="evals-tab-pill"
                    transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease }}
                    className="absolute inset-0 rounded-full bg-ink -z-10 shadow-xs"
                  />
                )}
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "font-mono-numbers text-[11px]",
                    active ? "text-paper/75" : "text-faint"
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => router.push("/compare")}
          className="inline-flex h-9 items-center gap-1.5 px-4 rounded-full border border-hair bg-card hover:border-hair-strong hover:bg-sunk text-xs font-medium text-ink transition-colors cursor-pointer"
        >
          <GitCompare className="w-3.5 h-3.5 text-mute" />
          <span>Compare runs</span>
        </button>
      </div>

      {/* ── Tab Content ─────────────────────────────────────────── */}
      <AnimatePresence mode="wait">
        {activeTab === "runs" ? (
          <motion.section
            key="tab-runs"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease }}
            className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-sunk/45 border-b border-hair text-[11px] font-medium text-mute">
                  <tr className="h-10">
                    <th className="py-2.5 px-6 font-medium">Evaluation run</th>
                    <th className="py-2.5 px-4 font-medium">Test set</th>
                    <th className="py-2.5 px-4 font-medium">Configuration</th>
                    <th className="py-2.5 px-4 text-right font-medium">Faithfulness</th>
                    <th className="py-2.5 px-4 text-right font-medium">Relevance</th>
                    <th className="py-2.5 px-4 text-right font-medium">Recall@K</th>
                    <th className="py-2.5 px-4 text-right font-medium">p95 Latency</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-6 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hair">
                  {evalRuns.map((run) => (
                    <tr
                      key={run.id}
                      onClick={() => router.push(`/evals/runs/${run.id}`)}
                      className="hover:bg-sunk/40 transition-colors cursor-pointer group"
                    >
                      <td className="py-4 px-6 max-w-xs">
                        <div className="font-medium text-[13px] text-ink group-hover:underline underline-offset-4 decoration-hair-strong">
                          {run.name}
                        </div>
                        <div className="text-[11px] text-faint font-mono-numbers mt-0.5">
                          {formatRelativeTime(run.startedAt)}
                        </div>
                      </td>

                      <td className="py-4 px-4 text-xs text-mute">
                        {run.testSetName}
                      </td>

                      <td className="py-4 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono-numbers bg-sunk/80 border border-hair text-ink">
                            {run.config.embedding_model.split("/").pop()}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono-numbers bg-card border border-hair text-mute">
                            {run.config.retrieval_mode}
                          </span>
                        </div>
                      </td>

                      <td className="py-4 px-4 text-right font-mono-numbers font-medium tabular-nums">
                        {run.faithfulness ? (
                          <span className={scoreTone(run.faithfulness)}>
                            {Math.round(run.faithfulness * 100)}%
                          </span>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>

                      <td className="py-4 px-4 text-right font-mono-numbers font-medium tabular-nums">
                        {run.answerRelevance ? (
                          <span className="text-ink">
                            {Math.round(run.answerRelevance * 100)}%
                          </span>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>

                      <td className="py-4 px-4 text-right font-mono-numbers font-medium tabular-nums">
                        {run.recallAtK ? (
                          <span className={scoreTone(run.recallAtK)}>
                            {Math.round(run.recallAtK * 100)}%
                          </span>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>

                      <td className="py-4 px-4 text-right font-mono-numbers text-xs text-mute tabular-nums">
                        {run.p95LatencyMs ? `${run.p95LatencyMs}ms` : "—"}
                      </td>

                      <td className="py-4 px-4">
                        <StatusPill status={run.status} progressPercent={run.progressPercent} />
                      </td>

                      <td className="py-4 px-6 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              router.push(`/compare?a=${run.id}`);
                            }}
                            className="grid size-8 place-items-center rounded-full border border-transparent text-faint hover:text-ink hover:bg-sunk hover:border-hair transition-colors cursor-pointer"
                            title="Compare run"
                            aria-label={`Compare ${run.name}`}
                          >
                            <GitCompare className="w-3.5 h-3.5" />
                          </button>
                          <span className="inline-flex h-8 items-center gap-1 px-3 rounded-full border border-hair bg-card group-hover:border-hair-strong group-hover:bg-sunk text-[11px] font-medium text-ink transition-colors">
                            <span>Inspect</span>
                            <ArrowRight className="w-3 h-3 text-faint group-hover:text-ink group-hover:translate-x-0.5 transition-all" />
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.section>
        ) : (
          <motion.section
            key="tab-test-sets"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease }}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
          >
            {testSets.map((ts) => {
              const colName =
                collections.find((c) => c.id === ts.collectionId)?.name || ts.collectionId;
              return (
                <article
                  key={ts.id}
                  onClick={() => router.push(`/evals/test-sets/${ts.id}`)}
                  className="rounded-[22px] border border-hair bg-card p-6 shadow-soft card-hover cursor-pointer flex flex-col justify-between group"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="grid size-10 place-items-center rounded-[12px] bg-sunk/80 border border-hair text-ink">
                        <FileCheck2 className="w-4 h-4" />
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono-numbers bg-sunk/80 border border-hair text-mute">
                        {ts.cases.length} questions
                      </span>
                    </div>

                    <h3 className="mt-4 font-serif-display text-2xl font-normal tracking-[-0.015em] text-ink leading-snug">
                      {ts.name}
                    </h3>
                    <p className="text-xs text-faint font-mono-numbers mt-1.5">
                      Created {formatRelativeTime(ts.createdAt)}
                    </p>
                  </div>

                  <div className="mt-6 pt-4 border-t border-hair flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-mute truncate">
                      {colName}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-faint group-hover:text-ink group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                </article>
              );
            })}
          </motion.section>
        )}
      </AnimatePresence>

      {/* ── Floating Editorial Side Sheet: Launch Evaluation Run ─── */}
      <Portal>
        <AnimatePresence>
          {isNewRunOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="launch-eval-title"
              className="fixed inset-0 z-50 flex justify-end p-2.5 sm:p-4"
            >
              <motion.div
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]"
                onClick={() => setIsNewRunOpen(false)}
              />

              <motion.aside
                initial={reduceMotion ? false : { x: 48, opacity: 0, scale: 0.985 }}
                animate={{ x: 0, opacity: 1, scale: 1 }}
                exit={reduceMotion ? undefined : { x: 36, opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.24, ease }}
                className="relative w-full max-w-[490px] h-full rounded-[28px] bg-card border border-hair-strong shadow-lift z-10 flex flex-col overflow-hidden"
              >
                {/* Header */}
                <div className="px-7 pt-7 pb-5 flex items-start justify-between gap-4 border-b border-hair">
                  <div className="flex items-center gap-3.5">
                    <div className="grid size-11 place-items-center rounded-[14px] bg-ink text-paper shadow-soft shrink-0">
                      <Play className="w-4 h-4 fill-current" />
                    </div>
                    <div>
                      <h2
                        id="launch-eval-title"
                        className="font-serif-display text-3xl font-normal tracking-[-0.02em] text-ink leading-none"
                      >
                        Launch eval run
                      </h2>
                      <p className="text-xs text-mute mt-1.5">
                        Score a pipeline configuration against a ground-truth suite.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsNewRunOpen(false)}
                    aria-label="Close side sheet"
                    className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Form Body */}
                <form onSubmit={handleStartRun} className="flex-1 flex flex-col min-h-0">
                  <div className="flex-1 overflow-y-auto px-7 py-6 space-y-5 text-xs">
                    <div>
                      <label htmlFor="eval-collection" className="block font-medium text-ink mb-1.5">
                        Target collection
                      </label>
                      <select
                        id="eval-collection"
                        value={collectionId}
                        onChange={(e) => setCollectionId(e.target.value)}
                        className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink outline-none focus:border-ink transition-colors"
                      >
                        {collections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.documentsCount} docs, {c.chunksCount} chunks)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="eval-testset" className="block font-medium text-ink mb-1.5">
                        Benchmark test set
                      </label>
                      <select
                        id="eval-testset"
                        value={testSetId}
                        onChange={(e) => setTestSetId(e.target.value)}
                        className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink outline-none focus:border-ink transition-colors"
                      >
                        {testSets.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.cases.length} questions)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="eval-config" className="block font-medium text-ink mb-1.5">
                        Pipeline configuration
                      </label>
                      <select
                        id="eval-config"
                        value={configId}
                        onChange={(e) => setConfigId(e.target.value)}
                        className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink font-mono-numbers outline-none focus:border-ink transition-colors"
                      >
                        {configs.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} · {c.retrieval_mode} (top_k={c.top_k})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="eval-judge" className="block font-medium text-ink mb-1.5">
                        LLM judge model
                      </label>
                      <select
                        id="eval-judge"
                        value={judgeModel}
                        onChange={(e) => setJudgeModel(e.target.value)}
                        className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink font-mono-numbers outline-none focus:border-ink transition-colors"
                      >
                        <option value="anthropic/claude-3-7-sonnet">Claude 3.7 Sonnet (Recommended)</option>
                        <option value="openai/gpt-4o">OpenAI GPT-4o</option>
                        <option value="ollama/llama3.3:70b">Ollama Llama 3.3 70B (Local)</option>
                      </select>
                    </div>

                    {/* Preflight Estimate Card */}
                    <div className="p-4 rounded-[18px] bg-sunk/60 border border-hair space-y-3">
                      <div className="flex items-center gap-2 text-xs font-medium text-ink">
                        <Sparkles className="w-3.5 h-3.5 text-mute" />
                        <span>Preflight estimates</span>
                      </div>
                      <div className="grid grid-cols-3 gap-3 pt-2 border-t border-hair">
                        <div>
                          <span className="text-[11px] text-mute block">Questions</span>
                          <span className="font-mono-numbers text-sm font-semibold text-ink mt-0.5 block">
                            {estimatedQuestions}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-mute block">Est. duration</span>
                          <span className="font-mono-numbers text-sm font-semibold text-ink mt-0.5 block">
                            {estimatedDuration}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-mute block">Est. cost</span>
                          <span className="font-mono-numbers text-sm font-semibold text-ink mt-0.5 block">
                            ${estimatedCost}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="px-7 py-4 border-t border-hair bg-sunk/40 flex items-center justify-end gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsNewRunOpen(false)}
                      className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink text-xs font-medium cursor-pointer transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="inline-flex h-9 items-center gap-2 px-5 rounded-full bg-ink text-paper hover:opacity-90 text-xs font-medium cursor-pointer transition-opacity"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Start benchmark</span>
                    </button>
                  </div>
                </form>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>
      </Portal>
    </div>
  );
}
