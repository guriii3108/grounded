"use client";

import React, { useMemo, useState, Suspense } from "react";
import { useParams, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../../../lib/store/app-context";
import { Portal } from "../../../../components/ui/portal";
import { Select } from "../../../../components/ui/select";
import { TestCase } from "../../../../lib/types";
import { buildProviderModels } from "../../../../lib/models";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Sparkles,
  FileText,
  X,
  Check,
} from "lucide-react";

function TestSetDetailContent() {
  const params = useParams();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const testSetId = params.id as string;
  const { testSets, providers, modelRoles, addTestCase, deleteTestCase, generateTestCases } =
    useApp();

  const testSet = testSets.find((ts) => ts.id === testSetId);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generateCount, setGenerateCount] = useState("5");
  const [generateModel, setGenerateModel] = useState("");

  const generatorOptions = useMemo(() => {
    return buildProviderModels(providers)
      .filter((m) => m.capabilities.includes("chat") || m.capabilities.includes("judge"))
      .map((m) => ({
        value: m.id,
        label: `${m.providerName} · ${m.modelName}`,
        hint: m.id === modelRoles.chat ? "Default Generator" : m.providerType,
      }));
  }, [providers, modelRoles.chat]);

  const resolvedGenerateModel = generatorOptions.some((o) => o.value === generateModel)
    ? generateModel
    : generatorOptions.find((o) => o.value === modelRoles.chat)?.value ||
      generatorOptions[0]?.value ||
      "";

  // New test case form state
  const [question, setQuestion] = useState("");
  const [expectedAnswer, setExpectedAnswer] = useState("");
  const [docName, setDocName] = useState("Apple_FY2025_Form_10K.pdf");
  const [page, setPage] = useState(34);
  const [snippet, setSnippet] = useState("");

  // Generated candidate review state
  const [generatedCandidates, setGeneratedCandidates] = useState<TestCase[]>([
    {
      id: "cand-1",
      question: "What were Microsoft's total commercial cloud revenues for Q4?",
      expectedAnswer: "Commercial cloud revenue reached $38.9 billion, an increase of 21% year-over-year.",
      sourceChunkId: "chk-msft-cloud-rev",
      docName: "Microsoft_FY2025_Annual_Report.pdf",
      page: 29,
      snippet: "Commercial cloud revenue was $38.9 billion, up 21% (up 22% in constant currency). Growth was led by Azure and other cloud services revenue growth of 29%.",
    },
    {
      id: "cand-2",
      question: "Did Alphabet disclose any regulatory fines regarding search dominance in the US antitrust trial?",
      expectedAnswer: "Alphabet reported ongoing remedies hearings in US v. Google, with potential structural relief pending judge determination.",
      sourceChunkId: "chk-goog-legal-remedies",
      docName: "Alphabet_2025_10K.pdf",
      page: 62,
      snippet: "In August 2024, the court issued its liability decision finding violations of Section 2 of the Sherman Act. The remedies phase will commence in 2025.",
    },
  ]);

  if (!testSet) {
    return (
      <div className="pt-20 px-6 text-center max-w-md mx-auto">
        <p className="font-serif-display text-3xl text-ink">Test set not found</p>
        <p className="text-xs text-mute mt-2">
          This ground-truth benchmark suite does not exist or may have been removed.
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

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    await addTestCase(testSet.id, {
      question: question.trim(),
      expectedAnswer: expectedAnswer.trim(),
      docName,
      page: Number(page) || 1,
      snippet: snippet.trim() || "Ground truth passage",
      sourceChunkId: `chunk-${testSet.cases.length + 1}`,
    });
    setIsAddOpen(false);
    setQuestion("");
    setExpectedAnswer("");
    setSnippet("");
  };

  const handleGeneratePreview = async () => {
    setGenerateError(null);
    if (!resolvedGenerateModel) {
      setGenerateError("Configure a chat model in Settings first.");
      return;
    }
    setIsGenerating(true);
    try {
      const candidates = await generateTestCases(testSet.id, {
        count: parseInt(generateCount, 10) || 5,
        model: resolvedGenerateModel,
        commit: false,
      });
      setGeneratedCandidates(candidates);
      setIsGenerateOpen(false);
      setIsReviewOpen(true);
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : "Failed to generate test cases.");
    } finally {
      setIsGenerating(false);
    }
  };

  const commitCandidates = async () => {
    for (const c of generatedCandidates) {
      await addTestCase(testSet.id, c);
    }
    setIsReviewOpen(false);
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
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono-numbers uppercase bg-sunk text-mute border border-hair">
            {testSet.source}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div>
            <h1 className="font-serif-display text-4xl sm:text-5xl font-normal tracking-[-0.025em] text-ink leading-[1.02]">
              {testSet.name}
            </h1>
            <p className="text-sm text-mute mt-3 leading-relaxed">
              Collection: <strong className="font-medium text-ink">{testSet.collectionName}</strong>{" "}
              <span className="text-faint">·</span>{" "}
              <span className="font-mono-numbers">{testSet.cases.length}</span> ground-truth test cases
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsGenerateOpen(true)}
              className="inline-flex h-10 items-center gap-2 px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-xs font-medium text-ink transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-mute" />
              <span>Generate cases</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddOpen(true)}
              className="inline-flex h-10 items-center gap-2 px-5 rounded-full bg-ink text-paper text-xs font-medium transition-opacity hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add test case</span>
            </button>
          </div>
        </div>
      </motion.header>

      {/* ── Cases Table ──────────────────────────────────────────── */}
      <section className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-sunk/45 border-b border-hair text-[11px] font-medium text-mute">
              <tr className="h-10">
                <th className="py-2.5 px-6 font-medium w-80">Question</th>
                <th className="py-2.5 px-4 font-medium">Expected answer</th>
                <th className="py-2.5 px-4 font-medium w-52">Source document</th>
                <th className="py-2.5 px-4 font-medium text-center w-20">Page</th>
                <th className="py-2.5 px-6 text-right font-medium w-20">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hair">
              {testSet.cases.map((c) => (
                <tr key={c.id} className="hover:bg-sunk/40 transition-colors">
                  <td className="py-4 px-6 font-medium text-[13px] text-ink">
                    <p className="line-clamp-2 leading-relaxed">{c.question}</p>
                  </td>
                  <td className="py-4 px-4 text-mute">
                    <p className="line-clamp-2 leading-relaxed">{c.expectedAnswer}</p>
                  </td>
                  <td className="py-4 px-4 font-mono-numbers text-[11px] text-ink">
                    <div className="flex items-center gap-1.5 truncate max-w-xs">
                      <FileText className="w-3.5 h-3.5 text-faint shrink-0" />
                      <span className="truncate">{c.docName}</span>
                    </div>
                  </td>
                  <td className="py-4 px-4 text-center font-mono-numbers text-faint tabular-nums">
                    p. {c.page}
                  </td>
                  <td className="py-4 px-6 text-right">
                    <button
                      type="button"
                      onClick={() => deleteTestCase(testSet.id, c.id)}
                      className="grid size-8 ml-auto place-items-center rounded-full text-faint hover:text-neg hover:bg-sunk transition-colors cursor-pointer"
                      title="Delete test case"
                      aria-label={`Delete test case: ${c.question}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add Test Case Modal */}
      {isAddOpen && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]" onClick={() => setIsAddOpen(false)} />
            <div className="relative w-full max-w-lg rounded-[24px] bg-card border border-hair-strong shadow-lift p-6 sm:p-7 z-10 text-xs space-y-5">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-hair">
                <div>
                  <h2 className="font-serif-display text-2xl font-normal text-ink leading-tight">
                    Add test case
                  </h2>
                  <p className="text-xs text-mute mt-0.5">
                    Define a ground-truth question and supporting anchor.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  aria-label="Close modal"
                  className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateCase} className="space-y-4">
                <div>
                  <label className="block font-medium text-ink mb-1.5">
                    Question
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. What were Apple's Services net sales in 2025?"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink placeholder:text-faint outline-none focus:border-ink transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-medium text-ink mb-1.5">
                    Expected answer (ground truth)
                  </label>
                  <textarea
                    rows={2}
                    required
                    placeholder="The factual target answer that evaluates correctness…"
                    value={expectedAnswer}
                    onChange={(e) => setExpectedAnswer(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink placeholder:text-faint outline-none focus:border-ink resize-none transition-colors"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="col-span-2">
                    <label className="block font-medium text-ink mb-1.5">
                      Source document
                    </label>
                    <input
                      type="text"
                      value={docName}
                      onChange={(e) => setDocName(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink font-mono-numbers outline-none focus:border-ink transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-ink mb-1.5">
                      Page
                    </label>
                    <input
                      type="number"
                      value={page}
                      onChange={(e) => setPage(parseInt(e.target.value, 10))}
                      className="w-full h-10 px-3.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink font-mono-numbers outline-none focus:border-ink transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-ink mb-1.5">
                    Source chunk snippet
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Exact supporting passage text…"
                    value={snippet}
                    onChange={(e) => setSnippet(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-[12px] border border-hair bg-sunk/60 text-xs text-ink placeholder:text-faint outline-none focus:border-ink resize-none transition-colors"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-hair">
                  <button
                    type="button"
                    onClick={() => setIsAddOpen(false)}
                    className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink font-medium cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex h-9 items-center px-5 rounded-full bg-ink text-paper font-medium cursor-pointer hover:opacity-90 transition-opacity"
                  >
                    Add case
                  </button>
                </div>
              </form>
            </div>
          </div>
        </Portal>
      )}

      {/* Generate Cases Modal */}
      {isGenerateOpen && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]" onClick={() => setIsGenerateOpen(false)} />
            <div className="relative w-full max-w-md rounded-[24px] bg-card border border-hair-strong shadow-lift p-6 sm:p-7 z-10 text-xs space-y-5">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-hair">
                <div className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-[11px] bg-ink text-paper">
                    <Sparkles className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="font-serif-display text-2xl font-normal text-ink leading-tight">
                      Synthetic QA generation
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsGenerateOpen(false)}
                  aria-label="Close modal"
                  className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-mute leading-relaxed">
                Samples chunks from this collection and uses an LLM to generate paired ground-truth questions and answers with source anchors.
              </p>

              {generateError && (
                <div className="p-3 rounded-[12px] border border-neg/30 bg-neg/5 text-neg leading-relaxed">
                  {generateError}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label htmlFor="generate-count" className="block font-medium text-ink mb-1.5">
                    Number of test pairs
                  </label>
                  <Select
                    id="generate-count"
                    value={generateCount}
                    onChange={setGenerateCount}
                    options={[
                      { value: "5", label: "5 Synthetic Questions" },
                      { value: "10", label: "10 Synthetic Questions" },
                      { value: "20", label: "20 Synthetic Questions" },
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="generate-model" className="block font-medium text-ink mb-1.5">
                    Generation model
                  </label>
                  <Select
                    id="generate-model"
                    mono
                    value={resolvedGenerateModel}
                    onChange={setGenerateModel}
                    emptyText="No chat model configured in Settings"
                    options={generatorOptions}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-hair">
                <button
                  type="button"
                  onClick={() => setIsGenerateOpen(false)}
                  className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink font-medium cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => void handleGeneratePreview()}
                  className="inline-flex h-9 items-center px-5 rounded-full bg-ink text-paper font-medium cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {isGenerating ? "Generating…" : "Generate & review"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* Review Generated Cases Modal */}
      {isReviewOpen && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]" onClick={() => setIsReviewOpen(false)} />
            <div className="relative w-full max-w-2xl rounded-[24px] bg-card border border-hair-strong shadow-lift p-6 sm:p-7 z-10 text-xs space-y-4 max-h-[85vh] flex flex-col">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-hair shrink-0">
                <div>
                  <h2 className="font-serif-display text-2xl font-normal text-ink leading-tight">
                    Review generated cases
                  </h2>
                  <p className="text-xs text-mute mt-0.5">
                    Review candidates before committing them into the gold benchmark dataset.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsReviewOpen(false)}
                  aria-label="Close modal"
                  className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3">
                {generatedCandidates.map((cand, i) => (
                  <div
                    key={cand.id}
                    className="p-4 rounded-[16px] border border-hair bg-sunk/60 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-ink">
                        Candidate #{i + 1}
                      </span>
                      <span className="font-mono-numbers text-[11px] text-faint">
                        {cand.docName} (p. {cand.page})
                      </span>
                    </div>
                    <p className="font-medium text-xs text-ink">
                      Q: {cand.question}
                    </p>
                    <p className="text-mute text-xs leading-relaxed">
                      Expected: {cand.expectedAnswer}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-hair shrink-0">
                <button
                  type="button"
                  onClick={() => setIsReviewOpen(false)}
                  className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink font-medium cursor-pointer transition-colors"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={commitCandidates}
                  className="inline-flex h-9 items-center gap-1.5 px-5 rounded-full bg-ink text-paper font-medium cursor-pointer hover:opacity-90 transition-opacity"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Accept & add {generatedCandidates.length} cases</span>
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}

export default function TestSetDetailPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-mute">Loading test set…</div>}>
      <TestSetDetailContent />
    </Suspense>
  );
}
