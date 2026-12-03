"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useApp } from "../../lib/store/app-context";
import { StatusPill } from "../../components/ui/status-pill";
import { Mascot } from "../../components/ui/mascot";
import { Portal } from "../../components/ui/portal";
import { Select } from "../../components/ui/select";
import { Provider, ProviderType } from "../../lib/types";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  Plus,
  Scale,
  Server,
  ShieldCheck,
  X,
} from "lucide-react";
import { cn } from "../../lib/utils";

function formatContextWindow(tokens?: number) {
  if (!tokens) return null;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k ctx`;
  return `${tokens} ctx`;
}

/** Recognizable brand SVG marks styled in adaptive ink/paper monochrome. */
function ProviderLogo({
  type,
  className = "w-5 h-5",
}: {
  type: ProviderType;
  className?: string;
}) {
  if (type === "openai") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
      </svg>
    );
  }
  if (type === "anthropic") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M13.827 3.52h3.603L24 20.48h-3.603l-6.57-16.96zm-7.258 0h3.767L16.906 20.48h-3.674l-1.343-3.461H5.017l-1.344 3.46H0l6.57-16.96zm4.132 10.355L8.453 7.687l-2.248 6.188h4.496z" />
      </svg>
    );
  }
  if (type === "ollama") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M8.5 7.5C8.5 4.8 9.2 3 10.2 3c.7 0 1.2.9 1.4 2.2h.8C12.6 3.9 13.1 3 13.8 3c1 0 1.7 1.8 1.7 4.5" />
        <path d="M6.5 13.5c0-3.3 2.3-6 5.5-6s5.5 2.7 5.5 6c0 3.7-2.2 6.5-5.5 6.5s-5.5-2.8-5.5-6.5Z" />
        <circle cx="9.8" cy="12" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="14.2" cy="12" r="0.9" fill="currentColor" stroke="none" />
        <path d="M10.5 15.2c.5.5 1 .7 1.5.7s1-.2 1.5-.7" />
      </svg>
    );
  }
  // OpenAI-compatible (Groq / vLLM / OpenRouter / LM Studio)
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="6.5" r="2.5" />
      <circle cx="18" cy="17.5" r="2.5" />
      <path d="M8.3 11l7.4-3.5M8.3 13l7.4 3.5" />
    </svg>
  );
}

const PROVIDER_ECOSYSTEMS: {
  type: ProviderType;
  label: string;
  shortLabel: string;
  tagline: string;
  defaultName: string;
  defaultUrl: string;
  roles: ("Chat" | "Embeddings" | "Judge")[];
}[] = [
  {
    type: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    tagline: "GPT-4o, mini & dense embeddings",
    defaultName: "OpenAI",
    defaultUrl: "https://api.openai.com/v1",
    roles: ["Chat", "Embeddings", "Judge"],
  },
  {
    type: "anthropic",
    label: "Anthropic",
    shortLabel: "Anthropic",
    tagline: "Claude 3.7 Sonnet, Opus & Haiku",
    defaultName: "Anthropic",
    defaultUrl: "https://api.anthropic.com/v1",
    roles: ["Chat", "Judge"],
  },
  {
    type: "ollama",
    label: "Ollama",
    shortLabel: "Ollama",
    tagline: "Local inference, zero API keys",
    defaultName: "Ollama (Local)",
    defaultUrl: "http://host.docker.internal:11434",
    roles: ["Chat", "Embeddings", "Judge"],
  },
  {
    type: "openai-compatible",
    label: "OpenAI-compatible",
    shortLabel: "Custom",
    tagline: "Groq, OpenRouter, vLLM & LM Studio",
    defaultName: "OpenRouter (vLLM / Groq)",
    defaultUrl: "https://openrouter.ai/api/v1",
    roles: ["Chat", "Embeddings", "Judge"],
  },
];

const COMPATIBLE_PRESETS = [
  { label: "Groq", name: "Groq Cloud", url: "https://api.groq.com/openai/v1" },
  { label: "OpenRouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "vLLM", name: "vLLM Local", url: "http://localhost:8000/v1" },
  { label: "LM Studio", name: "LM Studio", url: "http://localhost:1234/v1" },
];

export default function SettingsPage() {
  const reduceMotion = useReducedMotion();
  const {
    providers,
    addProvider,
    probeProvider,
    testProviderConnection,
    modelRoles,
    updateModelRoles,
  } = useApp();

  const [activeTab, setActiveTab] = useState<"providers" | "models">("providers");
  const [isAddProviderOpen, setIsAddProviderOpen] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [verifiedId, setVerifiedId] = useState<string | null>(null);
  const [expandedProviderId, setExpandedProviderId] = useState<string | null>(null);
  const [savedRole, setSavedRole] = useState<"chat" | "embedding" | "judge" | null>(null);

  // New Provider Form State
  const [providerType, setProviderType] = useState<ProviderType>("openai");
  const [providerName, setProviderName] = useState("OpenAI");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [modalPingStatus, setModalPingStatus] = useState<"idle" | "testing" | "ok" | "error">("idle");
  const [modalPingLatency, setModalPingLatency] = useState<number | null>(null);
  const [modalPingError, setModalPingError] = useState<string | null>(null);
  const [probedModels, setProbedModels] = useState<Provider["models"] | undefined>(undefined);

  // Close Connect Provider modal on Esc
  useEffect(() => {
    if (!isAddProviderOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsAddProviderOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isAddProviderOpen]);

  const handleProviderTypeChange = (type: ProviderType) => {
    setProviderType(type);
    setModalPingStatus("idle");
    setModalPingLatency(null);
    setModalPingError(null);
    setProbedModels(undefined);
    const preset = PROVIDER_ECOSYSTEMS.find((e) => e.type === type);
    if (preset) {
      setProviderName(preset.defaultName);
      setBaseUrl(preset.defaultUrl);
    }
  };

  const handlePreviewPing = async () => {
    setModalPingStatus("testing");
    setModalPingError(null);
    try {
      const result = await probeProvider({
        type: providerType,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
      });
      setModalPingLatency(result.latencyMs);
      if (result.success) {
        setModalPingStatus("ok");
        if (result.models.length > 0) {
          setProbedModels(result.models);
        }
      } else {
        setModalPingStatus("error");
        setModalPingError(result.error || "Endpoint unreachable");
      }
    } catch (err) {
      setModalPingStatus("error");
      setModalPingError(err instanceof Error ? err.message : "Endpoint unreachable");
    }
  };

  const handleAddProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    await addProvider({
      name: providerName.trim(),
      type: providerType,
      baseUrl: baseUrl.trim(),
      apiKey: apiKey.trim(),
      models: probedModels,
    });
    setIsAddProviderOpen(false);
    setApiKey("");
    setShowApiKey(false);
    setModalPingStatus("idle");
    setModalPingLatency(null);
    setModalPingError(null);
    setProbedModels(undefined);
  };

  const handleTestConnection = async (id: string) => {
    setTestingId(id);
    await testProviderConnection(id);
    setTestingId(null);
    setVerifiedId(id);
    window.setTimeout(() => {
      setVerifiedId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const handleTestAll = async () => {
    if (testingAll) return;
    setTestingAll(true);
    for (const p of providers) {
      setTestingId(p.id);
      await testProviderConnection(p.id);
    }
    setTestingId(null);
    setTestingAll(false);
  };

  const handleRoleUpdate = async (role: "chat" | "embedding" | "judge", value: string) => {
    await updateModelRoles({ [role]: value });
    setSavedRole(role);
    window.setTimeout(() => {
      setSavedRole((prev) => (prev === role ? null : prev));
    }, 1800);
  };

  const chatProviderPrefix = modelRoles.chat.split("/")[0];
  const judgeProviderPrefix = modelRoles.judge.split("/")[0];
  const isJudgeSameFamily =
    chatProviderPrefix === judgeProviderPrefix ||
    modelRoles.judge.includes(modelRoles.chat.split("/")[1] || "nomatch");

  const allModels = useMemo(
    () =>
      providers.flatMap((p) =>
        p.models.map((m) => ({
          id: `${p.type}/${m.id}`,
          provider: p.name,
          providerStatus: p.status,
          modelName: m.name,
          capabilities: m.capabilities,
          contextWindow: m.contextWindow,
        }))
      ),
    [providers]
  );

  const selectedChatModel = allModels.find((m) => m.id === modelRoles.chat);
  const selectedEmbedModel = allModels.find((m) => m.id === modelRoles.embedding);
  const selectedJudgeModel = allModels.find((m) => m.id === modelRoles.judge);
  const selectedEcosystem =
    PROVIDER_ECOSYSTEMS.find((e) => e.type === providerType) ?? PROVIDER_ECOSYSTEMS[0];

  const connectedCount = providers.filter((p) => p.status === "connected").length;
  const avgLatency = useMemo(() => {
    const measured = providers.filter((p) => typeof p.latencyMs === "number");
    if (measured.length === 0) return null;
    const sum = measured.reduce((acc, p) => acc + (p.latencyMs ?? 0), 0);
    return Math.round(sum / measured.length);
  }, [providers]);

  const ease = [0.16, 1, 0.3, 1] as const;

  return (
    <div className="pt-10 pb-20 px-5 sm:px-10 max-w-5xl mx-auto space-y-8">
      {/* ── Editorial Header ─────────────────────────────────────── */}
      <motion.header
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease }}
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 pb-6 border-b border-hair"
      >
        <div>
          <p className="flex items-center gap-2 text-xs text-mute">
            <span className="size-1.5 rounded-full bg-pos" />
            <span>{connectedCount} of {providers.length} endpoints connected</span>
            {avgLatency !== null && (
              <>
                <span className="text-faint">·</span>
                <span className="font-mono-numbers">{avgLatency}ms avg</span>
              </>
            )}
          </p>
          <h1 className="mt-2 font-serif-display text-4xl sm:text-5xl font-normal tracking-[-0.025em] text-ink leading-none">
            Settings
          </h1>
          <p className="text-sm text-mute mt-3 max-w-xl leading-relaxed">
            Configure API credentials, local endpoints, and global role routing across chat, embeddings, and judge models.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsAddProviderOpen(true)}
            className="inline-flex h-10 items-center gap-2 px-5 rounded-full bg-ink text-paper text-xs font-medium transition-opacity hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add provider</span>
          </button>
        </div>
      </motion.header>

      {/* ── Animated Segmented Pill Tabs ─────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="inline-flex items-center p-1 rounded-full border border-hair bg-sunk/70"
        >
          {[
            { id: "providers" as const, label: "Configured providers", count: providers.length, icon: Server },
            { id: "models" as const, label: "Model roles binding", icon: Cpu },
          ].map((tab) => {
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
                    layoutId="settings-tab-pill"
                    transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease }}
                    className="absolute inset-0 rounded-full bg-ink -z-10 shadow-xs"
                  />
                )}
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={cn(
                      "font-mono-numbers text-[11px]",
                      active ? "text-paper/75" : "text-faint"
                    )}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeTab === "providers" && (
          <button
            type="button"
            disabled={testingAll}
            onClick={handleTestAll}
            className="inline-flex h-9 items-center gap-1.5 px-4 rounded-full border border-hair bg-card hover:border-hair-strong hover:bg-sunk text-xs font-medium text-ink transition-colors cursor-pointer disabled:opacity-50"
          >
            {testingAll ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Activity className="w-3.5 h-3.5 text-mute" />
            )}
            <span>{testingAll ? "Pinging endpoints…" : "Test all connections"}</span>
          </button>
        )}
      </div>

      {/* ── Animated Tab Content ─────────────────────────────────── */}
      <AnimatePresence mode="wait">
        {activeTab === "providers" ? (
          <motion.section
            key="tab-providers"
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease }}
            className="space-y-4"
          >
            {/* Security Note */}
            <div className="flex items-center gap-2 text-xs text-mute px-1">
              <Lock className="w-3.5 h-3.5 text-faint shrink-0" />
              <span>
                API credentials are encrypted at rest with Fernet AES tokens and never sent back to the browser.
              </span>
            </div>

            {/* Single-Surface Provider List */}
            <div className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden divide-y divide-hair">
              {providers.map((p, idx) => {
                const isExpanded = expandedProviderId === p.id;
                const isTesting = testingId === p.id;
                const isVerified = verifiedId === p.id;

                return (
                  <motion.div
                    key={p.id}
                    initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, delay: Math.min(idx, 5) * 0.04, ease }}
                    className="transition-colors hover:bg-sunk/35"
                  >
                    <div className="px-5 sm:px-6 py-4.5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                        <div className="w-10 h-10 rounded-[12px] bg-sunk/80 border border-hair flex items-center justify-center text-ink shrink-0">
                          <ProviderLogo type={p.type} className="w-4 h-4" />
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-medium text-sm text-ink">{p.name}</span>
                            <StatusPill status={isTesting ? "processing" : p.status} label={isTesting ? "Pinging" : undefined} />
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 font-mono-numbers text-xs text-mute">
                            <span className="truncate max-w-[260px] sm:max-w-sm">{p.baseUrl}</span>
                            <span className="text-faint">·</span>
                            <span>{p.apiKeyMasked}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 self-end md:self-center shrink-0">
                        {p.latencyMs !== undefined && (
                          <motion.span
                            key={`${p.id}-${p.latencyMs}`}
                            initial={reduceMotion ? false : { opacity: 0, scale: 0.94 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ duration: 0.18, ease }}
                            className="font-mono-numbers text-xs text-pos px-2.5 py-1 rounded-full bg-[var(--positive-subtle)]"
                          >
                            {p.latencyMs}ms
                          </motion.span>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedProviderId((prev) => (prev === p.id ? null : p.id))
                          }
                          aria-expanded={isExpanded}
                          className="inline-flex h-8 items-center gap-1.5 px-3 rounded-full text-xs font-mono-numbers bg-sunk/80 text-mute hover:text-ink border border-hair transition-colors cursor-pointer"
                        >
                          <span>{p.modelsCount} models</span>
                          <ChevronDown
                            className={cn(
                              "w-3 h-3 transition-transform duration-200",
                              isExpanded && "rotate-180"
                            )}
                          />
                        </button>

                        <button
                          type="button"
                          disabled={isTesting}
                          onClick={() => handleTestConnection(p.id)}
                          className={cn(
                            "inline-flex h-8 items-center gap-1.5 px-3.5 rounded-full border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50",
                            isVerified
                              ? "border-pos/40 bg-[var(--positive-subtle)] text-pos"
                              : "border-hair-strong bg-card hover:bg-sunk text-ink"
                          )}
                        >
                          {isTesting ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Testing…</span>
                            </>
                          ) : isVerified ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Verified</span>
                            </>
                          ) : (
                            <span>Test connection</span>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expandable Model Inventory Drawer */}
                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease }}
                          className="overflow-hidden border-t border-hair bg-sunk/40"
                        >
                          <div className="px-6 py-4 space-y-2">
                            <p className="text-[11px] text-mute font-medium">
                              Available models on {p.name}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {p.models.map((m) => (
                                <div
                                  key={m.id}
                                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[12px] border border-hair bg-card text-xs"
                                >
                                  <div className="min-w-0">
                                    <span className="font-medium text-ink block truncate">
                                      {m.name}
                                    </span>
                                    <span className="font-mono-numbers text-[11px] text-faint block truncate">
                                      {m.id}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {m.contextWindow && (
                                      <span className="font-mono-numbers text-[10px] text-mute px-2 py-0.5 rounded-full bg-sunk border border-hair">
                                        {formatContextWindow(m.contextWindow)}
                                      </span>
                                    )}
                                    {m.capabilities.map((cap) => (
                                      <span
                                        key={cap}
                                        className="font-mono-numbers text-[10px] text-ink px-2 py-0.5 rounded-full bg-sunk border border-hair"
                                      >
                                        {cap}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              })}
            </div>
          </motion.section>
        ) : (
          /* ── Model Roles Binding Tab ─────────────────────────── */
          <motion.section
            key="tab-models"
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease }}
            className="space-y-6"
          >
            {/* Live Routing Topology Strip */}
            <div className="rounded-[22px] border border-hair bg-card shadow-soft p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2 mb-4">
                <span className="text-xs text-mute">Active pipeline routing</span>
                <span className="text-[11px] font-mono-numbers text-faint">
                  Applied to new chat & eval runs
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3">
                <div className="px-4 py-3 rounded-[14px] bg-sunk/60 border border-hair">
                  <span className="text-[11px] text-mute flex items-center gap-1.5">
                    <Cpu className="w-3 h-3" />
                    Generator
                  </span>
                  <motion.p
                    key={modelRoles.chat}
                    initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, ease }}
                    className="mt-1 font-mono-numbers text-xs font-medium text-ink truncate"
                  >
                    {selectedChatModel?.modelName ?? modelRoles.chat}
                  </motion.p>
                </div>

                <ArrowRight className="w-4 h-4 text-faint hidden md:block shrink-0" />

                <div className="px-4 py-3 rounded-[14px] bg-sunk/60 border border-hair">
                  <span className="text-[11px] text-mute flex items-center gap-1.5">
                    <Database className="w-3 h-3" />
                    Embeddings
                  </span>
                  <motion.p
                    key={modelRoles.embedding}
                    initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, ease }}
                    className="mt-1 font-mono-numbers text-xs font-medium text-ink truncate"
                  >
                    {selectedEmbedModel?.modelName ?? modelRoles.embedding}
                  </motion.p>
                </div>

                <ArrowRight className="w-4 h-4 text-faint hidden md:block shrink-0" />

                <div
                  className={cn(
                    "px-4 py-3 rounded-[14px] border transition-colors",
                    isJudgeSameFamily
                      ? "bg-[var(--warning-subtle)] border-[var(--warning)]/35"
                      : "bg-sunk/60 border-hair"
                  )}
                >
                  <span className="text-[11px] text-mute flex items-center gap-1.5">
                    <Scale className="w-3 h-3" />
                    Judge
                  </span>
                  <motion.p
                    key={modelRoles.judge}
                    initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, ease }}
                    className="mt-1 font-mono-numbers text-xs font-medium text-ink truncate"
                  >
                    {selectedJudgeModel?.modelName ?? modelRoles.judge}
                  </motion.p>
                </div>
              </div>
            </div>

            {/* Animated Self-Preference Warning */}
            <AnimatePresence initial={false}>
              {isJudgeSameFamily && (
                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={reduceMotion ? undefined : { opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease }}
                  className="overflow-hidden"
                >
                  <div className="rounded-[20px] border border-[var(--warning)]/35 bg-[var(--warning-subtle)] px-5 py-4 flex items-center gap-4 text-xs text-ink">
                    <Mascot name="nova" pose="scale" size={44} className="hidden sm:block" />
                    <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 sm:hidden" />
                    <div className="space-y-1">
                      <p className="font-medium text-sm text-ink">
                        Self-preference bias detected
                      </p>
                      <p className="text-mute leading-relaxed">
                        Your generator (<span className="font-mono-numbers text-ink">{modelRoles.chat}</span>) and judge (<span className="font-mono-numbers text-ink">{modelRoles.judge}</span>) share the <strong className="text-ink font-medium">{chatProviderPrefix}</strong> model family. Grounded recommends binding a different provider family as the judge so faithfulness scores aren&apos;t inflated.
                      </p>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Single-Surface Role Binding Rows */}
            <div className="rounded-[22px] border border-hair bg-card shadow-soft overflow-hidden divide-y divide-hair">
              {/* Role 1: Chat */}
              <div className="p-6 grid grid-cols-1 md:grid-cols-[1fr_1.15fr] items-start md:items-center gap-5">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-8 place-items-center rounded-[10px] bg-sunk border border-hair text-ink shrink-0">
                      <Cpu className="w-4 h-4" />
                    </span>
                    <label htmlFor="role-chat-select" className="font-serif-display text-2xl font-normal text-ink">
                      Primary chat generator
                    </label>
                  </div>
                  <p className="text-xs text-mute leading-relaxed pl-[42px]">
                    Default LLM responsible for answering questions and synthesizing inline citations.
                  </p>
                </div>

                <div className="space-y-2">
                  <Select
                    id="role-chat-select"
                    value={modelRoles.chat}
                    onChange={(val) => void handleRoleUpdate("chat", val)}
                    options={allModels
                      .filter((m) => m.capabilities.includes("chat"))
                      .map((m) => ({
                        value: m.id,
                        label: `${m.provider} · ${m.modelName}`,
                        hint: m.contextWindow ? formatContextWindow(m.contextWindow) ?? undefined : undefined,
                      }))}
                  />

                  <div className="flex items-center justify-between text-[11px] font-mono-numbers text-faint px-1">
                    <span>
                      {selectedChatModel?.provider}
                      {selectedChatModel?.contextWindow ? ` · ${formatContextWindow(selectedChatModel.contextWindow)}` : ""}
                    </span>
                    <AnimatePresence>
                      {savedRole === "chat" && (
                        <motion.span
                          initial={reduceMotion ? false : { opacity: 0, x: 4 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={reduceMotion ? undefined : { opacity: 0 }}
                          className="inline-flex items-center gap-1 text-pos font-sans font-medium"
                        >
                          <Check className="w-3 h-3" /> Updated
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>

              {/* Role 2: Embeddings */}
              <div className="p-6 grid grid-cols-1 md:grid-cols-[1fr_1.15fr] items-start md:items-center gap-5">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-8 place-items-center rounded-[10px] bg-sunk border border-hair text-ink shrink-0">
                      <Database className="w-4 h-4" />
                    </span>
                    <label htmlFor="role-embed-select" className="font-serif-display text-2xl font-normal text-ink">
                      Default embedding model
                    </label>
                  </div>
                  <p className="text-xs text-mute leading-relaxed pl-[42px]">
                    Generates dense pgvector embeddings during ingestion and hybrid query retrieval.
                  </p>
                  <p className="text-[11px] text-[var(--warning)] flex items-center gap-1.5 pl-[42px] pt-0.5">
                    <Info className="w-3.5 h-3.5 shrink-0" />
                    <span>Changing this creates a new index on existing collections.</span>
                  </p>
                </div>

                <div className="space-y-2">
                  <Select
                    id="role-embed-select"
                    value={modelRoles.embedding}
                    onChange={(val) => void handleRoleUpdate("embedding", val)}
                    options={allModels
                      .filter((m) => m.capabilities.includes("embedding"))
                      .map((m) => ({
                        value: m.id,
                        label: `${m.provider} · ${m.modelName}`,
                        hint: m.contextWindow ? formatContextWindow(m.contextWindow) ?? undefined : undefined,
                      }))}
                  />

                  <div className="flex items-center justify-between text-[11px] font-mono-numbers text-faint px-1">
                    <span>
                      {selectedEmbedModel?.provider}
                      {selectedEmbedModel?.contextWindow ? ` · ${formatContextWindow(selectedEmbedModel.contextWindow)}` : ""}
                    </span>
                    <AnimatePresence>
                      {savedRole === "embedding" && (
                        <motion.span
                          initial={reduceMotion ? false : { opacity: 0, x: 4 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={reduceMotion ? undefined : { opacity: 0 }}
                          className="inline-flex items-center gap-1 text-pos font-sans font-medium"
                        >
                          <Check className="w-3 h-3" /> Updated
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>

              {/* Role 3: Judge */}
              <div className="p-6 grid grid-cols-1 md:grid-cols-[1fr_1.15fr] items-start md:items-center gap-5">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-8 place-items-center rounded-[10px] bg-sunk border border-hair text-ink shrink-0">
                      <Scale className="w-4 h-4" />
                    </span>
                    <label htmlFor="role-judge-select" className="font-serif-display text-2xl font-normal text-ink">
                      Automated LLM-as-judge
                    </label>
                  </div>
                  <p className="text-xs text-mute leading-relaxed pl-[42px]">
                    Impartial evaluator scoring faithfulness and answer relevance at temperature 0.
                  </p>
                </div>

                <div className="space-y-2">
                  <Select
                    id="role-judge-select"
                    value={modelRoles.judge}
                    onChange={(val) => void handleRoleUpdate("judge", val)}
                    options={allModels
                      .filter((m) => m.capabilities.includes("judge"))
                      .map((m) => ({
                        value: m.id,
                        label: `${m.provider} · ${m.modelName}`,
                        hint: m.contextWindow ? formatContextWindow(m.contextWindow) ?? undefined : undefined,
                      }))}
                  />

                  <div className="flex items-center justify-between text-[11px] font-mono-numbers text-faint px-1">
                    <span>
                      {selectedJudgeModel?.provider}
                      {selectedJudgeModel?.contextWindow ? ` · ${formatContextWindow(selectedJudgeModel.contextWindow)}` : ""}
                    </span>
                    <AnimatePresence>
                      {savedRole === "judge" && (
                        <motion.span
                          initial={reduceMotion ? false : { opacity: 0, x: 4 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={reduceMotion ? undefined : { opacity: 0 }}
                          className="inline-flex items-center gap-1 text-pos font-sans font-medium"
                        >
                          <Check className="w-3 h-3" /> Updated
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* ── Floating Editorial Side Sheet: Connect Provider ─────── */}
      <Portal>
        <AnimatePresence>
          {isAddProviderOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="connect-provider-title"
              className="fixed inset-0 z-50 flex justify-end p-2.5 sm:p-4"
            >
              <motion.div
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 bg-black/20 dark:bg-black/55 backdrop-blur-[3px]"
                onClick={() => setIsAddProviderOpen(false)}
              />

            <motion.aside
              initial={reduceMotion ? false : { x: 48, opacity: 0, scale: 0.985 }}
              animate={{ x: 0, opacity: 1, scale: 1 }}
              exit={reduceMotion ? undefined : { x: 36, opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.24, ease }}
              className="relative w-full max-w-[490px] h-full rounded-[28px] bg-card border border-hair-strong shadow-lift z-10 flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="px-7 pt-7 pb-5 flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={providerType}
                      initial={reduceMotion ? false : { scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={reduceMotion ? undefined : { scale: 0.85, opacity: 0 }}
                      transition={{ duration: 0.15, ease }}
                      className="grid size-11 place-items-center rounded-[14px] bg-ink text-paper shadow-soft shrink-0"
                    >
                      <ProviderLogo type={providerType} className="w-5 h-5" />
                    </motion.div>
                  </AnimatePresence>
                  <div>
                    <h2
                      id="connect-provider-title"
                      className="font-serif-display text-3xl font-normal tracking-[-0.02em] text-ink leading-none"
                    >
                      Connect provider
                    </h2>
                    <p className="text-xs text-mute mt-1.5">
                      Add an inference API or local endpoint.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsAddProviderOpen(false)}
                  aria-label="Close side sheet"
                  className="grid size-8 place-items-center rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Form Body */}
              <form onSubmit={handleAddProvider} className="flex-1 flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto px-7 pb-6 space-y-6">
                  {/* Sliding Icon Dock Ecosystem Selector */}
                  <div className="space-y-3">
                    <div
                      role="radiogroup"
                      aria-label="Provider ecosystem"
                      className="grid grid-cols-4 gap-1 p-1.5 rounded-[18px] bg-sunk/75 border border-hair"
                    >
                      {PROVIDER_ECOSYSTEMS.map((eco) => {
                        const active = providerType === eco.type;
                        return (
                          <button
                            key={eco.type}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => handleProviderTypeChange(eco.type)}
                            className={cn(
                              "relative flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-[13px] transition-colors cursor-pointer z-10",
                              active ? "text-ink font-medium" : "text-mute hover:text-ink"
                            )}
                          >
                            {active && (
                              <motion.span
                                layoutId="provider-dock-pill"
                                transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease }}
                                className="absolute inset-0 rounded-[13px] bg-card border border-hair-strong shadow-soft -z-10"
                              />
                            )}
                            <ProviderLogo type={eco.type} className="w-4 h-4" />
                            <span className="text-[11px] leading-none whitespace-nowrap">
                              {eco.shortLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Live Selected Ecosystem Caption */}
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={providerType}
                        initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduceMotion ? undefined : { opacity: 0, y: -3 }}
                        transition={{ duration: 0.14, ease }}
                        className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs"
                      >
                        <span className="text-mute">{selectedEcosystem.tagline}</span>
                        <div className="flex items-center gap-1.5 font-mono-numbers text-[10px] text-faint">
                          {selectedEcosystem.roles.map((r, i) => (
                            <React.Fragment key={r}>
                              {i > 0 && <span>·</span>}
                              <span>{r}</span>
                            </React.Fragment>
                          ))}
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* Quick Presets for OpenAI-compatible */}
                  <AnimatePresence initial={false}>
                    {providerType === "openai-compatible" && (
                      <motion.div
                        initial={reduceMotion ? false : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={reduceMotion ? undefined : { opacity: 0, height: 0 }}
                        transition={{ duration: 0.16, ease }}
                        className="overflow-hidden"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 pb-1">
                          <span className="text-[11px] text-faint mr-1">Quick preset:</span>
                          {COMPATIBLE_PRESETS.map((preset) => {
                            const selected = baseUrl === preset.url;
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  setProviderName(preset.name);
                                  setBaseUrl(preset.url);
                                  setModalPingStatus("idle");
                                }}
                                className={cn(
                                  "px-3 py-1 rounded-full text-[11px] border transition-colors cursor-pointer",
                                  selected
                                    ? "bg-ink text-paper border-ink font-medium"
                                    : "bg-sunk/50 text-mute border-hair hover:border-hair-strong hover:text-ink"
                                )}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Hairline-Divided Editorial Form Rows (No boxy inputs) */}
                  <div className="divide-y divide-hair border-y border-hair">
                    {/* Display Name */}
                    <div className="py-4 group focus-within:bg-sunk/25 -mx-2 px-2 rounded-lg transition-colors">
                      <label htmlFor="provider-name-input" className="block text-[11px] text-mute mb-1.5">
                        Display name
                      </label>
                      <input
                        id="provider-name-input"
                        type="text"
                        required
                        value={providerName}
                        onChange={(e) => setProviderName(e.target.value)}
                        className="w-full bg-transparent text-sm text-ink placeholder:text-faint outline-none"
                      />
                    </div>

                    {/* Base Endpoint URL + Live Ping */}
                    <div className="py-4 group focus-within:bg-sunk/25 -mx-2 px-2 rounded-lg transition-colors">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label htmlFor="provider-url-input" className="text-[11px] text-mute">
                          Base endpoint URL
                        </label>
                        <button
                          type="button"
                          onClick={handlePreviewPing}
                          disabled={modalPingStatus === "testing" || !baseUrl}
                          className="inline-flex items-center gap-1.5 text-[11px] text-mute hover:text-ink transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {modalPingStatus === "testing" ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Pinging…</span>
                            </>
                          ) : modalPingStatus === "ok" ? (
                            <motion.span
                              initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
                              animate={{ opacity: 1, scale: 1 }}
                              className="inline-flex items-center gap-1 text-pos font-medium"
                            >
                              <span className="size-1.5 rounded-full bg-pos" />
                              Reachable · {modalPingLatency ?? 48}ms
                            </motion.span>
                          ) : modalPingStatus === "error" ? (
                            <span
                              title={modalPingError ?? "Endpoint unreachable"}
                              className="inline-flex items-center gap-1 text-neg font-medium"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              Unreachable
                            </span>
                          ) : (
                            <>
                              <Activity className="w-3 h-3" />
                              <span>Test endpoint</span>
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        id="provider-url-input"
                        type="url"
                        required
                        value={baseUrl}
                        onChange={(e) => {
                          setBaseUrl(e.target.value);
                          setModalPingStatus("idle");
                        }}
                        className="w-full bg-transparent text-xs text-ink font-mono-numbers placeholder:text-faint outline-none"
                      />
                      {providerType === "ollama" && (
                        <p className="text-[11px] text-mute mt-2 flex items-center gap-1.5">
                          <Info className="w-3 h-3 shrink-0" />
                          <span>
                            Inside Docker? Use <code className="font-mono-numbers text-ink">host.docker.internal:11434</code>
                          </span>
                        </p>
                      )}
                    </div>

                    {/* Credentials / Local Note */}
                    <AnimatePresence mode="wait">
                      {providerType !== "ollama" ? (
                        <motion.div
                          key="key-row"
                          initial={reduceMotion ? false : { opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={reduceMotion ? undefined : { opacity: 0 }}
                          transition={{ duration: 0.14 }}
                          className="py-4 group focus-within:bg-sunk/25 -mx-2 px-2 rounded-lg transition-colors"
                        >
                          <label htmlFor="provider-key-input" className="block text-[11px] text-mute mb-1.5">
                            API key <span className="text-faint">(encrypted at rest)</span>
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id="provider-key-input"
                              type={showApiKey ? "text" : "password"}
                              placeholder={providerType === "anthropic" ? "sk-ant-..." : "sk-..."}
                              value={apiKey}
                              onChange={(e) => setApiKey(e.target.value)}
                              className="flex-1 bg-transparent text-xs text-ink font-mono-numbers placeholder:text-faint outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowApiKey((v) => !v)}
                              aria-label={showApiKey ? "Hide API key" : "Show API key"}
                              className="p-1.5 rounded-full text-faint hover:bg-sunk hover:text-ink cursor-pointer transition-colors"
                            >
                              {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="ollama-note"
                          initial={reduceMotion ? false : { opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={reduceMotion ? undefined : { opacity: 0 }}
                          transition={{ duration: 0.14 }}
                          className="py-4 flex items-center gap-2.5 text-xs text-mute"
                        >
                          <Lock className="w-3.5 h-3.5 text-pos shrink-0" />
                          <span>Local Ollama endpoints require no API credentials.</span>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Anchored Footer */}
                <div className="px-7 py-5 border-t border-hair bg-sunk/40 flex items-center justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-1.5 text-[11px] text-mute">
                    <ShieldCheck className="w-3.5 h-3.5 text-pos shrink-0" />
                    <span className="truncate">AES-256 encrypted</span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsAddProviderOpen(false)}
                      className="inline-flex h-9 items-center px-4 rounded-full border border-hair-strong bg-card hover:bg-sunk text-ink text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="inline-flex h-9 items-center px-5 rounded-full bg-ink text-paper hover:opacity-90 text-xs font-medium whitespace-nowrap cursor-pointer transition-opacity"
                    >
                      Save & validate
                    </button>
                  </div>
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
