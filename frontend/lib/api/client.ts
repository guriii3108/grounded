import {
  BackgroundJob,
  ChatMessage,
  Collection,
  DocumentItem,
  EvalRun,
  PipelineConfig,
  Provider,
  ProviderType,
  RetrievedChunk,
  TestCase,
  TestSet,
} from "../types";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const headers: Record<string, string> = isFormData
    ? {}
    : { "Content-Type": "application/json" };

  const resp = await fetch(path, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  if (!resp.ok) {
    let detail = `Request failed (${resp.status})`;
    try {
      const errBody = (await resp.json()) as {
        detail?:
          | string
          | Array<{ loc?: Array<string | number>; msg?: string }>
          | Record<string, unknown>;
      };
      if (typeof errBody.detail === "string" && errBody.detail.trim()) {
        detail = errBody.detail;
      } else if (Array.isArray(errBody.detail)) {
        const messages = errBody.detail
          .map((item) => {
            const loc = Array.isArray(item.loc)
              ? item.loc.filter((part) => part !== "body").join(".")
              : "";
            const msg = item.msg || "Invalid value";
            return loc ? `${loc}: ${msg}` : msg;
          })
          .filter(Boolean);
        if (messages.length > 0) detail = messages.join("; ");
      } else if (errBody.detail && typeof errBody.detail === "object") {
        detail = JSON.stringify(errBody.detail);
      }
    } catch {
      /* non-json error body */
    }
    throw new ApiError(resp.status, detail);
  }

  if (resp.status === 204) {
    return undefined as T;
  }
  return (await resp.json()) as T;
}

export interface HealthStatus {
  status: "ok" | "degraded";
  version: string;
  database: "ok" | "error";
  redis: "ok" | "error";
}

export interface ModelRolesResponse {
  chat: string;
  embedding: string;
  judge: string;
  warning?: string | null;
}

export interface ProviderProbeResponse {
  success: boolean;
  latencyMs: number;
  models: Provider["models"];
  error?: string | null;
}

export interface ProviderTestResponse {
  success: boolean;
  latencyMs: number;
  status: Provider["status"];
  modelsCount: number;
  models: Provider["models"];
  error?: string | null;
}

export interface ConversationItem {
  id: string;
  collectionId: string;
  title: string;
  createdAt: string;
  messages: ChatMessage[];
}

