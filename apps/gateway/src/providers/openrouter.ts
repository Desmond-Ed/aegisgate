import { OpenAICompatibleAdapter } from './openaiCompatible.js';

export function createOpenRouterAdapter(apiKey?: string, fetchFn?: typeof fetch) {
  return new OpenAICompatibleAdapter({
    provider: 'openrouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    apiKey,
    extraHeaders: {
      'HTTP-Referer': 'https://aegisgate.dev',
      'X-Title': 'AegisGate Edge AI Gateway',
    },
    fetchFn,
  });
}
