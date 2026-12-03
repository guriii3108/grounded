"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useApp } from "../../../../lib/store/app-context";
import { apiClient } from "../../../../lib/api/client";
import { CitationChip } from "../../../../components/domain/citation-chip";
import { ChunkView } from "../../../../components/domain/chunk-view";
import { ConfigTags } from "../../../../components/domain/config-tags";
import { Portal } from "../../../../components/ui/portal";
import { Select } from "../../../../components/ui/select";
import { ChatMessage, PipelineConfig, RetrievedChunk } from "../../../../lib/types";
import { formatDuration } from "../../../../lib/format";
import { buildProviderModels } from "../../../../lib/models";
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  Copy,
  FileText,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  X,
} from "lucide-react";
import { cn } from "../../../../lib/utils";
import { Mascot } from "../../../../components/ui/mascot";

const SUGGESTED_PROMPTS = [
  "Compare Microsoft capex vs fiscal 2024",
  "What are Microsoft's AI silicon supply risks?",
  "What does the filing say about Tesla?",
];

function GroundedChatContent() {
  const params = useParams();
  const router = useRouter();
  const collectionId = params.id as string;
  const { collections, providers, modelRoles, savePipelineConfig, backendConnected } = useApp();

  const collection = collections.find((c) => c.id === collectionId);

  // Active chat config
  const [activeConfig, setActiveConfig] = useState<PipelineConfig>({
    id: "cfg-current",
    name: "Chat Runtime Config",
    chunk_size: 512,
    chunk_overlap: 64,
    embedding_model: collection?.activeEmbeddingModel || modelRoles.embedding,
    retrieval_mode: "hybrid",
    top_k: 5,
    score_threshold: 0.0,
    chat_model: modelRoles.chat || "openai/gpt-4o",
    temperature: 0.1,
    system_prompt_template: "Grounded-Strict-v1",
  });

  const chatModelOptions = React.useMemo(() => {
    const dynamic = buildProviderModels(providers)
      .filter((m) => m.capabilities.includes("chat"))
      .map((m) => ({
        value: m.id,
        label: `${m.providerName} · ${m.modelName}`,
      }));
    if (dynamic.length > 0) return dynamic;
    return [
      { value: "openai/gpt-4o", label: "OpenAI · GPT-4o (Omni)" },
      { value: "openai/gpt-4o-mini", label: "OpenAI · GPT-4o Mini" },
      { value: "anthropic/claude-3-7-sonnet", label: "Anthropic · Claude 3.7 Sonnet" },
      { value: "anthropic/claude-3-5-haiku", label: "Anthropic · Claude 3.5 Haiku" },
      { value: "ollama/llama3.3:70b", label: "Ollama · Llama 3.3 (70B)" },
    ];
  }, [providers]);

  const resolvedChatModel = chatModelOptions.some((o) => o.value === activeConfig.chat_model)
    ? activeConfig.chat_model
    : chatModelOptions[0]?.value || activeConfig.chat_model;

  const resolvedConfig: PipelineConfig = {
    ...activeConfig,
    chat_model: resolvedChatModel,
  };

  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [sourcesPanelOpen, setSourcesPanelOpen] = useState(true);
  const [retrievalDrawerChunk, setRetrievalDrawerChunk] = useState<ChatMessage | null>(null);
  const [highlightedChunkId, setHighlightedChunkId] = useState<string | null>("chk-aapl-svc");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Chat conversation state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "msg-welcome",
      role: "assistant",
      content:
        "Welcome to Grounded. Ask any question regarding the documents in this collection. Every claim in the answer is verified and cited with source chunk anchors.",
      citations: [],
      createdAt: "2026-03-20T10:00:00Z",
    },
    {
      id: "msg-sample-user",
      role: "user",
      content: "What were Apple's total net sales for Services in fiscal 2025, and how did they compare to 2024?",
      createdAt: "2026-03-20T10:01:00Z",
    },
    {
      id: "msg-sample-assistant",
      role: "assistant",
      content:
        "According to Apple's FY2025 Form 10-K, Services net sales reached $96,169 million in fiscal 2025 [1]. This represents an increase of approximately 13% compared to $85,200 million recorded in fiscal 2024 [1]. The growth was driven primarily by gains in advertising, cloud services, and the App Store [1]. Products net sales, by comparison, were $298,085 million [2].",
      citations: [1, 2],
      latencyMs: 1420,
      tokens: 382,
      createdAt: "2026-03-20T10:01:15Z",
      retrievedChunks: [
        {
          id: "chk-aapl-svc",
          docName: "Apple_FY2025_Form_10K.pdf",
          page: 34,
          text: "Services net sales were $96,169 million in 2025, an increase of 13% compared to $85,200 million in 2024, driven primarily by growth in advertising, cloud services and the App Store.",
          score: 0.94,
          retrievalType: "hybrid",
          isCited: true,
          isGroundTruth: true,
        },
        {
          id: "chk-aapl-prod",
          docName: "Apple_FY2025_Form_10K.pdf",
          page: 33,
          text: "Products net sales were $298,085 million in 2025 compared to $298,085 million in 2024, reflecting steady iPhone unit demand.",
          score: 0.72,
          retrievalType: "vector",
          isCited: true,
          isGroundTruth: false,
        },
        {
          id: "chk-aapl-margin",
          docName: "Apple_FY2025_Form_10K.pdf",
          page: 36,
          text: "Services gross margin was 74.0% in 2025, compared to 73.8% in 2024, driven by higher services mix and favorable foreign exchange hedging.",
          score: 0.65,
          retrievalType: "keyword",
          isCited: false,
        },
      ],
    },
  ]);

  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const streamIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const idSeqRef = useRef(0);

  // Active selected message for sources panel
  const assistantMessages = messages.filter((m) => m.role === "assistant" && m.retrievedChunks);
  const [selectedMessageId, setSelectedMessageId] = useState<string>(
    assistantMessages.length > 0 ? assistantMessages[assistantMessages.length - 1].id : ""
  );

  // Hydrate persisted conversation when backend is connected
  useEffect(() => {
    if (!backendConnected) return;
    let active = true;
    const loadHistory = async () => {
      try {
        const convos = await apiClient.listConversations(collectionId);
        if (!active) return;
        if (convos.length > 0 && convos[0].messages.length > 0) {
          setConversationId(convos[0].id);
          setMessages(convos[0].messages);
          const lastAst = [...convos[0].messages]
            .reverse()
            .find((m) => m.role === "assistant" && m.retrievedChunks);
          if (lastAst) {
            setSelectedMessageId(lastAst.id);
            setHighlightedChunkId(lastAst.retrievedChunks?.[0]?.id ?? null);
          }
        } else {
          setConversationId(null);
          setMessages([
            {
              id: "msg-welcome",
              role: "assistant",
              content:
                "Welcome to Grounded. Ask any question regarding the documents in this collection. Every claim in the answer is verified and cited with source chunk anchors.",
              citations: [],
              createdAt: new Date().toISOString(),
            },
          ]);
        }
      } catch {
        /* keep current state on transient error */
      }
    };
    void loadHistory();
    return () => {
      active = false;
    };
  }, [backendConnected, collectionId]);

  const activeMessage =
    messages.find((m) => m.id === selectedMessageId) ||
    assistantMessages[assistantMessages.length - 1];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  useEffect(() => {
    return () => {
      if (streamIntervalRef.current) clearInterval(streamIntervalRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleSend = async (overridePrompt?: string) => {
    const queryText = (overridePrompt ?? input).trim();
    if (!queryText || isStreaming) return;

    idSeqRef.current += 1;
    const seq = idSeqRef.current;

    const userMsg: ChatMessage = {
      id: `msg-usr-${seq}`,
      role: "user",
      content: queryText,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!overridePrompt) setInput("");
    setIsStreaming(true);

    const assistantMsgId = `msg-ast-${seq}`;
    setSelectedMessageId(assistantMsgId);

    if (backendConnected) {
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setMessages((prev) => [
        ...prev,
        {
          id: assistantMsgId,
          role: "assistant",
          content: "",
          citations: [],
          retrievedChunks: [],
          createdAt: new Date().toISOString(),
        },
      ]);

      try {
        await apiClient.streamChat(
          collectionId,
          {
            query: queryText,
            conversationId,
            config: {
              retrieval_mode: activeConfig.retrieval_mode,
              top_k: activeConfig.top_k,
              score_threshold: activeConfig.score_threshold,
              chat_model: resolvedConfig.chat_model,
              temperature: activeConfig.temperature,
              system_prompt_template: activeConfig.system_prompt_template,
            },
          },
          {
            signal: controller.signal,
            onMeta: (meta) => {
              setConversationId(meta.conversationId);
              setHighlightedChunkId(meta.retrievedChunks[0]?.id ?? null);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, retrievedChunks: meta.retrievedChunks }
                    : m
                )
              );
            },
            onToken: (text) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, content: m.content + text }
                    : m
                )
              );
            },
            onDone: (finalMessage) => {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantMsgId ? finalMessage : m))
              );
              setSelectedMessageId(finalMessage.id);
            },
            onError: (detail) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: m.content || `Error: ${detail}`,
                        isNotFound: true,
                      }
                    : m
                )
              );
            },
          }
        );
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          const message = err instanceof Error ? err.message : "Streaming request failed.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, content: m.content || `Error: ${message}`, isNotFound: true }
                : m
            )
          );
        }
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }
      return;
    }

    const isNotFoundQuery =
      queryText.toLowerCase().includes("tesla") || queryText.toLowerCase().includes("spacex");

    const retrievedChunks: RetrievedChunk[] = isNotFoundQuery
      ? [
          {
            id: `chk-nf-${seq}`,
            docName: "Apple_FY2025_Form_10K.pdf",
            page: 12,
            text: "General competitive environment across consumer electronics, wearables, and enterprise mobility software.",
            score: 0.31,
            retrievalType: "vector",
            isCited: false,
          },
        ]
      : [
          {
            id: `chk-res-${seq}-1`,
            docName: "Microsoft_FY2025_Annual_Report.pdf",
            page: 48,
            text: "Our ability to meet rising demand for AI infrastructure depends on specialized third-party silicon and high-bandwidth memory suppliers. Single-source fabricators represent primary operational risks.",
            score: 0.92,
            retrievalType: activeConfig.retrieval_mode,
            isCited: true,
            isGroundTruth: true,
          },
          {
            id: `chk-res-${seq}-2`,
            docName: "Microsoft_FY2025_Annual_Report.pdf",
            page: 52,
            text: "Capital expenditures for property, plant, and equipment including assets acquired under finance leases totaled $55.7 billion, compared to $44.5 billion in fiscal 2024.",
            score: 0.84,
            retrievalType: "vector",
            isCited: true,
          },
          {
            id: `chk-res-${seq}-3`,
            docName: "Amazon_Q4_Shareholder_Letter.md",
            page: 4,
            text: "AWS annualized revenue run rate surpassed $105 billion, with continued customer acceleration into Bedrock and Trainium clusters.",
            score: 0.58,
            retrievalType: "keyword",
            isCited: false,
          },
        ];

    setHighlightedChunkId(retrievedChunks[0]?.id ?? null);

    const fullResponse = isNotFoundQuery
      ? "Not found in the documents. None of the ingested filings in this collection mention Tesla or SpaceX operations or financial metrics."
      : "Based on the ingested annual reports, Microsoft noted that its cloud AI scaling depends critically upon specialized third-party silicon and high-bandwidth memory suppliers [1]. Wafer backlogs and packaging constraints represent key margin risks [1]. Furthermore, capital expenditures for cloud PP&E rose to $55.7 billion in fiscal 2025 [2].";

    const tokens = fullResponse.split(" ");
    let tokenIdx = 0;

    if (streamIntervalRef.current) clearInterval(streamIntervalRef.current);
    streamIntervalRef.current = setInterval(() => {
      tokenIdx += 2;
      const currentText = tokens.slice(0, tokenIdx).join(" ");

      setMessages((prev) => {
        const existing = prev.find((m) => m.id === assistantMsgId);
        if (existing) {
          return prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: currentText } : m
          );
        }
        return [
          ...prev,
          {
            id: assistantMsgId,
            role: "assistant",
            content: currentText,
            citations: isNotFoundQuery ? [] : [1, 2],
            latencyMs: 1180,
            tokens: 284,
            retrievedChunks,
            isNotFound: isNotFoundQuery,
            createdAt: new Date().toISOString(),
          },
        ];
      });

      if (tokenIdx >= tokens.length) {
        if (streamIntervalRef.current) clearInterval(streamIntervalRef.current);
        streamIntervalRef.current = null;
        setIsStreaming(false);
      }
    }, 45);
  };

  const cancelStreaming = () => {
    if (streamIntervalRef.current) {
      clearInterval(streamIntervalRef.current);
      streamIntervalRef.current = null;
    }
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
  };

  const copyMessage = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const renderMessageContent = (msg: ChatMessage) => {
    const parts = msg.content.split(/(\[\d+\])/g);
    const chunks = msg.retrievedChunks;
    return parts.map((part, i) => {
      const match = part.match(/\[(\d+)\]/);
      if (match) {
        const citationNum = parseInt(match[1], 10);
        const chunk = chunks && chunks[citationNum - 1];
        const isActive =
          !!chunk &&
          activeMessage?.id === msg.id &&
          highlightedChunkId === chunk.id;
        return (
          <CitationChip
            key={i}
            index={citationNum}
            chunk={chunk}
            active={isActive}
            onClick={() => {
              if (chunk) {
                setSelectedMessageId(msg.id);
                setHighlightedChunkId(chunk.id);
                setSourcesPanelOpen(true);
              }
            }}
          />
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  const citedChunks = activeMessage?.retrievedChunks?.filter((c) => c.isCited) ?? [];
  const uncitedChunks = activeMessage?.retrievedChunks?.filter((c) => !c.isCited) ?? [];

  return (
    <div className="flex h-[calc(100vh-3.5rem)] w-full overflow-hidden bg-paper text-ink">
      {/* ── Left/Main: Conversation Pane ────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0 h-full relative">
        {/* Top Context Strip */}
        <div className="h-12 px-5 border-b border-hair bg-paper/90 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 text-xs z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => router.push(`/collections/${collectionId}`)}
              className="grid size-7 place-items-center rounded-full text-mute hover:bg-sunk hover:text-ink transition-colors cursor-pointer shrink-0"
              title="Back to collection"
              aria-label="Back to collection"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-medium text-ink truncate">
              {collection?.name || "Collection"}
            </span>
            <span className="text-faint hidden sm:inline">·</span>
            <ConfigTags config={resolvedConfig} className="hidden sm:inline-flex" />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsConfigOpen((p) => !p)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer",
                isConfigOpen
                  ? "bg-ink text-paper border-ink"
                  : "bg-card text-ink border-hair hover:border-hair-strong"
              )}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Pipeline config</span>
            </button>

            <button
              type="button"
              onClick={() => setSourcesPanelOpen((p) => !p)}
              title={sourcesPanelOpen ? "Hide sources" : "Show sources"}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 px-3 rounded-full border text-xs transition-colors cursor-pointer",
                sourcesPanelOpen
                  ? "border-hair-strong bg-sunk text-ink"
                  : "border-hair bg-card text-mute hover:text-ink"
              )}
            >
              {sourcesPanelOpen ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Sources</span>
              {activeMessage?.retrievedChunks && (
                <span className="font-mono-numbers text-[11px] text-mute">
                  {activeMessage.retrievedChunks.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Config Flyout Popover */}
        {isConfigOpen && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setIsConfigOpen(false)} />
            <div className="absolute top-14 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 p-5 rounded-[22px] bg-card border border-hair-strong shadow-lift z-30 text-xs space-y-4 animate-in fade-in duration-150">
              <div className="flex items-center justify-between pb-3 border-b border-hair">
                <div>
                  <span className="font-serif-display text-xl text-ink block leading-none">
                    Pipeline configuration
                  </span>
                  <span className="text-[11px] text-mute mt-1 block">
                    Tune retrieval and generation parameters live.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsConfigOpen(false)}
                  aria-label="Close configuration"
                  className="grid size-7 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div>
                <label htmlFor="chat-model-select" className="block text-mute font-medium mb-1.5">
                  Chat model
                </label>
                <Select
                  id="chat-model-select"
                  mono
                  value={resolvedConfig.chat_model}
                  onChange={(val) =>
                    setActiveConfig((prev) => ({ ...prev, chat_model: val }))
                  }
                  options={chatModelOptions}
                  className="h-9 rounded-[10px]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="retrieval-mode-select" className="block text-mute font-medium mb-1.5">
                    Retrieval mode
                  </label>
                  <Select
                    id="retrieval-mode-select"
                    value={activeConfig.retrieval_mode}
                    onChange={(val) =>
                      setActiveConfig((prev) => ({
                        ...prev,
                        retrieval_mode: val as PipelineConfig["retrieval_mode"],
                      }))
                    }
                    options={[
                      { value: "hybrid", label: "Hybrid (RRF)" },
                      { value: "vector", label: "Vector only" },
                      { value: "keyword", label: "Keyword (tsvector)" },
                    ]}
                    className="h-9 rounded-[10px]"
                  />
                </div>

                <div>
                  <label htmlFor="top-k-input" className="block text-mute font-medium mb-1.5">
                    Top-K chunks
                  </label>
                  <input
                    id="top-k-input"
                    type="number"
                    min={1}
                    max={20}
                    value={activeConfig.top_k}
                    onChange={(e) =>
                      setActiveConfig((prev) => ({
                        ...prev,
                        top_k: parseInt(e.target.value, 10) || 5,
                      }))
                    }
                    className="w-full h-9 px-3 rounded-[10px] border border-hair bg-sunk/60 text-xs text-ink font-mono-numbers outline-none focus:border-ink"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-hair">
                <span className="text-[11px] text-faint">
                  Reuse in Eval & Compare
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await savePipelineConfig({
                      ...resolvedConfig,
                      name: `Config ${resolvedConfig.chat_model.split("/")[1]}-${resolvedConfig.retrieval_mode}-k${resolvedConfig.top_k}`,
                    });
                    setIsConfigOpen(false);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 px-3.5 rounded-full bg-ink text-paper text-[11px] font-medium cursor-pointer hover:opacity-90 transition-opacity"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save config</span>
                </button>
              </div>
            </div>
          </>
        )}

        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-10 py-8">
          <div className="max-w-3xl mx-auto space-y-7">
            {messages.map((msg) => {
              const isSelected = activeMessage?.id === msg.id;

              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-xl rounded-[20px] rounded-br-sm bg-ink text-paper px-5 py-3.5 text-sm leading-relaxed shadow-soft">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  onClick={() => {
                    if (msg.retrievedChunks) {
                      setSelectedMessageId(msg.id);
                      if (msg.retrievedChunks[0]) {
                        setHighlightedChunkId(msg.retrievedChunks[0].id);
                      }
                    }
                  }}
                  className="group flex flex-col items-start"
                >
                  {/* Answer Surface (no overflow-hidden so citation hover card never clips) */}
                  <div
                    className={cn(
                      "w-full rounded-[22px] border px-6 py-5 transition-colors",
                      msg.isNotFound
                        ? "bg-sunk/55 border-hair text-mute"
                        : isSelected
                        ? "bg-card border-hair-strong shadow-soft text-ink"
                        : "bg-card border-hair text-ink hover:border-hair-strong"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2.5 text-[11px] text-faint">
                      <span className="font-medium text-mute">
                        {msg.retrievedChunks ? "Grounded answer" : "Assistant"}
                      </span>
                      {isSelected && msg.retrievedChunks && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-mute font-mono-numbers">
                          <span className="size-1.5 rounded-full bg-pos" />
                          Active in sources
                        </span>
                      )}
                    </div>

                    <div
                      className={cn(
                        "text-[15.5px] leading-[1.8]",
                        msg.isNotFound && "italic text-mute"
                      )}
                    >
                      {renderMessageContent(msg)}
                    </div>

                    {msg.isNotFound && (
                      <div className="mt-4 pt-3 border-t border-hair flex items-center justify-between gap-3 text-xs not-italic">
                        <span className="text-mute">
                          Strict grounding prevented unsupported claims.
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMessageId(msg.id);
                            setSourcesPanelOpen(true);
                          }}
                          className="text-ink underline underline-offset-4 font-medium cursor-pointer hover:opacity-75"
                        >
                          Show retrieved chunks
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Message Telemetry Footer */}
                  <div className="flex items-center gap-3 mt-2 px-2 w-full text-[11px] text-faint font-mono-numbers">
                    {msg.latencyMs && <span>{formatDuration(msg.latencyMs)}</span>}
                    {msg.tokens && (
                      <>
                        <span>·</span>
                        <span>{msg.tokens} tokens</span>
                      </>
                    )}
                    {msg.retrievedChunks && (
                      <>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRetrievalDrawerChunk(msg);
                          }}
                          className="text-mute hover:text-ink inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Search className="w-3 h-3" />
                          <span>Inspect retrieval</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        copyMessage(msg.content, msg.id);
                      }}
                      className="p-1 text-faint hover:text-ink rounded-full cursor-pointer ml-auto transition-colors"
                      title="Copy answer"
                      aria-label="Copy answer"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3.5 h-3.5 text-pos" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}

            {isStreaming && (
              <div className="flex items-center gap-3 px-2 py-1 text-xs text-mute">
                <Mascot name="mochi" pose="document" size={44} />
                <span className="animate-pulse">
                  Retrieving grounding chunks and synthesizing claims…
                </span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Composer Bar + Quick Test Prompts */}
        <div className="px-5 sm:px-10 pb-5 pt-3 border-t border-hair bg-paper">
          <div className="max-w-3xl mx-auto space-y-2.5">
            {!isStreaming && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-faint mr-1">Try:</span>
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleSend(prompt)}
                    className="px-2.5 py-1 rounded-full border border-hair bg-card hover:border-hair-strong hover:bg-sunk text-[11px] text-mute hover:text-ink transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2 p-2 pl-4 rounded-[22px] border border-hair-strong bg-card focus-within:border-ink shadow-soft transition-colors">
              <textarea
                rows={1}
                value={input}
                aria-label="Ask a grounded question"
                placeholder="Ask a question grounded in this collection… (Enter sends, Shift+Enter for newline)"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                className="flex-1 max-h-32 bg-transparent text-sm text-ink placeholder:text-faint resize-none outline-none py-2"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={cancelStreaming}
                  className="grid size-9 place-items-center rounded-full bg-neg text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                  title="Stop generation"
                  aria-label="Stop generation"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSend()}
                  disabled={!input.trim()}
                  className={cn(
                    "grid size-9 place-items-center rounded-full transition-all cursor-pointer shrink-0",
                    input.trim()
                      ? "bg-ink text-paper hover:opacity-90"
                      : "bg-sunk text-faint cursor-not-allowed"
                  )}
                  title="Send message (Enter)"
                  aria-label="Send message"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Right: Retrieved Sources Panel ──────────────────────── */}
      {sourcesPanelOpen && (
        <aside className="w-80 lg:w-[400px] border-l border-hair bg-sunk/55 flex flex-col h-full shrink-0 animate-in slide-in-from-right-4 duration-200">
          <div className="h-12 px-5 border-b border-hair flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-mute" />
              <span className="font-medium text-xs text-ink">Retrieved sources</span>
              {activeMessage?.retrievedChunks && (
                <span className="px-2 py-0.5 rounded-full bg-card border border-hair text-[10px] font-mono-numbers text-mute">
                  {activeMessage.retrievedChunks.length}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSourcesPanelOpen(false)}
              aria-label="Close sources panel"
              className="grid size-7 place-items-center rounded-full text-faint hover:bg-card hover:text-ink cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {activeMessage && activeMessage.retrievedChunks ? (
              <>
                {citedChunks.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs text-mute font-medium px-1 block">
                      Cited in answer
                    </span>
                    <div className="rounded-[18px] border border-hair bg-card/70 shadow-soft overflow-hidden divide-y divide-hair">
                      {citedChunks.map((chunk, i) => (
                        <ChunkView
                          key={chunk.id}
                          variant="list"
                          chunk={chunk}
                          citationIndex={i + 1}
                          highlighted={highlightedChunkId === chunk.id}
                          onSelect={() => setHighlightedChunkId(chunk.id)}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {uncitedChunks.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs text-mute font-medium px-1 block">
                      Retrieved, not cited
                    </span>
                    <div className="rounded-[18px] border border-hair bg-card/50 overflow-hidden divide-y divide-hair">
                      {uncitedChunks.map((chunk) => (
                        <ChunkView
                          key={chunk.id}
                          variant="list"
                          chunk={chunk}
                          highlighted={highlightedChunkId === chunk.id}
                          onSelect={() => setHighlightedChunkId(chunk.id)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center py-12 text-xs text-faint">
                Ask a question to see retrieved document chunks here.
              </div>
            )}
          </div>
        </aside>
      )}

      {/* ── Retrieval Inspector Drawer ──────────────────────────── */}
      {retrievalDrawerChunk && (
        <Portal>
          <div className="fixed inset-0 z-50 flex justify-end p-2.5 sm:p-4 animate-in fade-in duration-150">
            <div
              className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]"
              onClick={() => setRetrievalDrawerChunk(null)}
            />

            <div className="relative w-full max-w-xl rounded-[24px] bg-card border border-hair-strong shadow-lift h-full flex flex-col z-10 text-xs overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-hair">
              <div className="flex items-center gap-2.5">
                <Search className="w-4 h-4 text-mute" />
                <span className="font-serif-display text-2xl font-normal text-ink">
                  Retrieval trace
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRetrievalDrawerChunk(null)}
                aria-label="Close retrieval trace"
                className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 flex-1 overflow-y-auto space-y-5">
              <div className="rounded-[16px] bg-sunk/60 border border-hair p-4 space-y-1.5 font-mono-numbers text-xs">
                <div className="flex justify-between text-mute">
                  <span>Latency: {retrievalDrawerChunk.latencyMs}ms</span>
                  <span>Tokens: {retrievalDrawerChunk.tokens}</span>
                </div>
                <div className="text-ink">
                  Pipeline: {activeConfig.chat_model} · {activeConfig.retrieval_mode} · top_k={activeConfig.top_k}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="text-xs font-medium text-mute block">
                  Retrieved chunks & fusion scores
                </span>
                <div className="rounded-[18px] border border-hair bg-card overflow-hidden divide-y divide-hair">
                  {retrievalDrawerChunk.retrievedChunks?.map((chunk, idx) => (
                    <div key={chunk.id} className="p-4 space-y-2">
                      <div className="flex items-center justify-between font-mono-numbers text-xs">
                        <span className="font-medium text-ink">
                          #{idx + 1} · {chunk.docName} (p. {chunk.page})
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-sunk border border-hair text-ink">
                          {(chunk.score * 100).toFixed(1)}%
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-mute">
                        {chunk.text}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] font-mono-numbers text-faint">
                        <span className="capitalize">{chunk.retrievalType}</span>
                        <span>·</span>
                        <span>{chunk.isCited ? "Cited in answer" : "Uncited"}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-hair bg-sunk/50 flex justify-end">
              <button
                type="button"
                onClick={() => setRetrievalDrawerChunk(null)}
                className="inline-flex h-9 items-center px-5 rounded-full bg-ink text-paper text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity"
              >
                Done
              </button>
            </div>
          </div>
        </div>
        </Portal>
      )}
    </div>
  );
}

export default function GroundedChatPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-mute">Loading grounded chat…</div>}>
      <GroundedChatContent />
    </Suspense>
  );
}
