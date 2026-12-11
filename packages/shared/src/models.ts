export type ProviderId = 'google' | 'groq' | 'openrouter';

export type VirtualModelId = 'aegis/fast' | 'aegis/balanced' | 'aegis/reasoning';

export interface ProviderTarget {
  provider: ProviderId;
  model: string;
}

export interface VirtualModelDefinition {
  id: VirtualModelId;
  description: string;
  chain: readonly ProviderTarget[];
}

export const VIRTUAL_MODELS: Record<VirtualModelId, VirtualModelDefinition> = {
  'aegis/fast': {
    id: 'aegis/fast',
    description: 'Low-latency, high-throughput free-tier routing chain.',
    chain: [
      { provider: 'google', model: 'gemini-3.5-flash-lite' },
      { provider: 'groq', model: 'llama-3.1-8b' },
      { provider: 'openrouter', model: 'openrouter/free' },
    ],
  },
  'aegis/balanced': {
    id: 'aegis/balanced',
    description: 'General-purpose quality and speed balance across free pools.',
    chain: [
      { provider: 'google', model: 'gemini-3.8-flash' },
      { provider: 'google', model: 'gemini-4-hydrogen' },
      { provider: 'openrouter', model: 'qwen3.8-27b:free' },
    ],
  },
  'aegis/reasoning': {
    id: 'aegis/reasoning',
    description: 'Deep reasoning chain for complex coding and analysis.',
    chain: [
      { provider: 'google', model: 'gemini-4-hydrogen' },
      { provider: 'openrouter', model: 'nemotron-3-ultra:free' },
      { provider: 'groq', model: 'gpt-oss-120b' },
    ],
  },
};

export const VIRTUAL_MODEL_IDS = Object.keys(VIRTUAL_MODELS) as VirtualModelId[];

export function isVirtualModelId(value: string): value is VirtualModelId {
  return value in VIRTUAL_MODELS;
}
