import { Provider } from "./types";

export interface ResolvedProviderModel {
  id: string;
  rawModelId: string;
  providerId: string;
  providerName: string;
  providerType: Provider["type"];
  providerStatus: Provider["status"];
  modelName: string;
  capabilities: Provider["models"][number]["capabilities"];
  contextWindow?: number;
}

/**
 * Build a backend-compatible `<provider_id_or_type>/<model_id>` reference.
 * Uses `provider.id` whenever multiple configured providers share the same
 * `type` (e.g. Groq + Gemini both `openai-compatible`, or duplicate Ollama)
 * so keys stay unique and backend `resolve_model_ref` routes to the exact row.
 */
export function getModelRef(
  provider: Provider,
  modelId: string,
  allProviders: Provider[]
): string {
  const sameTypeCount = allProviders.filter((p) => p.type === provider.type).length;
  const prefix = sameTypeCount > 1 ? provider.id : provider.type;
  return `${prefix}/${modelId}`;
}

/** Flatten and deduplicate models across configured providers. */
export function buildProviderModels(providers: Provider[]): ResolvedProviderModel[] {
  const result: ResolvedProviderModel[] = [];
  const seenRefs = new Set<string>();

  for (const p of providers) {
    const seenInProvider = new Set<string>();
    for (const m of p.models) {
      if (!m.id || seenInProvider.has(m.id)) continue;
      seenInProvider.add(m.id);

      const ref = getModelRef(p, m.id, providers);
      if (seenRefs.has(ref)) continue;
      seenRefs.add(ref);

      result.push({
        id: ref,
        rawModelId: m.id,
        providerId: p.id,
        providerName: p.name,
        providerType: p.type,
        providerStatus: p.status,
        modelName: m.name || m.id,
        capabilities: m.capabilities,
        contextWindow: m.contextWindow,
      });
    }
  }

  return result;
}

/** Return true if a `<prefix>/<model_id>` ref resolves to a configured provider and model. */
export function isModelRefConfigured(
  modelRef: string,
  providers: Provider[]
): boolean {
  if (!modelRef.includes("/")) return false;
  const slashIdx = modelRef.indexOf("/");
  const prefix = modelRef.slice(0, slashIdx);
  const modelId = modelRef.slice(slashIdx + 1);

  if (prefix === "local") {
    return modelId === "grounded-local-384" || modelId === "bge-small-en-v1.5";
  }

  const matched =
    providers.find((p) => p.id === prefix) ||
    providers.find((p) => p.type === prefix);
  if (!matched) return false;
  if (matched.models.length === 0) return true;
  return matched.models.some((m) => m.id === modelId);
}
