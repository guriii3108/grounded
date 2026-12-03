"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  BackgroundJob,
  Collection,
  DocumentItem,
  EvalRun,
  PipelineConfig,
  Provider,
  ProviderType,
  TestCase,
  TestSet,
} from "../types";
import {
  initialActiveJobs,
  initialCollections,
  initialEvalRuns,
  initialProviders,
  initialTestSets,
  pipelineConfigs as initialConfigs,
} from "../data/mock-data";
import { apiClient, ProviderProbeResponse } from "../api/client";

export interface AddProviderInput {
  name: string;
  type: ProviderType;
  baseUrl: string;
  apiKey?: string;
  apiKeyMasked?: string;
  status?: Provider["status"];
  latencyMs?: number;
  models?: Provider["models"];
}

interface AppContextType {
  collections: Collection[];
  providers: Provider[];
  configs: PipelineConfig[];
  testSets: TestSet[];
  evalRuns: EvalRun[];
  activeJobs: BackgroundJob[];
  backendConnected: boolean;
  isHydrating: boolean;
  theme: "dark" | "light";
  toggleTheme: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  refreshAll: () => Promise<void>;
  addCollection: (
    name: string,
    description: string,
    embeddingModel: string
  ) => Promise<Collection>;
  deleteCollection: (id: string) => Promise<void>;
  createCollectionIndex: (
    collectionId: string,
    body: {
      name: string;
      chunkSize: number;
      chunkOverlap: number;
      embeddingModel: string;
      setAsDefault?: boolean;
    }
  ) => Promise<void>;
  addDocument: (
    collectionId: string,
    file: File | { name: string; size: number }
  ) => Promise<void>;
  deleteDocument: (collectionId: string, docId: string) => Promise<void>;
  retryDocument: (collectionId: string, docId: string) => Promise<void>;
  addProvider: (provider: AddProviderInput) => Promise<Provider>;
  addProviderModel: (
    providerId: string,
    model: Provider["models"][number]
  ) => Promise<Provider>;
  probeProvider: (body: {
    type: ProviderType;
    baseUrl: string;
    apiKey?: string;
  }) => Promise<ProviderProbeResponse>;
  deleteProvider: (providerId: string) => Promise<void>;
  testProviderConnection: (
    providerId: string
  ) => Promise<{ success: boolean; latencyMs: number }>;
  modelRoles: { chat: string; embedding: string; judge: string };
  updateModelRoles: (
    roles: Partial<{ chat: string; embedding: string; judge: string }>
  ) => Promise<void>;
  savePipelineConfig: (
    cfg: Omit<PipelineConfig, "id">
  ) => Promise<PipelineConfig>;
  createEvalRun: (params: {
    collectionId: string;
    testSetId: string;
    configId: string;
    judgeModel: string;
  }) => Promise<EvalRun>;
  cancelEvalRun: (runId: string) => Promise<void>;
  createTestSet: (body: {
    name: string;
    collectionId: string;
    source?: TestSet["source"];
  }) => Promise<TestSet>;
  deleteTestSet: (testSetId: string) => Promise<void>;
  addTestCase: (
    testSetId: string,
    testCase: Omit<TestCase, "id">
  ) => Promise<TestCase>;
  deleteTestCase: (testSetId: string, caseId: string) => Promise<void>;
  generateTestCases: (
    testSetId: string,
    params: { count: number; model: string; commit?: boolean }
  ) => Promise<TestCase[]>;
  loadSampleDataset: () => Promise<void>;
}

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [collections, setCollections] = useState<Collection[]>(initialCollections);
  const [providers, setProviders] = useState<Provider[]>(initialProviders);
  const [configs, setConfigs] = useState<PipelineConfig[]>(initialConfigs);
  const [testSets, setTestSets] = useState<TestSet[]>(initialTestSets);
  const [evalRuns, setEvalRuns] = useState<EvalRun[]>(initialEvalRuns);
  const [activeJobs, setActiveJobs] = useState<BackgroundJob[]>(initialActiveJobs);
  const [backendConnected, setBackendConnected] = useState(false);
  const [isHydrating, setIsHydrating] = useState(true);

  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const [modelRoles, setModelRoles] = useState({
    chat: "openai/gpt-4o",
    embedding: "openai/text-embedding-3-small",
    judge: "anthropic/claude-3-7-sonnet",
  });

  const hadActiveJobsRef = useRef(false);

  const refreshAll = useCallback(async () => {
    const [cols, provs, cfgs, ts, runs, roles, jobs] = await Promise.all([
      apiClient.listCollections(),
      apiClient.listProviders(),
      apiClient.listPipelineConfigs(),
      apiClient.listTestSets(),
      apiClient.listEvalRuns(),
      apiClient.getModelRoles(),
      apiClient.listJobs(),
    ]);
    setCollections(cols);
    setProviders(provs);
    setConfigs(cfgs);
    setTestSets(ts);
    setEvalRuns(runs);
    setModelRoles({
      chat: roles.chat,
      embedding: roles.embedding,
      judge: roles.judge,
    });
    setActiveJobs(jobs);
  }, []);

  // Hydrate from FastAPI backend on mount (fallback gracefully to mock data if offline)
  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const health = await apiClient.checkHealth();
        if (!active) return;
        if (health) {
          setBackendConnected(true);
          await refreshAll();
        } else {
          setBackendConnected(false);
        }
      } catch {
        if (active) setBackendConnected(false);
      } finally {
        if (active) setIsHydrating(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [refreshAll]);

  // Poll jobs & live entities while backend has running jobs
  useEffect(() => {
    if (!backendConnected) return;

    if (activeJobs.length === 0) {
      if (hadActiveJobsRef.current) {
        hadActiveJobsRef.current = false;
        void refreshAll();
      }
      return;
    }

    hadActiveJobsRef.current = true;
    const timer = window.setInterval(async () => {
      try {
        const [jobs, cols, runs] = await Promise.all([
          apiClient.listJobs(),
          apiClient.listCollections(),
          apiClient.listEvalRuns(),
        ]);
        setActiveJobs(jobs);
        setCollections(cols);
        setEvalRuns(runs);
      } catch {
        /* transient poll error */
      }
    }, 1500);

    return () => window.clearInterval(timer);
  }, [backendConnected, activeJobs.length, refreshAll]);

  // Restore persisted theme on mount without hydration mismatch
  useEffect(() => {
    let raf = 0;
    try {
      const saved = window.localStorage.getItem("grounded-theme");
      if (saved === "dark" || saved === "light") {
        raf = window.requestAnimationFrame(() => setTheme(saved));
      }
    } catch {
      /* storage unavailable */
    }
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  // Theme synchronization with html class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [theme]);

  // Global keyboard shortcuts (⌘K for palette, [ for sidebar)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
      if (
        e.key === "[" &&
        !["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)
      ) {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
      if (e.key === "Escape") {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem("grounded-theme", next);
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  };

  const addCollection = async (
    name: string,
    description: string,
    embeddingModel: string
  ): Promise<Collection> => {
    if (backendConnected) {
      const created = await apiClient.createCollection({
        name,
        description,
        embeddingModel: embeddingModel || "openai/text-embedding-3-small",
      });
      setCollections((prev) => [created, ...prev]);
      return created;
    }

    const newCol: Collection = {
      id: `col-${Date.now()}`,
      name,
      description: description || "Custom document collection for RAG grounding.",
      documentsCount: 0,
      chunksCount: 0,
      lastIndexedAt: new Date().toISOString(),
      activeEmbeddingModel: embeddingModel || "openai/text-embedding-3-small",
      indexes: [
        {
          id: `idx-${Date.now()}`,
          name: "Default Hybrid 512/64",
          chunkSize: 512,
          chunkOverlap: 64,
          embeddingModel: embeddingModel || "openai/text-embedding-3-small",
          dimension: 1536,
          docCount: 0,
          chunkCount: 0,
          isDefault: true,
          createdAt: new Date().toISOString(),
        },
      ],
      documents: [],
    };
    setCollections((prev) => [newCol, ...prev]);
    return newCol;
  };

  const deleteCollection = async (id: string): Promise<void> => {
    if (backendConnected) {
      await apiClient.deleteCollection(id);
    }
    setCollections((prev) => prev.filter((c) => c.id !== id));
  };

  const createCollectionIndex = async (
    collectionId: string,
    body: {
      name: string;
      chunkSize: number;
      chunkOverlap: number;
      embeddingModel: string;
      setAsDefault?: boolean;
    }
  ): Promise<void> => {
    if (backendConnected) {
      await apiClient.createCollectionIndex(collectionId, body);
      const updated = await apiClient.getCollection(collectionId);
      setCollections((prev) => prev.map((c) => (c.id === collectionId ? updated : c)));
      return;
    }
    setCollections((prev) =>
      prev.map((c) =>
        c.id === collectionId
          ? {
              ...c,
              activeEmbeddingModel: body.embeddingModel,
              indexes: [
                {
                  id: `idx-${Date.now()}`,
                  name: body.name,
                  chunkSize: body.chunkSize,
                  chunkOverlap: body.chunkOverlap,
                  embeddingModel: body.embeddingModel,
                  dimension: body.embeddingModel.startsWith("local/") ? 384 : 1536,
                  docCount: 0,
                  chunkCount: 0,
                  isDefault: body.setAsDefault ?? true,
                  createdAt: new Date().toISOString(),
                },
                ...c.indexes.map((i) => ({ ...i, isDefault: false })),
              ],
            }
          : c
      )
    );
  };

  const deleteDocument = async (collectionId: string, docId: string): Promise<void> => {
    if (backendConnected) {
      await apiClient.deleteDocument(collectionId, docId);
      const updated = await apiClient.getCollection(collectionId);
      setCollections((prev) => prev.map((c) => (c.id === collectionId ? updated : c)));
      return;
    }
    setCollections((prev) =>
      prev.map((c) =>
        c.id === collectionId
          ? {
              ...c,
              documentsCount: Math.max(0, c.documentsCount - 1),
              documents: c.documents.filter((d) => d.id !== docId),
            }
          : c
      )
    );
  };

  const addDocument = async (
    collectionId: string,
    file: File | { name: string; size: number }
  ): Promise<void> => {
    if (backendConnected && file instanceof File) {
      const uploaded = await apiClient.uploadDocument(collectionId, file);
      setCollections((prev) =>
        prev.map((col) =>
          col.id === collectionId
            ? {
                ...col,
                documentsCount: col.documentsCount + 1,
                documents: [uploaded, ...col.documents],
              }
            : col
        )
      );
      const jobs = await apiClient.listJobs();
      setActiveJobs(jobs);
      return;
    }

    const ext = file.name.split(".").pop()?.toLowerCase() || "txt";
    const docType: DocumentItem["type"] = ["pdf", "docx", "md", "txt"].includes(ext)
      ? (ext as DocumentItem["type"])
      : "pdf";

    const newDocId = `doc-${Date.now()}`;
    const newDoc: DocumentItem = {
      id: newDocId,
      name: file.name,
      type: docType,
      sizeBytes: file.size,
      pages: Math.max(1, Math.round(file.size / 45000)),
      chunksCount: 0,
      status: "processing",
      progressPercent: 15,
      addedAt: new Date().toISOString(),
    };

    setCollections((prev) =>
      prev.map((col) => {
        if (col.id !== collectionId) return col;
        return {
          ...col,
          documentsCount: col.documentsCount + 1,
          documents: [newDoc, ...col.documents],
        };
      })
    );

    const newJob: BackgroundJob = {
      id: `job-ingest-${newDocId}`,
      type: "ingestion",
      title: `Ingesting ${file.name}`,
      target: collectionId,
      progress: 25,
      status: "running",
      startedAt: new Date().toISOString(),
    };
    setActiveJobs((prev) => [newJob, ...prev]);

    setTimeout(() => {
      setCollections((prev) =>
        prev.map((col) => {
          if (col.id !== collectionId) return col;
          return {
            ...col,
            chunksCount: col.chunksCount + 140,
            documents: col.documents.map((d) =>
              d.id === newDocId
                ? { ...d, status: "ready", progressPercent: 100, chunksCount: 140 }
                : d
            ),
          };
        })
      );
      setActiveJobs((prev) => prev.filter((j) => j.id !== newJob.id));
    }, 4000);
  };

  const retryDocument = async (collectionId: string, docId: string): Promise<void> => {
    if (backendConnected) {
      const updated = await apiClient.retryDocument(collectionId, docId);
      setCollections((prev) =>
        prev.map((col) =>
          col.id === collectionId
            ? {
                ...col,
                documents: col.documents.map((d) => (d.id === docId ? updated : d)),
              }
            : col
        )
      );
      const jobs = await apiClient.listJobs();
      setActiveJobs(jobs);
      return;
    }

    setCollections((prev) =>
      prev.map((col) => {
        if (col.id !== collectionId) return col;
        return {
          ...col,
          documents: col.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  status: "processing",
                  progressPercent: 20,
                  errorMessage: undefined,
                }
              : d
          ),
        };
      })
    );

    setTimeout(() => {
      setCollections((prev) =>
        prev.map((col) => {
          if (col.id !== collectionId) return col;
          return {
            ...col,
            documents: col.documents.map((d) =>
              d.id === docId
                ? { ...d, status: "ready", progressPercent: 100, chunksCount: 320 }
                : d
            ),
          };
        })
      );
    }, 2500);
  };

  const addProvider = async (provider: AddProviderInput): Promise<Provider> => {
    if (backendConnected) {
      const created = await apiClient.createProvider({
        name: provider.name,
        type: provider.type,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey ?? "",
        models: provider.models,
      });
      setProviders((prev) => [...prev, created]);
      return created;
    }

    const models = provider.models ?? [
      {
        id: `${provider.type}-default-chat`,
        name: `${provider.name} Chat`,
        capabilities: ["chat", "judge"],
      },
    ];
    const newProv: Provider = {
      id: `prov-${Date.now()}`,
      name: provider.name,
      type: provider.type,
      baseUrl: provider.baseUrl,
      apiKeyMasked:
        provider.apiKeyMasked ??
        (provider.apiKey ? `••••sk-${provider.apiKey.slice(-4)}` : "local-no-key"),
      status: provider.status ?? "connected",
      latencyMs: provider.latencyMs ?? 110,
      modelsCount: models.length,
      models,
    };
    setProviders((prev) => [...prev, newProv]);
    return newProv;
  };

  const addProviderModel = async (
    providerId: string,
    model: Provider["models"][number]
  ): Promise<Provider> => {
    if (backendConnected) {
      const updated = await apiClient.addProviderModel(providerId, model);
      setProviders((prev) => prev.map((p) => (p.id === providerId ? updated : p)));
      return updated;
    }
    let updatedProv: Provider | undefined;
    setProviders((prev) =>
      prev.map((p) => {
        if (p.id !== providerId) return p;
        const nextModels = [...p.models.filter((m) => m.id !== model.id), model];
        updatedProv = { ...p, models: nextModels, modelsCount: nextModels.length };
        return updatedProv;
      })
    );
    return updatedProv as Provider;
  };

  const probeProvider = async (body: {
    type: ProviderType;
    baseUrl: string;
    apiKey?: string;
  }): Promise<ProviderProbeResponse> => {
    if (backendConnected) {
      return apiClient.probeProvider(body);
    }
    await new Promise((r) => setTimeout(r, 450));
    return { success: true, latencyMs: 55, models: [] };
  };

  const deleteProvider = async (providerId: string): Promise<void> => {
    if (backendConnected) {
      await apiClient.deleteProvider(providerId);
    }
    setProviders((prev) => prev.filter((p) => p.id !== providerId));
  };

  const testProviderConnection = async (
    providerId: string
  ): Promise<{ success: boolean; latencyMs: number }> => {
    if (backendConnected) {
      const result = await apiClient.testProvider(providerId);
      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId
            ? {
                ...p,
                status: result.status,
                latencyMs: result.latencyMs,
                modelsCount: result.modelsCount,
                models: result.models,
              }
            : p
        )
      );
      return { success: result.success, latencyMs: result.latencyMs };
    }

    await new Promise((r) => setTimeout(r, 600));
    const latency = Math.floor(Math.random() * 80) + 40;
    setProviders((prev) =>
      prev.map((p) =>
        p.id === providerId ? { ...p, status: "connected", latencyMs: latency } : p
      )
    );
    return { success: true, latencyMs: latency };
  };

  const updateModelRoles = async (
    roles: Partial<{ chat: string; embedding: string; judge: string }>
  ): Promise<void> => {
    if (backendConnected) {
      const updated = await apiClient.updateModelRoles(roles);
      setModelRoles({
        chat: updated.chat,
        embedding: updated.embedding,
        judge: updated.judge,
      });
      return;
    }
    setModelRoles((prev) => ({ ...prev, ...roles }));
  };

  const savePipelineConfig = async (
    cfg: Omit<PipelineConfig, "id">
  ): Promise<PipelineConfig> => {
    if (backendConnected) {
      const created = await apiClient.createPipelineConfig(cfg);
      setConfigs((prev) => [created, ...prev]);
      return created;
    }

    const newCfg: PipelineConfig = {
      ...cfg,
      id: `cfg-${Date.now()}`,
    };
    setConfigs((prev) => [newCfg, ...prev]);
    return newCfg;
  };

  const createEvalRun = async ({
    collectionId,
    testSetId,
    configId,
    judgeModel,
  }: {
    collectionId: string;
    testSetId: string;
    configId: string;
    judgeModel: string;
  }): Promise<EvalRun> => {
    if (backendConnected) {
      const created = await apiClient.createEvalRun({
        collectionId,
        testSetId,
        configId,
        judgeModel,
      });
      setEvalRuns((prev) => [created, ...prev]);
      const jobs = await apiClient.listJobs();
      setActiveJobs(jobs);
      return created;
    }

    const col = collections.find((c) => c.id === collectionId) || collections[0];
    const ts = testSets.find((t) => t.id === testSetId) || testSets[0];
    const cfg = configs.find((c) => c.id === configId) || configs[0];

    const newRunId = `run-${Date.now()}`;
    const newRun: EvalRun = {
      id: newRunId,
      name: `v0.9.${evalRuns.length + 1}-${cfg.chat_model.split("/")[1] || "eval"}-${cfg.retrieval_mode}`,
      collectionId: col.id,
      collectionName: col.name,
      testSetId: ts.id,
      testSetName: ts.name,
      config: cfg,
      judgeModel,
      status: "running",
      progressPercent: 35,
      recallAtK: 0.89,
      mrr: 0.83,
      faithfulness: 0.86,
      answerRelevance: 0.88,
      p95LatencyMs: 1650,
      tokenCostUsd: 0.28,
      startedAt: new Date().toISOString(),
      results: initialEvalRuns[0].results.map((r) => ({
        ...r,
        id: `res-gen-${Math.random()}`,
      })),
    };

    setEvalRuns((prev) => [newRun, ...prev]);

    const newJob: BackgroundJob = {
      id: `job-eval-${newRunId}`,
      type: "eval",
      title: `Eval Run: ${newRun.name}`,
      target: ts.name,
      progress: 40,
      status: "running",
      startedAt: new Date().toISOString(),
    };
    setActiveJobs((prev) => [newJob, ...prev]);

    setTimeout(() => {
      setEvalRuns((prev) =>
        prev.map((r) =>
          r.id === newRunId
            ? {
                ...r,
                status: "completed",
                progressPercent: 100,
                completedAt: new Date().toISOString(),
              }
            : r
        )
      );
      setActiveJobs((prev) => prev.filter((j) => j.id !== newJob.id));
    }, 5000);

    return newRun;
  };

  const cancelEvalRun = async (runId: string): Promise<void> => {
    if (backendConnected) {
      const updated = await apiClient.cancelEvalRun(runId);
      setEvalRuns((prev) => prev.map((r) => (r.id === runId ? updated : r)));
      const jobs = await apiClient.listJobs();
      setActiveJobs(jobs);
      return;
    }

    setEvalRuns((prev) =>
      prev.map((r) => (r.id === runId ? { ...r, status: "cancelled" } : r))
    );
    setActiveJobs((prev) => prev.filter((j) => j.id !== `job-eval-${runId}`));
  };

  const createTestSet = async (body: {
    name: string;
    collectionId: string;
    source?: TestSet["source"];
  }): Promise<TestSet> => {
    if (backendConnected) {
      const created = await apiClient.createTestSet(body);
      setTestSets((prev) => [created, ...prev]);
      return created;
    }

    const col = collections.find((c) => c.id === body.collectionId);
    const created: TestSet = {
      id: `ts-${Date.now()}`,
      name: body.name.trim(),
      collectionId: body.collectionId,
      collectionName: col?.name || body.collectionId,
      source: body.source || "manual",
      caseCount: 0,
      createdAt: new Date().toISOString(),
      cases: [],
    };
    setTestSets((prev) => [created, ...prev]);
    return created;
  };

  const deleteTestSet = async (testSetId: string): Promise<void> => {
    if (backendConnected) {
      await apiClient.deleteTestSet(testSetId);
    }
    setTestSets((prev) => prev.filter((ts) => ts.id !== testSetId));
  };

  const addTestCase = async (
    testSetId: string,
    testCase: Omit<TestCase, "id">
  ): Promise<TestCase> => {
    const created: TestCase = backendConnected
      ? await apiClient.addTestCase(testSetId, testCase)
      : { ...testCase, id: `tc-${Date.now()}` };

    setTestSets((prev) =>
      prev.map((ts) =>
        ts.id === testSetId
          ? { ...ts, caseCount: ts.caseCount + 1, cases: [created, ...ts.cases] }
          : ts
      )
    );
    return created;
  };

  const deleteTestCase = async (testSetId: string, caseId: string): Promise<void> => {
    if (backendConnected) {
      await apiClient.deleteTestCase(testSetId, caseId);
    }
    setTestSets((prev) =>
      prev.map((ts) =>
        ts.id === testSetId
          ? {
              ...ts,
              caseCount: Math.max(0, ts.caseCount - 1),
              cases: ts.cases.filter((c) => c.id !== caseId),
            }
          : ts
      )
    );
  };

  const generateTestCases = async (
    testSetId: string,
    params: { count: number; model: string; commit?: boolean }
  ): Promise<TestCase[]> => {
    if (backendConnected) {
      const generated = await apiClient.generateTestCases(testSetId, params);
      if (params.commit && generated.length > 0) {
        setTestSets((prev) =>
          prev.map((ts) =>
            ts.id === testSetId
              ? {
                  ...ts,
                  caseCount: ts.caseCount + generated.length,
                  cases: [...generated, ...ts.cases],
                }
              : ts
          )
        );
      }
      return generated;
    }
    return [
      {
        id: "cand-1",
        question: "What were Microsoft's total commercial cloud revenues for Q4?",
        expectedAnswer:
          "Commercial cloud revenue reached $38.9 billion, an increase of 21% year-over-year.",
        sourceChunkId: "chk-msft-cloud-rev",
        docName: "Microsoft_FY2025_Annual_Report.pdf",
        page: 29,
        snippet:
          "Commercial cloud revenue was $38.9 billion, up 21% (up 22% in constant currency).",
      },
      {
        id: "cand-2",
        question:
          "Did Alphabet disclose any regulatory fines regarding search dominance in the US antitrust trial?",
        expectedAnswer:
          "Alphabet reported ongoing remedies hearings in US v. Google, with potential structural relief pending judge determination.",
        sourceChunkId: "chk-goog-legal-remedies",
        docName: "Alphabet_2025_10K.pdf",
        page: 62,
        snippet:
          "In August 2024, the court issued its liability decision finding violations of Section 2 of the Sherman Act.",
      },
    ];
  };

  const loadSampleDataset = async (): Promise<void> => {
    if (backendConnected) {
      await apiClient.seedSampleDataset();
      await refreshAll();
      return;
    }
    setCollections(initialCollections);
    setTestSets(initialTestSets);
    setEvalRuns(initialEvalRuns);
  };

  return (
    <AppContext.Provider
      value={{
        collections,
        providers,
        configs,
        testSets,
        evalRuns,
        activeJobs,
        backendConnected,
        isHydrating,
        theme,
        toggleTheme,
        sidebarCollapsed,
        setSidebarCollapsed,
        commandPaletteOpen,
        setCommandPaletteOpen,
        refreshAll,
        addCollection,
        deleteCollection,
        createCollectionIndex,
        addDocument,
        deleteDocument,
        retryDocument,
        addProvider,
        addProviderModel,
        probeProvider,
        deleteProvider,
        testProviderConnection,
        modelRoles,
        updateModelRoles,
        savePipelineConfig,
        createEvalRun,
        cancelEvalRun,
        createTestSet,
        deleteTestSet,
        addTestCase,
        deleteTestCase,
        generateTestCases,
        loadSampleDataset,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return context;
}