export const apiClient = {
  async checkHealth(timeoutMs = 2000): Promise<HealthStatus | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await apiFetch<HealthStatus>("/api/health", { signal: controller.signal });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  },

  // Providers & Settings
  listProviders: () => apiFetch<Provider[]>("/api/providers"),
  createProvider: (body: {
    name: string;
    type: ProviderType;
    baseUrl: string;
    apiKey?: string;
    models?: Provider["models"];
    autoDiscover?: boolean;
  }) =>
    apiFetch<Provider>("/api/providers", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  probeProvider: (body: { type: ProviderType; baseUrl: string; apiKey?: string }) =>
    apiFetch<ProviderProbeResponse>("/api/providers/probe", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  testProvider: (providerId: string) =>
    apiFetch<ProviderTestResponse>(`/api/providers/${providerId}/test`, {
      method: "POST",
    }),
  deleteProvider: (providerId: string) =>
    apiFetch<void>(`/api/providers/${providerId}`, { method: "DELETE" }),
  addProviderModel: (
    providerId: string,
    model: Provider["models"][number]
  ) =>
    apiFetch<Provider>(`/api/providers/${providerId}/models`, {
      method: "POST",
      body: JSON.stringify(model),
    }),

  getModelRoles: () => apiFetch<ModelRolesResponse>("/api/settings/roles"),
  updateModelRoles: (roles: Partial<{ chat: string; embedding: string; judge: string }>) =>
    apiFetch<ModelRolesResponse>("/api/settings/roles", {
      method: "PUT",
      body: JSON.stringify(roles),
    }),

  // Collections & Documents
  listCollections: () => apiFetch<Collection[]>("/api/collections"),
  getCollection: (id: string) => apiFetch<Collection>(`/api/collections/${id}`),
  createCollection: (body: {
    name: string;
    description: string;
    embeddingModel: string;
    chunkSize?: number;
    chunkOverlap?: number;
  }) =>
    apiFetch<Collection>("/api/collections", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateCollection: (id: string, body: { name?: string; description?: string }) =>
    apiFetch<Collection>(`/api/collections/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteCollection: (id: string) =>
    apiFetch<void>(`/api/collections/${id}`, { method: "DELETE" }),
  createCollectionIndex: (
    collectionId: string,
    body: {
      name: string;
      chunkSize: number;
      chunkOverlap: number;
      embeddingModel: string;
      setAsDefault?: boolean;
    }
  ) =>
    apiFetch<Collection["indexes"][number]>(`/api/collections/${collectionId}/indexes`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  uploadDocument: (collectionId: string, file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiFetch<DocumentItem>(`/api/collections/${collectionId}/documents`, {
      method: "POST",
      body: formData,
    });
  },
  addDocumentUrl: (collectionId: string, url: string, name?: string) =>
    apiFetch<DocumentItem>(`/api/collections/${collectionId}/documents/url`, {
      method: "POST",
      body: JSON.stringify({ url, name }),
    }),
  retryDocument: (collectionId: string, docId: string) =>
    apiFetch<DocumentItem>(`/api/collections/${collectionId}/documents/${docId}/retry`, {
      method: "POST",
    }),
  deleteDocument: (collectionId: string, docId: string) =>
    apiFetch<void>(`/api/collections/${collectionId}/documents/${docId}`, {
      method: "DELETE",
    }),

  // Pipeline Configs & Conversations
  listPipelineConfigs: () => apiFetch<PipelineConfig[]>("/api/pipeline-configs"),
  createPipelineConfig: (cfg: Omit<PipelineConfig, "id">) =>
    apiFetch<PipelineConfig>("/api/pipeline-configs", {
      method: "POST",
      body: JSON.stringify(cfg),
    }),
  listConversations: (collectionId: string) =>
    apiFetch<ConversationItem[]>(`/api/collections/${collectionId}/conversations`),

  // Test Sets & Eval Runs
  listTestSets: () => apiFetch<TestSet[]>("/api/test-sets"),
  createTestSet: (body: {
    name: string;
    collectionId: string;
    source?: TestSet["source"];
    cases?: Array<Omit<TestCase, "id">>;
  }) =>
    apiFetch<TestSet>("/api/test-sets", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteTestSet: (testSetId: string) =>
    apiFetch<void>(`/api/test-sets/${testSetId}`, {
      method: "DELETE",
    }),
  addTestCase: (testSetId: string, testCase: Omit<TestCase, "id">) =>
    apiFetch<TestCase>(`/api/test-sets/${testSetId}/cases`, {
      method: "POST",
      body: JSON.stringify(testCase),
    }),
  deleteTestCase: (testSetId: string, caseId: string) =>
    apiFetch<void>(`/api/test-sets/${testSetId}/cases/${caseId}`, {
      method: "DELETE",
    }),
  generateTestCases: (
    testSetId: string,
    body: { count: number; model: string; commit?: boolean }
  ) =>
    apiFetch<TestCase[]>(`/api/test-sets/${testSetId}/generate`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  listEvalRuns: () => apiFetch<EvalRun[]>("/api/eval-runs"),
  getEvalRun: (runId: string) => apiFetch<EvalRun>(`/api/eval-runs/${runId}`),
  createEvalRun: (body: {
    collectionId: string;
    testSetId: string;
    configId: string;
    judgeModel: string;
    name?: string;
  }) =>
    apiFetch<EvalRun>("/api/eval-runs", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cancelEvalRun: (runId: string) =>
    apiFetch<EvalRun>(`/api/eval-runs/${runId}/cancel`, { method: "POST" }),

  // Background Jobs & Seed
  listJobs: () => apiFetch<BackgroundJob[]>("/api/jobs"),
  seedSampleDataset: () =>
    apiFetch<{ seeded: boolean; message: string }>("/api/seed", { method: "POST" }),

  // Grounded Chat SSE Stream
  async streamChat(
    collectionId: string,
    body: {
      query: string;
      conversationId?: string | null;
      config: {
        retrieval_mode: PipelineConfig["retrieval_mode"];
        top_k: number;
        score_threshold: number;
        chat_model: string;
        temperature: number;
        system_prompt_template: string;
      };
    },
    handlers: {
      signal?: AbortSignal;
      onMeta?: (data: {
        conversationId: string;
        userMessageId: string;
        retrievedChunks: RetrievedChunk[];
      }) => void;
      onToken?: (text: string) => void;
      onDone?: (message: ChatMessage) => void;
      onError?: (detail: string) => void;
    }
  ): Promise<void> {
    const resp = await fetch(`/api/collections/${collectionId}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: handlers.signal,
    });

    if (!resp.ok || !resp.body) {
      throw new ApiError(resp.status, `Chat stream failed (${resp.status})`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const dispatchBlock = (block: string) => {
      let eventName = "";
      let dataRaw = "";
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataRaw += line.slice(5).trim();
        }
      }
      if (!eventName || !dataRaw) return;

      const parsed = JSON.parse(dataRaw) as Record<string, unknown>;
      if (eventName === "meta" && handlers.onMeta) {
        handlers.onMeta(
          parsed as {
            conversationId: string;
            userMessageId: string;
            retrievedChunks: RetrievedChunk[];
          }
        );
      } else if (eventName === "token" && handlers.onToken) {
        handlers.onToken(String(parsed.text ?? ""));
      } else if (eventName === "done" && handlers.onDone) {
        handlers.onDone(parsed.message as ChatMessage);
      } else if (eventName === "error" && handlers.onError) {
        handlers.onError(String(parsed.detail ?? "Chat streaming error"));
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        if (block.trim()) dispatchBlock(block);
      }
    }

    if (buffer.trim()) {
      dispatchBlock(buffer);
    }
  },
};
