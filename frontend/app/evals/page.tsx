"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../lib/store/app-context";
import { StatusPill } from "../../components/ui/status-pill";
import { Portal } from "../../components/ui/portal";
import { Select } from "../../components/ui/select";
import { formatRelativeTime } from "../../lib/format";
import { buildProviderModels, isModelRefConfigured } from "../../lib/models";
import {
  Layers,
  Plus,
  Play,
  ArrowRight,
  X,
  FileCheck2,
  GitCompare,
  Sparkles,
  AlertCircle,
} from "lucide-react";
import { cn } from "../../lib/utils";

const ease = [0.22, 1, 0.36, 1] as const;

export default function EvalsPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const {
    evalRuns,
    testSets,
    collections,
    configs,
    providers,
    modelRoles,
    savePipelineConfig,
    createEvalRun,
    createTestSet,
    generateTestCases,
  } = useApp();

  const [activeTab, setActiveTab] = useState<"runs" | "test-sets">("runs");
  const [isNewRunOpen, setIsNewRunOpen] = useState(false);
  const [isNewTestSetOpen, setIsNewTestSetOpen] = useState(false);

  // New Eval Run Form
  const [collectionId, setCollectionId] = useState("");
  const [testSetId, setTestSetId] = useState("");
  const [configId, setConfigId] = useState("");
  const [customGenModel, setCustomGenModel] = useState("");
  const [customRetrievalMode, setCustomRetrievalMode] = useState<"hybrid" | "vector" | "keyword">("hybrid");
  const [judgeModel, setJudgeModel] = useState("");
  const [isLaunching, setIsLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  // New Test Set Form
  const [tsName, setTsName] = useState("");
  const [tsCollectionId, setTsCollectionId] = useState("");
  const [tsAutoGenerate, setTsAutoGenerate] = useState(true);
  const [tsGenerateCount, setTsGenerateCount] = useState("5");
  const [tsGenerateModel, setTsGenerateModel] = useState("");
  const [isCreatingTs, setIsCreatingTs] = useState(false);
  const [tsError, setTsError] = useState<string | null>(null);

  const judgeOptions = useMemo(() => {
    return buildProviderModels(providers)
      .filter((m) => m.capabilities.includes("judge") || m.capabilities.includes("chat"))
      .map((m) => ({
        value: m.id,
        label: `${m.providerName} · ${m.modelName}`,
        hint: m.id === modelRoles.judge ? "Default Judge in Settings" : m.providerType,
      }));
  }, [providers, modelRoles.judge]);

  const resolvedCollectionId = collections.some((c) => c.id === collectionId)
    ? collectionId
    : collections[0]?.id || "";

  const resolvedTestSetId = testSets.some((t) => t.id === testSetId)
    ? testSetId
    : testSets.find((t) => t.collectionId === resolvedCollectionId)?.id || testSets[0]?.id || "";

  const resolvedJudgeModel = judgeOptions.some((o) => o.value === judgeModel)
    ? judgeModel
    : judgeOptions.find((o) => o.value === modelRoles.judge)?.value ||
      judgeOptions[0]?.value ||
      "";

  const resolvedDefaultChatModel =
    judgeOptions.find((o) => o.value === customGenModel)?.value ||
    judgeOptions.find((o) => o.value === modelRoles.chat)?.value ||
    judgeOptions[0]?.value ||
    "";

  const { configOptions, defaultCompatibleConfigId } = useMemo(() => {
    const annotated = configs.map((c) => {
      const available = isModelRefConfigured(c.chat_model, providers);
      return {
        available,
        option: {
          value: c.id,
          label: available ? c.name : `${c.name} (Unavailable)`,
          hint: available
            ? `${c.retrieval_mode} · top_k=${c.top_k} · ${c.chat_model.split("/").pop()}`
            : `Missing provider/model: ${c.chat_model}`,
        },
      };
    });

    const compatible = annotated.filter((item) => item.available).map((item) => item.option);
    const unavailable = annotated.filter((item) => !item.available).map((item) => item.option);

    const customOption = resolvedDefaultChatModel
      ? [
          {
            value: "__default__",
            label: "New pipeline (pick generator & retrieval)",
            hint: `${customRetrievalMode} · top_k=5 · ${resolvedDefaultChatModel.split("/").pop()}`,
          },
        ]
      : [];

    const ordered = [...compatible, ...customOption, ...unavailable];
    return {
      configOptions: ordered,
      defaultCompatibleConfigId: compatible[0]?.value || customOption[0]?.value || ordered[0]?.value || "",
    };
  }, [configs, providers, resolvedDefaultChatModel, customRetrievalMode]);

  const resolvedConfigId = configOptions.some((o) => o.value === configId)
    ? configId
    : defaultCompatibleConfigId;

  const selectedSavedConfig = configs.find((c) => c.id === resolvedConfigId);
  const selectedConfigMissing =
    selectedSavedConfig !== undefined &&
    !isModelRefConfigured(selectedSavedConfig.chat_model, providers);

  const resolvedTsCollectionId = collections.some((c) => c.id === tsCollectionId)
    ? tsCollectionId
    : resolvedCollectionId;

  const resolvedTsGenerateModel = judgeOptions.some((o) => o.value === tsGenerateModel)
    ? tsGenerateModel
    : judgeOptions.find((o) => o.value === modelRoles.chat)?.value ||
      judgeOptions[0]?.value ||
      "";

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

  const selectedCollection = collections.find((c) => c.id === resolvedCollectionId);
  const selectedTestSet = testSets.find((t) => t.id === resolvedTestSetId);
  const estimatedQuestions = selectedTestSet?.cases.length ?? 0;
  const estimatedCost = (estimatedQuestions * 0.015).toFixed(2);
  const estimatedDuration = `${Math.round(estimatedQuestions * 2.5)}s`;

  const handleStartRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setLaunchError(null);

    if (!resolvedCollectionId) {
      setLaunchError("Create a collection first before launching an evaluation.");
      return;
    }
    if (!resolvedTestSetId || !selectedTestSet) {
      setLaunchError("Create or select a benchmark test set first.");
      return;
    }
    if (selectedTestSet.cases.length === 0) {
      setLaunchError(
        `Test set "${selectedTestSet.name}" has 0 questions. Add or generate test cases first.`
      );
      return;
    }
    if (!resolvedConfigId) {
      setLaunchError("Configure a chat model in Settings or save a pipeline config first.");
      return;
    }
    if (selectedConfigMissing && selectedSavedConfig) {
      setLaunchError(
        `Pipeline "${selectedSavedConfig.name}" uses "${selectedSavedConfig.chat_model}", which isn't configured in Settings. Pick a compatible pipeline or "New pipeline (pick generator & retrieval)".`
      );
      return;
    }
    if (!resolvedJudgeModel) {
      setLaunchError("Configure a chat or judge model in Settings first.");
      return;
    }

    setIsLaunching(true);
    try {
      let targetConfigId = resolvedConfigId;
      if (targetConfigId === "__default__") {
        const createdCfg = await savePipelineConfig({
          name: `${resolvedDefaultChatModel.split("/").pop()} · ${customRetrievalMode}`,
          chunk_size: 512,
          chunk_overlap: 64,
          embedding_model:
            selectedCollection?.activeEmbeddingModel ||
            modelRoles.embedding ||
            "local/grounded-local-384",
          retrieval_mode: customRetrievalMode,
          top_k: 5,
          score_threshold: 0.0,
          chat_model: resolvedDefaultChatModel,
          temperature: 0.1,
          system_prompt_template: "Grounded-Strict-v1",
        });
        targetConfigId = createdCfg.id;
        setConfigId(createdCfg.id);
      }

      const run = await createEvalRun({
        collectionId: resolvedCollectionId,
        testSetId: resolvedTestSetId,
        configId: targetConfigId,
        judgeModel: resolvedJudgeModel,
      });
      setIsNewRunOpen(false);
      router.push(`/evals/runs/${run.id}`);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : "Failed to start evaluation run.");
    } finally {
      setIsLaunching(false);
    }
  };

  const handleCreateTestSet = async (e: React.FormEvent) => {
    e.preventDefault();
    setTsError(null);
    if (!tsName.trim()) {
      setTsError("Enter a name for the benchmark test set.");
      return;
    }
    if (!resolvedTsCollectionId) {
      setTsError("Select a target collection first.");
      return;
    }

    setIsCreatingTs(true);
    try {
      const created = await createTestSet({
        name: tsName.trim(),
        collectionId: resolvedTsCollectionId,
        source: tsAutoGenerate && resolvedTsGenerateModel ? "generated" : "manual",
      });

      if (tsAutoGenerate && resolvedTsGenerateModel) {
        await generateTestCases(created.id, {
          count: parseInt(tsGenerateCount, 10) || 5,
          model: resolvedTsGenerateModel,
          commit: true,
        });
      }

      setTestSetId(created.id);
      setCollectionId(resolvedTsCollectionId);
      setTsName("");
      setIsNewTestSetOpen(false);
      if (!isNewRunOpen) {
        router.push(`/evals/test-sets/${created.id}`);
      }
    } catch (err) {
      setTsError(err instanceof Error ? err.message : "Failed to create test set.");
    } finally {
      setIsCreatingTs(false);
    }
  };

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
            onClick={() => {
              setTsError(null);
              setIsNewTestSetOpen(true);
            }}
            className="inline-flex h-10 items-center gap-2 px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink text-xs font-medium transition-colors cursor-pointer"
          >
            <FileCheck2 className="w-3.5 h-3.5 text-mute" />
            <span>New test set</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLaunchError(null);
              setIsNewRunOpen(true);
            }}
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
                  {evalRuns.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-14 px-6 text-center">
                        <p className="font-serif-display text-2xl text-ink">
                          No evaluation runs yet
                        </p>
                        <p className="text-xs text-mute mt-1.5 max-w-md mx-auto">
                          Create a benchmark test set for your collection, then launch an automated faithfulness &amp; recall evaluation run.
                        </p>
                        <div className="mt-5 flex items-center justify-center gap-2.5">
                          {testSets.length === 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setTsError(null);
                                setIsNewTestSetOpen(true);
                              }}
                              className="inline-flex h-9 items-center gap-1.5 px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink text-xs font-medium cursor-pointer transition-colors"
                            >
                              <FileCheck2 className="w-3.5 h-3.5 text-mute" />
                              <span>Create test set</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setLaunchError(null);
                              setIsNewRunOpen(true);
                            }}
                            className="inline-flex h-9 items-center gap-1.5 px-4 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>Launch eval run</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    evalRuns.map((run) => (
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
                  ))
                  )}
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
            {testSets.length === 0 ? (
              <div className="md:col-span-2 lg:col-span-3 rounded-[22px] border border-hair bg-card p-12 text-center shadow-soft">
                <p className="font-serif-display text-2xl text-ink">
                  No benchmark test sets yet
                </p>
                <p className="text-xs text-mute mt-1.5 max-w-md mx-auto">
                  A test set holds question-and-answer pairs used to score retrieval recall and LLM faithfulness. You can generate synthetic Q&amp;A pairs automatically from your indexed collection or write them manually.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setTsError(null);
                    setIsNewTestSetOpen(true);
                  }}
                  className="mt-5 inline-flex h-9 items-center gap-2 px-4 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create test set</span>
                </button>
              </div>
            ) : (
              testSets.map((ts) => {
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
            })
            )}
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
                    {launchError && (
                      <div className="flex items-start gap-2.5 p-3.5 rounded-[14px] border border-neg/30 bg-neg/5 text-neg">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <p className="leading-relaxed">{launchError}</p>
                      </div>
                    )}

                    <div>
                      <label htmlFor="eval-collection" className="block font-medium text-ink mb-1.5">
                        Target collection
                      </label>
                      <Select
                        id="eval-collection"
                        value={resolvedCollectionId}
                        onChange={(val) => {
                          setCollectionId(val);
                          setLaunchError(null);
                        }}
                        emptyText="No collections found — create one in Collections"
                        options={collections.map((c) => ({
                          value: c.id,
                          label: c.name,
                          hint: `${c.documentsCount} docs · ${c.chunksCount.toLocaleString()} chunks`,
                        }))}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label htmlFor="eval-testset" className="block font-medium text-ink">
                          Benchmark test set
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setTsError(null);
                            setTsCollectionId(resolvedCollectionId);
                            setIsNewTestSetOpen(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-ink hover:underline underline-offset-4 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>New test set</span>
                        </button>
                      </div>
                      <Select
                        id="eval-testset"
                        value={resolvedTestSetId}
                        onChange={(val) => {
                          setTestSetId(val);
                          setLaunchError(null);
                        }}
                        emptyText="No test sets yet — click '+ New test set' above"
                        options={testSets.map((t) => ({
                          value: t.id,
                          label: t.name,
                          hint: `${t.cases.length} questions · ${t.collectionName}`,
                        }))}
                      />
                      {selectedTestSet && selectedTestSet.cases.length === 0 && (
                        <p className="mt-1.5 text-[11px] text-[var(--warning)]">
                          This test set has 0 questions.{" "}
                          <button
                            type="button"
                            onClick={() => router.push(`/evals/test-sets/${selectedTestSet.id}`)}
                            className="underline underline-offset-2 font-medium cursor-pointer"
                          >
                            Add or generate cases
                          </button>{" "}
                          before starting a run.
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="eval-config" className="block font-medium text-ink mb-1.5">
                        Pipeline configuration
                      </label>
                      <Select
                        id="eval-config"
                        mono
                        value={resolvedConfigId}
                        onChange={(val) => {
                          setConfigId(val);
                          setLaunchError(null);
                        }}
                        emptyText="No chat model configured — add a provider in Settings"
                        options={configOptions}
                      />
                      {selectedConfigMissing && selectedSavedConfig && (
                        <p className="mt-1.5 text-[11px] text-neg">
                          This saved config requires{" "}
                          <span className="font-mono-numbers">{selectedSavedConfig.chat_model}</span>, which isn&apos;t available in your configured providers. Select a compatible pipeline or &ldquo;New pipeline&rdquo;.
                        </p>
                      )}
                      {resolvedConfigId === "__default__" && (
                        <div className="mt-3 p-3.5 rounded-[14px] border border-hair bg-sunk/50 space-y-3">
                          <div>
                            <label htmlFor="eval-custom-gen" className="block text-[11px] font-medium text-ink mb-1">
                              Generator LLM
                            </label>
                            <Select
                              id="eval-custom-gen"
                              mono
                              value={resolvedDefaultChatModel}
                              onChange={setCustomGenModel}
                              options={judgeOptions}
                            />
                          </div>
                          <div>
                            <label htmlFor="eval-custom-retrieval" className="block text-[11px] font-medium text-ink mb-1">
                              Retrieval mode
                            </label>
                            <Select
                              id="eval-custom-retrieval"
                              value={customRetrievalMode}
                              onChange={(val) =>
                                setCustomRetrievalMode(val as "hybrid" | "vector" | "keyword")
                              }
                              options={[
                                { value: "hybrid", label: "Hybrid (Vector + Keyword RRF)" },
                                { value: "vector", label: "Vector Only (Dense Similarity)" },
                                { value: "keyword", label: "Keyword Only (Full-Text Search)" },
                              ]}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label htmlFor="eval-judge" className="block font-medium text-ink mb-1.5">
                        LLM judge model
                      </label>
                      <Select
                        id="eval-judge"
                        mono
                        value={resolvedJudgeModel}
                        onChange={(val) => {
                          setJudgeModel(val);
                          setLaunchError(null);
                        }}
                        emptyText="No chat/judge model configured — add a provider in Settings"
                        options={judgeOptions}
                      />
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
                      disabled={isLaunching}
                      className="inline-flex h-9 items-center gap-2 px-5 rounded-full bg-ink text-paper hover:opacity-90 disabled:opacity-50 text-xs font-medium cursor-pointer transition-opacity"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>{isLaunching ? "Starting…" : "Start benchmark"}</span>
                    </button>
                  </div>
                </form>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>
      </Portal>

      {/* ── Floating Editorial Side Sheet: Create Test Set ──────── */}
      <Portal>
        <AnimatePresence>
          {isNewTestSetOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="create-testset-title"
              className="fixed inset-0 z-[55] flex justify-end p-2.5 sm:p-4"
            >
              <motion.div
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]"
                onClick={() => setIsNewTestSetOpen(false)}
              />

              <motion.aside
                initial={reduceMotion ? false : { x: 48, opacity: 0, scale: 0.985 }}
                animate={{ x: 0, opacity: 1, scale: 1 }}
                exit={reduceMotion ? undefined : { x: 36, opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.24, ease }}
                className="relative w-full max-w-[470px] h-full rounded-[28px] bg-card border border-hair-strong shadow-lift z-10 flex flex-col overflow-hidden"
              >
                <div className="px-7 pt-7 pb-5 flex items-start justify-between gap-4 border-b border-hair">
                  <div className="flex items-center gap-3.5">
                    <div className="grid size-11 place-items-center rounded-[14px] bg-ink text-paper shadow-soft shrink-0">
                      <FileCheck2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h2
                        id="create-testset-title"
                        className="font-serif-display text-3xl font-normal tracking-[-0.02em] text-ink leading-none"
                      >
                        Create test set
                      </h2>
                      <p className="text-xs text-mute mt-1.5">
                        Build a ground-truth Q&amp;A benchmark suite for a collection.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsNewTestSetOpen(false)}
                    aria-label="Close test set sheet"
                    className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleCreateTestSet} className="flex-1 flex flex-col min-h-0">
                  <div className="flex-1 overflow-y-auto px-7 py-6 space-y-5 text-xs">
                    {tsError && (
                      <div className="flex items-start gap-2.5 p-3.5 rounded-[14px] border border-neg/30 bg-neg/5 text-neg">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <p className="leading-relaxed">{tsError}</p>
                      </div>
                    )}

                    <div>
                      <label htmlFor="ts-name" className="block font-medium text-ink mb-1.5">
                        Test set name
                      </label>
                      <input
                        id="ts-name"
                        type="text"
                        required
                        value={tsName}
                        onChange={(e) => setTsName(e.target.value)}
                        placeholder="e.g., Core GPU Architecture Benchmark"
                        className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink placeholder:text-faint outline-none focus:border-ink focus:ring-2 focus:ring-ink/10"
                      />
                    </div>

                    <div>
                      <label htmlFor="ts-collection" className="block font-medium text-ink mb-1.5">
                        Target collection
                      </label>
                      <Select
                        id="ts-collection"
                        value={resolvedTsCollectionId}
                        onChange={setTsCollectionId}
                        emptyText="No collections found — create one in Collections"
                        options={collections.map((c) => ({
                          value: c.id,
                          label: c.name,
                          hint: `${c.documentsCount} docs · ${c.chunksCount.toLocaleString()} chunks`,
                        }))}
                      />
                    </div>

                    <div className="p-4 rounded-[18px] bg-sunk/60 border border-hair space-y-4">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tsAutoGenerate}
                          onChange={(e) => setTsAutoGenerate(e.target.checked)}
                          className="mt-0.5 accent-ink"
                        />
                        <span>
                          <span className="font-medium text-ink block">
                            Auto-generate synthetic Q&amp;A cases now
                          </span>
                          <span className="text-[11px] text-mute block mt-0.5 leading-relaxed">
                            Samples chunks from the collection index and creates question-answer pairs with your configured LLM.
                          </span>
                        </span>
                      </label>

                      {tsAutoGenerate && (
                        <div className="grid grid-cols-1 gap-3 pt-3 border-t border-hair">
                          <div>
                            <label htmlFor="ts-gen-count" className="block font-medium text-ink mb-1.5">
                              Synthetic questions to generate
                            </label>
                            <Select
                              id="ts-gen-count"
                              value={tsGenerateCount}
                              onChange={setTsGenerateCount}
                              options={[
                                { value: "3", label: "3 Synthetic Questions (Quick)" },
                                { value: "5", label: "5 Synthetic Questions" },
                                { value: "10", label: "10 Synthetic Questions" },
                              ]}
                            />
                          </div>

                          <div>
                            <label htmlFor="ts-gen-model" className="block font-medium text-ink mb-1.5">
                              Generator LLM
                            </label>
                            <Select
                              id="ts-gen-model"
                              mono
                              value={resolvedTsGenerateModel}
                              onChange={setTsGenerateModel}
                              emptyText="No chat model configured in Settings"
                              options={judgeOptions}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="px-7 py-4 border-t border-hair bg-sunk/40 flex items-center justify-end gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsNewTestSetOpen(false)}
                      className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink text-xs font-medium cursor-pointer transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isCreatingTs}
                      className="inline-flex h-9 items-center gap-2 px-5 rounded-full bg-ink text-paper hover:opacity-90 disabled:opacity-50 text-xs font-medium cursor-pointer transition-opacity"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>
                        {isCreatingTs
                          ? tsAutoGenerate
                            ? "Creating & generating…"
                            : "Creating…"
                          : "Create test set"}
                      </span>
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
